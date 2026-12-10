import { useEffect, useState } from 'react';
import { api, mutate } from '../data';
import { useOccupants, useUnits } from '../hooks';
import { getUnitPhones, saveUnitMetaMap, setUnitPhone } from '../services/arrears';
import { money } from '../services/export';
import { useIsAdmin, useSession } from '../store/session';
import { OCCUPANT_LABEL, UNIT_OCCUPANCY_LABEL, type UnitOccupancy } from '../types';

/** Area, occupancy status, residency fee, owner building fee, and WhatsApp phone per unit. */
export function UnitsEditor({ paidUnits }: { paidUnits: Set<string | undefined> }) {
  const units = useUnits();
  const isAdmin = useIsAdmin();
  const buildingId = useSession((s) => s.buildingId);
  const occupants = useOccupants();
  const [draft, setDraft] = useState(units);
  const [phones, setPhones] = useState<Record<string, string>>(() => getUnitPhones(buildingId));
  const [resRate, setResRate] = useState(0);
  const [ownerRate, setOwnerRate] = useState(0);
  const [msg, setMsg] = useState('');

  useEffect(() => setDraft(units), [JSON.stringify(units)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setPhones(getUnitPhones(buildingId)), [buildingId]);

  const set = (i: number, patch: Partial<(typeof units)[number]>) => setDraft(draft.map((u, j) => (j === i ? { ...u, ...patch } : u)));
  const totalRes = draft.reduce((s, u) => s + u.monthlyFee, 0);
  const totalOwn = draft.reduce((s, u) => s + u.ownerFee, 0);

  async function save() {
    setMsg('');
    try {
      await mutate(() =>
        api.saveUnits(
          draft.map((u) => ({
            buildingId: u.buildingId,
            unitNumber: u.unitNumber,
            areaM2: u.areaM2,
            monthlyFee: u.monthlyFee,
          })),
        ),
      );
      saveUnitMetaMap(
        buildingId,
        Object.fromEntries(draft.map((u) => [u.unitNumber, { ownerFee: u.ownerFee, occupancy: u.occupancy }])),
      );
      for (const u of draft) {
        setUnitPhone(buildingId, u.unitNumber, phones[u.unitNumber] ?? '');
      }
      setMsg('تم الحفظ');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'حدث خطأ');
    }
  }

  return (
    <div className="panel inline">
      {isAdmin && (
        <div className="filters">
          <label>
            سعر متر الإقامة
            <input type="number" min="0" step="0.5" value={resRate || ''} onChange={(e) => setResRate(Number(e.target.value))} />
          </label>
          <button
            type="button"
            onClick={() => setDraft(draft.map((u) => ({ ...u, monthlyFee: Math.round(u.areaM2 * resRate * 100) / 100 })))}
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
            onClick={() => setDraft(draft.map((u) => ({ ...u, ownerFee: Math.round(u.areaM2 * ownerRate * 100) / 100 })))}
            disabled={!ownerRate}
          >
            احسب الملاك
          </button>
        </div>
      )}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>الشقة</th>
              <th className="num">المساحة (م²)</th>
              <th>حالة الإشغال</th>
              <th className="num">اشتراك الإقامة (الشاغل)</th>
              <th className="num">مساهمة العمارة (المالك)</th>
              {isAdmin && <th>واتساب (اختياري)</th>}
              <th>السكان</th>
              <th>هذا الشهر</th>
            </tr>
          </thead>
          <tbody>
            {draft.map((u, i) => (
              <tr key={u.unitNumber}>
                <td className="num">شقة {u.unitNumber}</td>
                <td className="num">
                  {isAdmin ? (
                    <input type="number" min="0" value={u.areaM2 || ''} onChange={(e) => set(i, { areaM2: Number(e.target.value) })} />
                  ) : (
                    u.areaM2 || '—'
                  )}
                </td>
                <td>
                  {isAdmin ? (
                    <select value={u.occupancy} onChange={(e) => set(i, { occupancy: e.target.value as UnitOccupancy })}>
                      {(Object.keys(UNIT_OCCUPANCY_LABEL) as UnitOccupancy[]).map((k) => (
                        <option key={k} value={k}>
                          {UNIT_OCCUPANCY_LABEL[k]}
                        </option>
                      ))}
                    </select>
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
                {isAdmin && (
                  <td>
                    <input
                      type="tel"
                      dir="ltr"
                      placeholder="01xxxxxxxxx"
                      value={phones[u.unitNumber] ?? ''}
                      onChange={(e) => setPhones((p) => ({ ...p, [u.unitNumber]: e.target.value }))}
                    />
                  </td>
                )}
                <td>
                  {occupants
                    .filter((o) => o.unit === u.unitNumber)
                    .map((o) => `${o.name}${o.type ? ` (${OCCUPANT_LABEL[o.type]})` : ''}`)
                    .join('، ') || <span className="muted">—</span>}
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
      </div>
      <div className="section-head" style={{ marginTop: '1rem' }}>
        <p style={{ margin: 0 }} className="num">
          المتوقع شهرياً — الإقامة: <strong>{money(totalRes)}</strong> · الملاك/الصيانة: <strong>{money(totalOwn)}</strong> · الإجمالي:{' '}
          <strong>{money(totalRes + totalOwn)}</strong>
        </p>
        {isAdmin && (
          <div className="actions">
            {msg && <span className={msg === 'تم الحفظ' ? 'ok' : 'error'}>{msg}</span>}
            <button type="button" className="primary" onClick={save}>
              حفظ بيانات الشقق
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
