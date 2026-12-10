import buildingFacadeImg from '../assets/images/building_facade_default_1796933964826.jpg';
import { SummaryCards } from '../components/SummaryCards';
import { api, useQuery } from '../data';
import { useBuilding, useBuildingPhoto, useCategories, useTransactions, useUnits } from '../hooks';
import { computeUnitArrears, getBillingStartMonth } from '../services/arrears';
import { money } from '../services/export';
import { summarize, summarizeByFund } from '../services/reports';
import { useSession } from '../store/session';
import { OCCUPANT_LABEL, STATUS_LABEL, UNIT_OCCUPANCY_LABEL } from '../types';

/** Home screen for residents / owners / tenants: separates residency operating dues from owners' building fund. */
export function MyHome() {
  const building = useBuilding();
  const photo = useBuildingPhoto();
  const { buildingId, buildings } = useSession();
  const me = buildings.find((b) => b.id === buildingId);
  const unit = me?.unitNumber ?? (buildings.length ? undefined : '1'); // local demo: unit 1
  const units = useUnits();
  const { list: categories, name: catName } = useCategories();
  const all = useTransactions();
  const month = new Date().toISOString().slice(0, 7);

  const arrears = computeUnitArrears({
    units,
    transactions: all,
    categories,
    targetMonth: month,
    startMonth: getBillingStartMonth(buildingId),
  });
  const funds = summarizeByFund(all, categories);
  const myRow = arrears.rows.find((r) => r.unitNumber === unit);
  const fee = myRow?.monthlyFee ?? 0;
  const ownerFee = myRow?.ownerFee ?? 0;
  const paidThisMonth = myRow?.paidThisMonth ?? 0;
  const residencyArrears = myRow?.residencyArrears ?? 0;
  const ownerArrears = myRow?.ownerArrears ?? 0;
  const cumulativeArrears = myRow?.cumulativeArrears ?? 0;
  const overdueMonths = myRow?.overdueMonths ?? 0;

  const mine = all.filter((t) => t.type === 'income' && t.unitNumber === unit);
  const announcements = useQuery(() => api.listAnnouncements(buildingId), [buildingId], []);
  const state =
    paidThisMonth === 0 ? 'لم تُسجَّل دفعة' : fee + ownerFee > 0 && paidThisMonth < fee + ownerFee ? 'مدفوع جزئياً' : 'مدفوع';
  const isTenant = me?.occupantType === 'tenant';

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>{building?.name ?? 'عمارتي'}</h1>
          <p className="page-head-sub">{building?.address ?? 'بوابة الساكن'}</p>
        </div>
      </header>
      <div className="hero">
        <div className="building-photo-wrap">
          <img
            className="building-photo"
            src={photo || buildingFacadeImg}
            alt={building?.name ?? 'صورة العمارة'}
            referrerPolicy="no-referrer"
          />
        </div>
        <div className="panel">
          <div className="section-head" style={{ margin: '0 0 0.5rem' }}>
            <h3 style={{ margin: 0 }}>شقتي {unit ? `رقم ${unit}` : ''}</h3>
            <span className="muted small">
              {me?.occupantType ? OCCUPANT_LABEL[me.occupantType] : myRow ? UNIT_OCCUPANCY_LABEL[myRow.occupancy] : ''}
            </span>
          </div>
          <p>
            اشتراك الإقامة والتشغيل (على الشاغل):{' '}
            <strong className="num">{fee ? money(fee) : 'لم يُحدد بعد'}</strong>
            {residencyArrears > 0 ? (
              <span className="bad-text num"> · متأخر: {money(residencyArrears)}</span>
            ) : (
              <span className="ok small"> · منتظم</span>
            )}
          </p>
          <p>
            مساهمة العمارة والأصول (على المالك):{' '}
            <strong className="num">{ownerFee ? money(ownerFee) : 'غير مفروضة'}</strong>
            {isTenant && <span className="muted small"> (للاطلاع — تخص صاحب العقار)</span>}
            {!isTenant && ownerFee > 0 && (
              ownerArrears > 0 ? (
                <span className="warn-text num"> · متأخر: {money(ownerArrears)}</span>
              ) : (
                <span className="ok small"> · منتظم</span>
              )
            )}
          </p>
          <p>
            سداد شهر {month}:{' '}
            <span className={`tag ${state === 'مدفوع' ? 'Paid' : state === 'مدفوع جزئياً' ? 'Partial' : 'Unpaid'}`}>
              {state}
            </span>
            {paidThisMonth > 0 && <span className="num"> · {money(paidThisMonth)}</span>}
          </p>
          <div style={{ marginTop: '0.85rem', paddingTop: '0.85rem', borderTop: '1px solid var(--line)' }}>
            {cumulativeArrears > 0 ? (
              <p className="bad-text num" style={{ margin: 0 }}>
                إجمالي المتأخرات التراكمية على الشقة (منذ {arrears.startMonth}): {money(cumulativeArrears)} (عن{' '}
                {overdueMonths} {overdueMonths === 1 ? 'شهر' : 'شهور'})
              </p>
            ) : (
              <p className="ok" style={{ margin: 0 }}>
                الموقف التراكمي: لا توجد متأخرات سابقة
              </p>
            )}
          </div>
        </div>
      </div>

      <h3>مدفوعاتي</h3>
      {mine.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>البيان</th>
                <th>الصندوق / الفئة</th>
                <th className="num">المبلغ</th>
                <th>الحالة</th>
              </tr>
            </thead>
            <tbody>
              {mine.map((t) => (
                <tr key={t.id}>
                  <td className="num">{t.date}</td>
                  <td>{t.description}</td>
                  <td>{catName(t.categoryId)}</td>
                  <td className="num">{money(t.amount)}</td>
                  <td>
                    <span className={`tag ${t.status}`}>{STATUS_LABEL[t.status]}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty-state">
          <p>لا توجد مدفوعات مسجّلة لشقتك حتى الآن.</p>
        </div>
      )}

      <h3>حسابات العمارة والصندوقان المستقلان</h3>
      <SummaryCards s={summarize(all)} />
      <div className="two-col even" style={{ marginTop: '1rem' }}>
        <div className="panel">
          <h4>صندوق الإقامة والتشغيل اليومي</h4>
          <p className="num">
            الإيرادات: {money(funds.residency.income)} · المصروفات: {money(funds.residency.expense)} · الرصيد:{' '}
            <strong className={funds.residency.balance < 0 ? 'bad-text' : 'ok'}>
              {money(funds.residency.balance)}
            </strong>
          </p>
        </div>
        <div className="panel">
          <h4>صندوق العمارة والأصول (الملاك)</h4>
          <p className="num">
            الإيرادات: {money(funds.building.income)} · المصروفات: {money(funds.building.expense)} · الرصيد:{' '}
            <strong className={funds.building.balance < 0 ? 'bad-text' : 'ok'}>
              {money(funds.building.balance)}
            </strong>
          </p>
        </div>
      </div>

      <h3>الإعلانات</h3>
      {announcements.map((a) => (
        <article key={a.id} className="announcement">
          <strong>{a.title}</strong>
          <span className="muted small"> · {a.date}</span>
          <p>{a.body}</p>
        </article>
      ))}
      {!announcements.length && (
        <div className="empty-state">
          <p>لا توجد إعلانات منشورة حالياً.</p>
        </div>
      )}
    </section>
  );
}
