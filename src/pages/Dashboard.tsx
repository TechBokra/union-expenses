import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminOnly } from '../components/Can';
import { SummaryCards } from '../components/SummaryCards';
import { TxForm } from '../components/TxForm';
import { TxTable } from '../components/TxTable';
import { api, mutate, useQuery } from '../data';
import { useTransactions } from '../hooks';
import { summarize } from '../services/reports';
import { useSession } from '../store/session';

export function Dashboard() {
  const buildingId = useSession((s) => s.buildingId);
  const all = useTransactions();
  const announcements = useQuery(() => api.listAnnouncements(buildingId), [buildingId], []);
  const month = new Date().toISOString().slice(0, 7);
  const thisMonth = all.filter((t) => t.date.startsWith(month));
  const recent = [...all].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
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
        <h1>لوحة المعلومات</h1>
        <AdminOnly>
          <div className="actions">
            <button className="primary" onClick={() => setAdding('expense')}>
              + مصروف
            </button>
            <button onClick={() => setAdding('income')}>+ إيراد</button>
          </div>
        </AdminOnly>
      </header>

      <h3>هذا الشهر ({month})</h3>
      <SummaryCards s={summarize(thisMonth)} />
      <h3>الإجمالي منذ البداية</h3>
      <SummaryCards s={summarize(all)} />

      <div className="two-col">
        <div>
          <div className="section-head">
            <h3>آخر المعاملات</h3>
            <Link to="/transactions">عرض الكل</Link>
          </div>
          <TxTable rows={recent} />
        </div>
        <div>
          <h3>الإعلانات</h3>
          <AdminOnly>
            <div className="ann-form">
              <input placeholder="عنوان الإعلان" value={ann.title} onChange={(e) => setAnn({ ...ann, title: e.target.value })} />
              <textarea placeholder="التفاصيل" value={ann.body} onChange={(e) => setAnn({ ...ann, body: e.target.value })} />
              <button onClick={postAnnouncement}>نشر الإعلان</button>
            </div>
          </AdminOnly>
          {announcements.map((a) => (
            <article key={a.id} className="announcement">
              <strong>{a.title}</strong>
              <small className="muted"> · {a.date}</small>
              <p>{a.body}</p>
              <AdminOnly>
                <button className="link danger" onClick={() => mutate(() => api.deleteAnnouncement(a.id))}>
                  حذف
                </button>
              </AdminOnly>
            </article>
          ))}
          {!announcements.length && <p className="muted">لا توجد إعلانات.</p>}
        </div>
      </div>
      {adding && <TxForm defaultType={adding} onClose={() => setAdding(null)} />}
    </section>
  );
}
