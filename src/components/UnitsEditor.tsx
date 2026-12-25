import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, mutate } from '../data';
import { unitsLoaded, useBuilding, useOccupants, useUnits, type ExtendedUnit } from '../hooks';
import { getUnitPhones, holderPhone, saveUnitDetails, unitPublicUrl } from '../services/arrears';
import { exportUnitsTemplateCsv, money } from '../services/export';
import { parseUnitRows } from '../services/unitsImport';
import { readXlsxRows } from '../services/sheet';
import Papa from 'papaparse';
import { decideFees, type DecisionRef } from '../services/decisions';
import { saveFees } from '../services/fees';
import { needsUnion, waitingFees } from '../services/legal';
import { endTenancy, suggestedOccupancy } from '../services/occupancy';
import { assertOpsLoaded, opsSaved, reloadOps, useBuildingOps } from '../services/unionOps';
import { useIsAdmin, useSession } from '../store/session';
import {
  OCCUPANT_LABEL,
  UNIT_OCCUPANCY_LABEL,
  UNIT_TYPE_LABEL,
  type UnitOccupancy,
  type UnitType,
} from '../types';
import { errorText } from '../lib/errors';
import { Choice } from './Choice';
import { DecisionField, DecisionSheet } from './DecisionField';
import { FeeGuide } from './FeeGuide';

/** Area, unit type (apartment/shop/office), occupancy, dual fees, opening balances, and WhatsApp contacts per unit. */
export function UnitsEditor({ paidUnits }: { paidUnits: Set<string | undefined> }) {
  const building = useBuilding();
  const units = useUnits();
  const isAdmin = useIsAdmin();
  const { buildingId, name: actorName } = useSession();
  const occupants = useOccupants();
  const [draft, setDraft] = useState(units);
  const savedPhones = getUnitPhones(buildingId);
  const [phones, setPhones] = useState(savedPhones);
  const [busy, setBusy] = useState(false);
  const [editorTab, setEditorTab] = useState<'fees' | 'opening'>('fees');
  const [copiedUnit, setCopiedUnit] = useState('');
  const [msg, setMsg] = useState('');
  /** The assembly's decision behind the new fees, if there is one already. */
  const [decision, setDecision] = useState<DecisionRef>();
  const [savedFees, setSavedFees] = useState(0);
  const [deciding, setDeciding] = useState(false);
  const waiting = waitingFees(useBuildingOps(buildingId).feeDecisions);
  /** null = the default for what is being changed. */
  const [feesFrom, setFeesFrom] = useState<'now' | 'start' | null>(null);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const feeBox = useRef<HTMLFormElement>(null);

  useEffect(() => setDraft(units), [JSON.stringify(units)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setPhones(savedPhones), [JSON.stringify(savedPhones)]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (i: number, patch: Partial<(typeof units)[number]>) =>
    setDraft(draft.map((u, j) => (j === i ? { ...u, ...patch } : u)));

  /** A unit is dealt with through its owner or its tenant, so the contact number moves along. */
  function setHolder(i: number, occupancy: UnitOccupancy) {
    const u = draft[i];
    const main = phones[u.unitNumber] ?? '';
    const [was, now] = [u.occupancy === 'rented', occupancy === 'rented'];
    if (was !== now) {
      const ownerPhone = was ? u.ownerPhone : u.ownerPhone || main;
      const tenantPhone = was ? u.tenantPhone || main : u.tenantPhone;
      setPhones({ ...phones, [u.unitNumber]: now ? tenantPhone : ownerPhone });
      set(i, { occupancy, ownerPhone, tenantPhone });
    } else set(i, { occupancy });
  }

  const savedOf = (unit: string) => units.find((u) => u.unitNumber === unit);
  const tenantsOf = (unit: string) => occupants.filter((o) => o.unit === unit && o.type === 'tenant');
  /** Units that go back to their owner, or are left empty, with this save. */
  const leaving = draft.filter((u) => u.occupancy !== 'rented' && savedOf(u.unitNumber)?.occupancy === 'rented');

  const feeChanges = draft.flatMap((u) => {
    const s = savedOf(u.unitNumber);
    return s && (s.monthlyFee !== u.monthlyFee || s.ownerFee !== u.ownerFee)
      ? [{ unitNumber: u.unitNumber, was: { residency: s.monthlyFee, owner: s.ownerFee }, now: { residency: u.monthlyFee, owner: u.ownerFee } }]
      : [];
  });
  const hadFees = feeChanges.some((c) => (c.was.residency > 0 && c.was.residency !== c.now.residency) || (c.was.owner > 0 && c.was.owner !== c.now.owner));
  const from = feesFrom ?? (hadFees ? 'now' : 'start');

  async function importFile(file: File) {
    setImportMsg(null);
    try {
      const rows = /\.xlsx$/i.test(file.name)
        ? await readXlsxRows(file)
        : await new Promise<Record<string, string>[]>((done, fail) =>
            Papa.parse<Record<string, string>>(file, { header: true, skipEmptyLines: true, complete: (r) => done(r.data), error: fail }),
          );
      const { patches, unknown } = parseUnitRows(rows, draft.map((u) => u.unitNumber));
      const filled = Object.keys(patches).length;
      setDraft(draft.map((u) => (patches[u.unitNumber] ? { ...u, ...patches[u.unitNumber] } : u)));
      setImportMsg({
        ok: true,
        text:
          `اتملت بيانات ${filled} وحدة من الملف. راجعها واضغط حفظ.` +
          (unknown.length ? ` وحدات مش موجودة في العمارة اتجاهلت: ${unknown.join('، ')}` : ''),
      });
    } catch (e) {
      setImportMsg({ ok: false, text: `تعذّر قراءة الملف: ${(e as Error).message}` });
    }
  }

  const totalRes = draft.reduce((s, u) => s + u.monthlyFee, 0);
  const totalOwn = draft.reduce((s, u) => s + u.ownerFee, 0);

  async function save() {
    setMsg('');
    const losing = leaving.filter((u) => tenantsOf(u.unitNumber).length);
    if (
      losing.length &&
      !confirm(
        `${losing.map((u) => `${tenantsOf(u.unitNumber).map((o) => o.name).join('، ')} (وحدة ${u.unitNumber})`).join('، ')}: المستأجر مش هيشوف حساب الوحدة بعد كده. مدفوعاتها القديمة مش هتتغير. تكمل؟`,
      )
    )
      return;
    setBusy(true);
    try {
      // First of all: boxes whose saved figures never arrived are empty here, and would be saved as zeros.
      assertOpsLoaded(buildingId);
      if (!unitsLoaded(buildingId)) throw new Error('جدول الوحدات لسه ما اتحملش، فمحفظناش حاجة. اتأكد من النت وحاول تاني.');
      await Promise.all(losing.map((u) => endTenancy(buildingId, u.unitNumber, u.occupancy)));
      // Before the rest, because this is what keeps the old fees for the months that passed.
      await saveFees(buildingId, feeChanges, from === 'start', decision);
      setDecision(undefined);
      setSavedFees((n) => n + 1);
      const left = new Set(leaving.map((u) => u.unitNumber));
      await mutate(() =>
        api.saveUnits(draft.map((u) => ({ buildingId: u.buildingId, unitNumber: u.unitNumber, areaM2: u.areaM2, monthlyFee: u.monthlyFee }))),
      );
      saveUnitDetails(
        buildingId,
        Object.fromEntries(
          draft.map((u) => [
            u.unitNumber,
            {
              ownerFee: u.ownerFee,
              occupancy: u.occupancy,
              unitType: u.unitType,
              residencyOpeningArrears: u.residencyOpeningArrears,
              ownerOpeningArrears: u.ownerOpeningArrears,
              ownerName: u.ownerName,
              tenantName: left.has(u.unitNumber) ? '' : u.tenantName,
              ownerPhone: u.ownerPhone,
              tenantPhone: left.has(u.unitNumber) ? '' : u.tenantPhone,
              accessCode: u.accessCode,
            },
          ]),
        ),
        Object.fromEntries(draft.map((u) => [u.unitNumber, holderPhone(left.has(u.unitNumber) ? { ...u, tenantPhone: '' } : u, phones[u.unitNumber])])),
        {
          actorName: actorName || 'مدير الاتحاد',
          actorRole: 'مدير الاتحاد',
          action: 'تحديث جدول الوحدات والرسوم',
          target: building?.name ?? 'العمارة',
          details: `${draft.length} وحدة · إجمالي الإقامة ${totalRes} ج.م · الملاك ${totalOwn} ج.م`,
        },
      );
      const ok = await opsSaved(buildingId);
      // The server keeps the old fees and the ended leases by itself; read them back.
      if (feeChanges.length || losing.length) await reloadOps(buildingId);
      setFeesFrom(null);
      setMsg(ok ? 'تم الحفظ' : 'التعديل ما اتحفظش كله. حاول تاني.');
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel inline">
      <div className="section-head" style={{ marginTop: 0 }}>
        <div className="tabs" role="tablist" aria-label="عرض جدول الوحدات">
          <button
            type="button"
            className={editorTab === 'fees' ? 'active' : ''}
            onClick={() => setEditorTab('fees')}
          >
            التصنيف والمساحة والاشتراكات
          </button>
          <button
            type="button"
            className={editorTab === 'opening' ? 'active' : ''}
            onClick={() => setEditorTab('opening')}
          >
            مين في الوحدة والأرصدة الافتتاحية
          </button>
        </div>
      </div>

      {isAdmin && (
        <div className="filters">
          <button type="button" onClick={() => exportUnitsTemplateCsv(draft)}>
            تحميل جدول الوحدات (Excel)
          </button>
          <label style={{ width: 'auto', margin: 0 }}>
            استيراد جدول الوحدات من ملف
            <input
              type="file"
              accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) importFile(f);
                e.target.value = '';
              }}
            />
          </label>
          <span className="muted small">حمّل الجدول، املاه في Excel، وارفعه تاني. الخانات الفاضية مش بتغير حاجة.</span>
          {importMsg && <span className={importMsg.ok ? 'ok' : 'error'}>{importMsg.text}</span>}
        </div>
      )}

      {waiting.length > 0 && needsUnion(units.length) && (
        <div className="notice warn">
          <p>
            فيه اشتراك اتغيّر (وحدة {[...new Set(waiting.map((w) => w.unitNumber))].join('، ')}) ولسه ما اتسجلش قرار الجمعية العمومية بيه. التحصيل ماشي عادي، بس القانون بيخلي الجمعية هي اللي تحدد الاشتراك (
            <Link to="/law?m=law-80">مادة 80</Link>).
          </p>
          {isAdmin && (
            <button type="button" onClick={() => setDeciding(true)}>
              سجّل القرار
            </button>
          )}
        </div>
      )}
      {deciding && (
        <DecisionSheet title="قرار الجمعية على الاشتراك" onSave={(r) => decideFees(buildingId, r)} onClose={() => setDeciding(false)}>
          <ul className="small plain">
            {waiting.map((w) => (
              <li key={w.unitNumber + w.fund}>
                وحدة {w.unitNumber}، {w.fund === 'owner' ? 'مساهمة المالك' : 'اشتراك الشاغل'}: {w.was > 0 ? `كان ${money(w.was)} وبقى ` : ''}
                {money(w.fee)}
              </li>
            ))}
          </ul>
        </DecisionSheet>
      )}

      {isAdmin && editorTab === 'fees' && (
        <FeeGuide units={draft} onFill={(fees) => setDraft(draft.map((u) => ({ ...u, monthlyFee: fees[u.unitNumber]?.residency ?? u.monthlyFee, ownerFee: fees[u.unitNumber]?.owner ?? u.ownerFee })))} />
      )}

      <div className="table-wrap">
        {editorTab === 'fees' ? (
          <table>
            <thead>
              <tr>
                <th>الوحدة</th>
                <th>التصنيف</th>
                <th className="num">المساحة (م²)</th>
                <th>الوحدة مع مين</th>
                <th className="num">اشتراك الإقامة (الشاغل)</th>
                <th className="num">مساهمة العمارة (المالك)</th>
                <th>الأعضاء</th>
                <th>هذا الشهر</th>
              </tr>
            </thead>
            <tbody>
              {draft.map((u, i) => (
                <tr key={u.unitNumber}>
                  <td className="num">
                    {u.unitType === 'shop' ? 'محل' : u.unitType === 'office' ? 'وحدة' : 'شقة'} {u.unitNumber}
                  </td>
                  <td>
                    {isAdmin ? (
                      <select value={u.unitType} onChange={(e) => set(i, { unitType: e.target.value as UnitType })}>
                        {(Object.keys(UNIT_TYPE_LABEL) as UnitType[]).map((k) => (
                          <option key={k} value={k}>
                            {UNIT_TYPE_LABEL[k]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      UNIT_TYPE_LABEL[u.unitType]
                    )}
                  </td>
                  <td className="num">
                    {isAdmin ? (
                      <input type="number" min="0" value={u.areaM2 || ''} onChange={(e) => set(i, { areaM2: Number(e.target.value) })} />
                    ) : (
                      u.areaM2 || '—'
                    )}
                  </td>
                  <td>
                    {isAdmin ? (
                      <>
                        <select value={u.occupancy} onChange={(e) => setHolder(i, e.target.value as UnitOccupancy)}>
                          {(Object.keys(UNIT_OCCUPANCY_LABEL) as UnitOccupancy[]).map((k) => (
                            <option key={k} value={k}>
                              {UNIT_OCCUPANCY_LABEL[k]}
                            </option>
                          ))}
                        </select>
                        {(() => {
                          const hint = suggestedOccupancy(
                            u.occupancy,
                            occupants.filter((o) => o.unit === u.unitNumber).map((o) => o.type),
                          );
                          return hint ? (
                            <button type="button" className="link small" style={{ display: 'block', marginTop: 4 }} onClick={() => setHolder(i, hint)}>
                              السكان المسجلين بيقولوا: {UNIT_OCCUPANCY_LABEL[hint]}
                            </button>
                          ) : null;
                        })()}
                      </>
                    ) : (
                      UNIT_OCCUPANCY_LABEL[u.occupancy]
                    )}
                  </td>
                  <td className="num">
                    {isAdmin ? (
                      <input type="number" min="0" value={u.monthlyFee || ''} onChange={(e) => set(i, { monthlyFee: Number(e.target.value) })} />
                    ) : (
                      money(u.monthlyFee)
                    )}
                  </td>
                  <td className="num">
                    {isAdmin ? (
                      <input type="number" min="0" value={u.ownerFee || ''} onChange={(e) => set(i, { ownerFee: Number(e.target.value) })} />
                    ) : (
                      money(u.ownerFee)
                    )}
                  </td>
                  <td className="small">
                    {occupants
                      .filter((o) => o.unit === u.unitNumber)
                      .map((o) => `${o.name}${o.type ? ` (${OCCUPANT_LABEL[o.type]})` : ''}`)
                      .join('، ') || (
                      <span className="muted">
                        {(u.occupancy === 'rented' ? u.tenantName && `مستأجر: ${u.tenantName}` : u.ownerName && `مالك: ${u.ownerName}`) || '—'}
                      </span>
                    )}
                  </td>
                  <td>
                    <span className={`tag ${paidUnits.has(u.unitNumber) ? 'Paid' : 'Unpaid'}`}>
                      {paidUnits.has(u.unitNumber) ? 'دفعت' : 'لم تدفع'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table>
            <thead>
              <tr>
                <th>الوحدة</th>
                <th className="num">افتتاحي إقامة (+مدين / -دائن)</th>
                <th className="num">افتتاحي ملاك (+مدين / -دائن)</th>
                <th>بنتعامل مع مين</th>
                <th>رابط السداد الخارجي</th>
              </tr>
            </thead>
            <tbody>
              {draft.map((u, i) => {
                const pubLink = buildingId ? unitPublicUrl(buildingId, u.unitNumber, u.accessCode) : '';
                return (
                  <tr key={u.unitNumber}>
                    <td className="num">وحدة {u.unitNumber}</td>
                    <td className="num">
                      {isAdmin ? (
                        <input
                          type="number"
                          value={u.residencyOpeningArrears || ''}
                          placeholder="0"
                          onChange={(e) => set(i, { residencyOpeningArrears: Number(e.target.value) })}
                        />
                      ) : (
                        money(u.residencyOpeningArrears)
                      )}
                    </td>
                    <td className="num">
                      {isAdmin ? (
                        <input
                          type="number"
                          value={u.ownerOpeningArrears || ''}
                          placeholder="0"
                          onChange={(e) => set(i, { ownerOpeningArrears: Number(e.target.value) })}
                        />
                      ) : (
                        money(u.ownerOpeningArrears)
                      )}
                    </td>
                    <td>
                      {isAdmin ? (
                        <UnitHolder
                          unit={u}
                          phone={u.occupancy === 'rented' ? u.tenantPhone || phones[u.unitNumber] || '' : u.ownerPhone || phones[u.unitNumber] || ''}
                          onHolder={(o) => setHolder(i, o)}
                          onChange={(patch) => {
                            set(i, patch);
                            const main = u.occupancy === 'rented' ? patch.tenantPhone : patch.ownerPhone;
                            if (main !== undefined) setPhones((p) => ({ ...p, [u.unitNumber]: main }));
                          }}
                        />
                      ) : (
                        `${UNIT_OCCUPANCY_LABEL[u.occupancy]}${(u.occupancy === 'rented' ? u.tenantName : u.ownerName) ? `: ${u.occupancy === 'rented' ? u.tenantName : u.ownerName}` : ''}`
                      )}
                    </td>
                    <td>
                      <div className="actions">
                        <span dir="ltr" className="mono small">
                          {u.accessCode}
                        </span>
                        {pubLink && (
                          <button
                            type="button"
                            className="link"
                            onClick={async () => {
                              await navigator.clipboard?.writeText(pubLink);
                              setCopiedUnit(u.unitNumber);
                              setTimeout(() => setCopiedUnit(''), 1500);
                            }}
                          >
                            {copiedUnit === u.unitNumber ? 'تم النسخ ✓' : 'نسخ الرابط'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {isAdmin && feeChanges.length > 0 && (
        <form ref={feeBox} className="stack" style={{ marginTop: '1rem' }} onSubmit={(e) => e.preventDefault()}>
          <Choice
            label="الاشتراك الجديد يتحسب من إمتى؟"
            value={from}
            onChange={setFeesFrom}
            options={[
              { value: 'now', label: 'من الشهر ده', hint: 'الشهور اللي فاتت زي ما هي' },
              { value: 'start', label: 'من بداية الحساب', hint: 'المتأخرات القديمة هتتحسب من جديد' },
            ]}
          />
          <DecisionField key={savedFees} value={decision} onChange={setDecision} later="هيتحفظ ويفضل متعلّم عليه" />
        </form>
      )}

      <div className="section-head" style={{ marginTop: '1rem' }}>
        <p style={{ margin: 0 }} className="num">
          المتوقع شهرياً — الإقامة: <strong>{money(totalRes)}</strong> · الملاك/الصيانة: <strong>{money(totalOwn)}</strong> · الإجمالي:{' '}
          <strong>{money(totalRes + totalOwn)}</strong>
        </p>
        {isAdmin && (
          <div className="actions">
            {msg && <span className={msg === 'تم الحفظ' ? 'ok' : 'error'}>{msg}</span>}
            <button type="button" className="primary" disabled={busy} onClick={() => (!feeChanges.length || !feeBox.current || feeBox.current.reportValidity()) && void save()}>
              {busy ? 'جارٍ الحفظ...' : 'حفظ بيانات الوحدات'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Whoever the union deals with about the unit: its owner or its tenant. While it is rented the owner's details stay behind a fold, for the owner's share. */
function UnitHolder({
  unit,
  phone,
  onHolder,
  onChange,
}: {
  unit: ExtendedUnit;
  phone: string;
  onHolder: (o: UnitOccupancy) => void;
  onChange: (patch: Partial<ExtendedUnit>) => void;
}) {
  const n = unit.unitNumber;
  const rented = unit.occupancy === 'rented';
  const owner = (phoneValue: string) => (
    <>
      <input aria-label={`اسم مالك وحدة ${n}`} placeholder="اسم المالك" value={unit.ownerName} onChange={(e) => onChange({ ownerName: e.target.value })} />
      <input aria-label={`واتساب مالك وحدة ${n}`} type="tel" dir="ltr" placeholder="01xxxxxxxxx" value={phoneValue} onChange={(e) => onChange({ ownerPhone: e.target.value })} />
    </>
  );
  return (
    <div className="stack unit-holder">
      <select aria-label={`وحدة ${n} مع مين`} value={unit.occupancy} onChange={(e) => onHolder(e.target.value as UnitOccupancy)}>
        {(Object.keys(UNIT_OCCUPANCY_LABEL) as UnitOccupancy[]).map((k) => (
          <option key={k} value={k}>
            {UNIT_OCCUPANCY_LABEL[k]}
          </option>
        ))}
      </select>
      {rented ? (
        <>
          <input aria-label={`اسم مستأجر وحدة ${n}`} placeholder="اسم المستأجر" value={unit.tenantName} onChange={(e) => onChange({ tenantName: e.target.value })} />
          <input aria-label={`واتساب مستأجر وحدة ${n}`} type="tel" dir="ltr" placeholder="01xxxxxxxxx" value={phone} onChange={(e) => onChange({ tenantPhone: e.target.value })} />
          <details className="more">
            <summary>المالك (لمساهمته بس)</summary>
            <div className="stack unit-holder">{owner(unit.ownerPhone)}</div>
          </details>
        </>
      ) : (
        owner(phone)
      )}
    </div>
  );
}
