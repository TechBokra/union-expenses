import { api, useQuery } from '../data';
import { SummaryCards } from '../components/SummaryCards';
import { useBuilding, useBuildingPhoto, useTransactions, useUnits } from '../hooks';
import { money } from '../services/export';
import { summarize } from '../services/reports';
import { useSession } from '../store/session';
import { OCCUPANT_LABEL, STATUS_LABEL } from '../types';

/** Home screen for residents / owners / tenants: their apartment first, then the building. */
export function MyHome() {
  const building = useBuilding();
  const photo = useBuildingPhoto();
  const { buildingId, buildings } = useSession();
  const me = buildings.find((b) => b.id === buildingId);
  const unit = me?.unitNumber ?? (buildings.length ? undefined : '1'); // local demo: unit 1
  const units = useUnits();
  const fee = units.find((u) => u.unitNumber === unit)?.monthlyFee ?? 0;
  const all = useTransactions();
  const mine = all.filter((t) => t.type === 'income' && t.unitNumber === unit);
  const month = new Date().toISOString().slice(0, 7);
  const paidThisMonth = mine.filter((t) => t.date.startsWith(month) && t.status === 'Paid').reduce((s, t) => s + t.amount, 0);
  const announcements = useQuery(() => api.listAnnouncements(buildingId), [buildingId], []);
  const state = paidThisMonth === 0 ? 'لم تُسجَّل دفعة' : fee > 0 && paidThisMonth < fee ? 'مدفوع جزئياً' : 'مدفوع';

  return (
    <section>
      <header className="page-head">
        <h1>{building?.name ?? 'عمارتي'}</h1>
      </header>
      <div className="hero">
        {photo ? <img className="building-photo" src={photo} alt={building?.name} /> : <div />}
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>شقتي {unit ? `رقم ${unit}` : ''}</h3>
          {me?.occupantType && <p>الصفة: {OCCUPANT_LABEL[me.occupantType]}</p>}
          <p>الاشتراك الشهري: {fee ? money(fee) : 'لم يحدده المدير بعد'}</p>
          <p>
            هذا الشهر ({month}): <span className={`tag ${state === 'مدفوع' ? 'Paid' : 'Unpaid'}`}>{state}</span>
            {paidThisMonth > 0 && ` · ${money(paidThisMonth)}`}
          </p>
          {fee > paidThisMonth && <p className="warn-text">المتبقي: {money(fee - paidThisMonth)}</p>}
        </div>
      </div>

      <h3>مدفوعاتي</h3>
      {mine.length ? (
        <table>
          <thead>
            <tr>
              <th>التاريخ</th>
              <th>البيان</th>
              <th>المبلغ</th>
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            {mine.map((t) => (
              <tr key={t.id}>
                <td className="num">{t.date}</td>
                <td>{t.description}</td>
                <td className="num">{money(t.amount)}</td>
                <td>
                  <span className={`tag ${t.status}`}>{STATUS_LABEL[t.status]}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">لا توجد مدفوعات مسجّلة لشقتك.</p>
      )}

      <h3>حسابات العمارة (منذ البداية)</h3>
      <SummaryCards s={summarize(all)} />

      <h3>الإعلانات</h3>
      {announcements.map((a) => (
        <article key={a.id} className="announcement">
          <strong>{a.title}</strong>
          <small className="muted"> · {a.date}</small>
          <p>{a.body}</p>
        </article>
      ))}
      {!announcements.length && <p className="muted">لا توجد إعلانات.</p>}
    </section>
  );
}
