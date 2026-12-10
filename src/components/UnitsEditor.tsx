import { useEffect, useState } from 'react';
import { api, mutate } from '../data';
import { useUnits } from '../hooks';
import { money } from '../services/export';
import { useIsAdmin } from '../store/session';

/** Area and monthly fee per unit. The fee differs by area; "fill by rate" sets fee = area × rate. */
export function UnitsEditor({ paidUnits }: { paidUnits: Set<string | undefined> }) {
  const units = useUnits();
  const isAdmin = useIsAdmin();
  const [draft, setDraft] = useState(units);
  const [rate, setRate] = useState(0);
  const [msg, setMsg] = useState('');
  useEffect(() => setDraft(units), [JSON.stringify(units)]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (i: number, patch: Partial<(typeof units)[number]>) => setDraft(draft.map((u, j) => (j === i ? { ...u, ...patch } : u)));
  const total = draft.reduce((s, u) => s + u.monthlyFee, 0);

  async function save() {
    setMsg('');
    try {
      await mutate(() => api.saveUnits(draft));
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
            سعر المتر (ج.م)
            <input type="number" min="0" step="0.5" value={rate || ''} onChange={(e) => setRate(Number(e.target.value))} />
          </label>
          <button onClick={() => setDraft(draft.map((u) => ({ ...u, monthlyFee: Math.round(u.areaM2 * rate * 100) / 100 })))} disabled={!rate}>
            احسب الاشتراك = المساحة × سعر المتر
          </button>
        </div>
      )}
      <table>
        <thead>
          <tr>
            <th>الشقة</th>
            <th>المساحة (م²)</th>
            <th>الاشتراك الشهري (ج.م)</th>
            <th>هذا الشهر</th>
          </tr>
        </thead>
        <tbody>
          {draft.map((u, i) => (
            <tr key={u.unitNumber}>
              <td>{u.unitNumber}</td>
              <td>
                {isAdmin ? (
                  <input type="number" min="0" value={u.areaM2 || ''} onChange={(e) => set(i, { areaM2: Number(e.target.value) })} />
                ) : (
                  u.areaM2 || '—'
                )}
              </td>
              <td>
                {isAdmin ? (
                  <input type="number" min="0" value={u.monthlyFee || ''} onChange={(e) => set(i, { monthlyFee: Number(e.target.value) })} />
                ) : (
                  money(u.monthlyFee)
                )}
              </td>
              <td>
                <span className={`tag ${paidUnits.has(u.unitNumber) ? 'Paid' : 'Unpaid'}`}>{paidUnits.has(u.unitNumber) ? 'دفعت' : 'لم تدفع'}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        إجمالي الاشتراكات الشهرية المتوقعة: <strong>{money(total)}</strong>
      </p>
      {isAdmin && (
        <>
          <button className="primary" onClick={save}>
            حفظ المساحات والاشتراكات
          </button>
          {msg && <span className={msg === 'تم الحفظ' ? 'ok' : 'error'}> {msg}</span>}
        </>
      )}
    </div>
  );
}
