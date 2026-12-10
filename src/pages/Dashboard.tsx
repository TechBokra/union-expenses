import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminOnly } from '../components/Can';
import { SummaryCards } from '../components/SummaryCards';
import { TxForm } from '../components/TxForm';
import { TxTable } from '../components/TxTable';
import { api, mutate, useQuery } from '../data';
import { useBuilding, useCategories, useTransactions, useUnits } from '../hooks';
import { computeUnitArrears, getBillingStartMonth } from '../services/arrears';
import { money } from '../services/export';
import { summarize, summarizeByFund } from '../services/reports';
import { useSession } from '../store/session';

export function Dashboard() {
  const buildingId = useSession((s) => s.buildingId);
  const building = useBuilding();
  const units = useUnits();
  const { list: categories } = useCategories();
  const all = useTransactions();
  const announcements = useQuery(() => api.listAnnouncements(buildingId), [buildingId], []);
  const month = new Date().toISOString().slice(0, 7);
  const thisMonth = all.filter((t) => t.date.startsWith(month));
  const recent = [...all].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);

  const arrears = computeUnitArrears({
    units,
    transactions: all,
    categories,
    targetMonth: month,
    startMonth: getBillingStartMonth(buildingId),
  });
  const funds = summarizeByFund(all, categories);

  useEffect(() => {
    if (announcements.length) localStorage.setItem(`ann-seen-${buildingId}`, announcements[0].date);
  }, [announcements, buildingId]);
  const [adding, setAdding] = useState<null | 'expense' | 'income'>(null);
  const [ann, setAnn] = useState({ title: '', body: '' });

  async function postAnnouncement() {
    if (!ann.title.trim()) return;
    await mutate(() => api.addAnnouncement({ buildingId, ...ann, date: new Date().toISOString().slice(0, 10) }));
    setAnn({ title: '', body: '' });
  }

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>لوحة الإدارة</h1>
          <p className="page-head-sub">
            {building?.name ?? 'العمارة'} · شهر {month}
          </p>
        </div>
        <AdminOnly>
          <div className="actions">
            <button className="primary" onClick={() => setAdding('expense')}>
              + مصروف جديد
            </button>
            <button onClick={() => setAdding('income')}>+ إيراد جديد</button>
          </div>
        </AdminOnly>
      </header>

      <div className="section-head">
        <h3>ملخص هذا الشهر ({month})</h3>
        <Link to="/payments" className="small">
          متابعة التحصيل ({arrears.collectionRateThisMonth}%) ←
        </Link>
      </div>
      <SummaryCards s={summarize(thisMonth)} />

      <div className="section-head">
        <h3>أرصدة الصندوقين المستقلين (منذ {arrears.startMonth})</h3>
        <Link to="/building" className="small">
          توزيع وحسابات العمارة ←
        </Link>
      </div>
      <div className="two-col even" style={{ marginBottom: '0.5rem' }}>
        <div className="panel">
          <div className="section-head" style={{ margin: '0 0 0.5rem' }}>
            <h4 style={{ margin: 0 }}>صندوق الإقامة والتشغيل اليومي</h4>
            <span className="muted small">على الشاغل الفعلي</span>
          </div>
          <p className="muted small">رواتب، نظافة، كهرباء ومياه السلم، تشغيل يومي</p>
          <p style={{ marginTop: '0.6rem' }}>
            الرصيد الصافي:{' '}
            <strong className={`num ${funds.residency.balance < 0 ? 'bad-text' : 'ok'}`}>
              {money(funds.residency.balance)}
            </strong>
          </p>
          <p className="small muted num">
            إيرادات: {money(funds.residency.income)} · مصروفات: {money(funds.residency.expense)}
            {arrears.totalResidencyArrears > 0 && (
              <span className="bad-text"> · متأخرات شقق: {money(arrears.totalResidencyArrears)}</span>
            )}
          </p>
        </div>
        <div className="panel">
          <div className="section-head" style={{ margin: '0 0 0.5rem' }}>
            <h4 style={{ margin: 0 }}>صندوق العمارة والأصول</h4>
            <span className="muted small">على صاحب العقار</span>
          </div>
          <p className="muted small">صيانة المصعد، عزل وترميم، تجديد شبكات، وديعة الملاك</p>
          <p style={{ marginTop: '0.6rem' }}>
            الرصيد الصافي:{' '}
            <strong className={`num ${funds.building.balance < 0 ? 'bad-text' : 'ok'}`}>
              {money(funds.building.balance)}
            </strong>
          </p>
          <p className="small muted num">
            إيرادات: {money(funds.building.income)} · مصروفات: {money(funds.building.expense)}
            {arrears.totalOwnerArrears > 0 && (
              <span className="bad-text"> · متأخرات ملاك: {money(arrears.totalOwnerArrears)}</span>
            )}
          </p>
        </div>
      </div>

      <div className="section-head">
        <h3>الموقف المالي الإجمالي</h3>
        <Link to="/reports" className="small">
          التقارير التفصيلية ←
        </Link>
      </div>
      <SummaryCards
        itemsOverride={[
          {
            label: 'الرصيد الكلي للصندوقين',
            value: money(summarize(all).balance),
            hint: `إيرادات ${money(summarize(all).income)} · مصروفات ${money(summarize(all).expense)}`,
            tone: summarize(all).balance < 0 ? 'bad' : 'good',
          },
          {
            label: 'إجمالي المتأخرات التراكمية',
            value: money(arrears.totalCumulativeArrears),
            hint:
              arrears.delinquentUnitsCount > 0
                ? `إقامة ${money(arrears.totalResidencyArrears)} · ملاك ${money(arrears.totalOwnerArrears)}`
                : 'كل الشقق مسددة بالكامل',
            tone: arrears.totalCumulativeArrears > 0 ? 'bad' : 'good',
          },
          {
            label: 'تحصيل الشهر الحالي',
            value: `${arrears.paidThisMonthCount} / ${units.length} شقة`,
            hint: `${money(arrears.collectedThisMonth)} من أصل ${money(arrears.expectedThisMonth)}`,
            tone: arrears.collectionRateThisMonth >= 80 ? 'good' : 'warn',
          },
          {
            label: 'مصروفات غير مدفوعة',
            value: money(summarize(all).unpaid),
            hint: 'التزامات معلقة على العمارة',
            tone: summarize(all).unpaid > 0 ? 'warn' : undefined,
          },
        ]}
      />

      <div className="two-col">
        <div>
          <div className="section-head">
            <h3>آخر المعاملات</h3>
            <Link to="/transactions" className="small">
              عرض الكل ←
            </Link>
          </div>
          <TxTable rows={recent} />
        </div>
        <div>
          <div className="section-head">
            <h3>الإعلانات</h3>
          </div>
          <div className="panel">
            <AdminOnly>
              <div className="ann-form">
                <input placeholder="عنوان الإعلان" value={ann.title} onChange={(e) => setAnn({ ...ann, title: e.target.value })} />
                <textarea placeholder="التفاصيل للسكان..." value={ann.body} onChange={(e) => setAnn({ ...ann, body: e.target.value })} />
                <button onClick={postAnnouncement}>نشر الإعلان</button>
              </div>
            </AdminOnly>
            {announcements.map((a) => (
              <article key={a.id} className="announcement">
                <strong>{a.title}</strong>
                <span className="muted small"> · {a.date}</span>
                <p>{a.body}</p>
                <AdminOnly>
                  <button className="link danger" onClick={() => mutate(() => api.deleteAnnouncement(a.id))}>
                    حذف
                  </button>
                </AdminOnly>
              </article>
            ))}
            {!announcements.length && <p className="muted">لا توجد إعلانات منشورة حالياً.</p>}
          </div>
        </div>
      </div>
      {adding && <TxForm defaultType={adding} onClose={() => setAdding(null)} />}
    </section>
  );
}
