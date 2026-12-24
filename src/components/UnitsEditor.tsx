import { useEffect, useState } from 'react';
import { api, mutate } from '../data';
import { unitsLoaded, useBuilding, useOccupants, useUnits } from '../hooks';
import { getUnitPhones, saveUnitDetails, unitPublicUrl } from '../services/arrears';
import { exportUnitsTemplateCsv, money } from '../services/export';
import { parseUnitRows } from '../services/unitsImport';
import { readXlsxRows } from '../services/sheet';
import Papa from 'papaparse';
import { suggestedOccupancy } from '../services/occupancy';
import { assertOpsLoaded, opsSaved } from '../services/unionOps';
import { useIsAdmin, useSession } from '../store/session';
import {
  OCCUPANT_LABEL,
  UNIT_OCCUPANCY_LABEL,
  UNIT_TYPE_LABEL,
  type UnitOccupancy,
  type UnitType,
} from '../types';
import { errorText } from '../lib/errors';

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
  const [resRate, setResRate] = useState(0);
  const [ownerRate, setOwnerRate] = useState(0);
  const [rateScope, setRateScope] = useState<'all' | 'apartment'>('all');
  const [editorTab, setEditorTab] = useState<'fees' | 'opening'>('fees');
  const [copiedUnit, setCopiedUnit] = useState('');
  const [msg, setMsg] = useState('');
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => setDraft(units), [JSON.stringify(units)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setPhones(savedPhones), [JSON.stringify(savedPhones)]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (i: number, patch: Partial<(typeof units)[number]>) =>
    setDraft(draft.map((u, j) => (j === i ? { ...u, ...patch } : u)));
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
    setBusy(true);
    try {
      // First of all: boxes whose saved figures never arrived are empty here, and would be saved as zeros.
      assertOpsLoaded(buildingId);
      if (!unitsLoaded(buildingId)) throw new Error('جدول الوحدات لسه ما اتحملش، فمحفظناش حاجة. اتأكد من النت وحاول تاني.');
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
              tenantName: u.tenantName,
              ownerPhone: u.ownerPhone,
              tenantPhone: u.tenantPhone,
              accessCode: u.accessCode,
            },
          ]),
        ),
        Object.fromEntries(draft.map((u) => [u.unitNumber, phones[u.unitNumber] || u.tenantPhone || u.ownerPhone || ''])),
        {
          actorName: actorName || 'مدير الاتحاد',
          actorRole: 'مدير الاتحاد',
          action: 'تحديث جدول الوحدات والرسوم',
          target: building?.name ?? 'العمارة',
          details: `${draft.length} وحدة · إجمالي الإقامة ${totalRes} ج.م · الملاك ${totalOwn} ج.م`,
        },
      );
      setMsg((await opsSaved(buildingId)) ? 'تم الحفظ' : 'التعديل ما اتحفظش كله. حاول تاني.');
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
            الأرصدة الافتتاحية وأرقام المالك والمستأجر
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

      {isAdmin && editorTab === 'fees' && (
        <div className="filters">
          <label>
            تطبيق الحاسبة على
            <select value={rateScope} onChange={(e) => setRateScope(e.target.value as 'all' | 'apartment')}>
              <option value="all">جميع الوحدات</option>
              <option value="apartment">الشقق السكنية فقط (باستثناء المحلات)</option>
            </select>
          </label>
          <label>
            سعر متر الإقامة
            <input type="number" min="0" step="0.5" value={resRate || ''} onChange={(e) => setResRate(Number(e.target.value))} />
          </label>
          <button
            type="button"
            onClick={() =>
              setDraft(
                draft.map((u) =>
                  rateScope === 'apartment' && u.unitType !== 'apartment'
                    ? u
                    : { ...u, monthlyFee: Math.round(u.areaM2 * resRate * 100) / 100 },
                ),
              )
            }
            disabled={!resRate}
          >
            احسب الإقامة
          </button>
          <label>
            سعر متر الملاك/الصيانة
            <input type="number" min="0" step="0.5" value={ownerRate || ''} onChange={(e) => setOwnerRate(Number(e.target.value))} />
          </label>
          <button
            type="button"
            onClick={() =>
              setDraft(
                draft.map((u) =>
                  rateScope === 'apartment' && u.unitType !== 'apartment'
                    ? u
                    : { ...u, ownerFee: Math.round(u.areaM2 * ownerRate * 100) / 100 },
                ),
              )
            }
            disabled={!ownerRate}
          >
            احسب الملاك
          </button>
        </div>
      )}

      <div className="table-wrap">
        {editorTab === 'fees' ? (
          <table>
            <thead>
              <tr>
                <th>الوحدة</th>
                <th>التصنيف</th>
                <th className="num">المساحة (م²)</th>
                <th>الإشغال</th>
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
                        <select value={u.occupancy} onChange={(e) => set(i, { occupancy: e.target.value as UnitOccupancy })}>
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
                            <button type="button" className="link small" style={{ display: 'block', marginTop: 4 }} onClick={() => set(i, { occupancy: hint })}>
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
                        {[u.ownerName && `مالك: ${u.ownerName}`, u.tenantName && `مستأجر: ${u.tenantName}`].filter(Boolean).join(' · ') || '—'}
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
                <th>اسم وهاتف المالك</th>
                <th>اسم وهاتف المستأجر / الساكن</th>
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
                        <div className="stack" style={{ gap: '0.35rem' }}>
                          <input
                            placeholder="اسم المالك"
                            value={u.ownerName}
                            onChange={(e) => set(i, { ownerName: e.target.value })}
                          />
                          <input
                            type="tel"
                            dir="ltr"
                            placeholder="واتساب المالك"
                            value={u.ownerPhone}
                            onChange={(e) => set(i, { ownerPhone: e.target.value })}
                          />
                        </div>
                      ) : (
                        u.ownerName || '—'
                      )}
                    </td>
                    <td>
                      {isAdmin ? (
                        <div className="stack" style={{ gap: '0.35rem' }}>
                          <input
                            placeholder="اسم الساكن/المستأجر"
                            value={u.tenantName}
                            onChange={(e) => set(i, { tenantName: e.target.value })}
                          />
                          <input
                            type="tel"
                            dir="ltr"
                            placeholder="01xxxxxxxxx"
                            value={phones[u.unitNumber] ?? u.tenantPhone ?? ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setPhones((p) => ({ ...p, [u.unitNumber]: val }));
                              set(i, { tenantPhone: val });
                            }}
                          />
                        </div>
                      ) : (
                        u.tenantName || '—'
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

      <div className="section-head" style={{ marginTop: '1rem' }}>
        <p style={{ margin: 0 }} className="num">
          المتوقع شهرياً — الإقامة: <strong>{money(totalRes)}</strong> · الملاك/الصيانة: <strong>{money(totalOwn)}</strong> · الإجمالي:{' '}
          <strong>{money(totalRes + totalOwn)}</strong>
        </p>
        {isAdmin && (
          <div className="actions">
            {msg && <span className={msg === 'تم الحفظ' ? 'ok' : 'error'}>{msg}</span>}
            <button type="button" className="primary" disabled={busy} onClick={save}>
              {busy ? 'جارٍ الحفظ...' : 'حفظ بيانات الوحدات'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
