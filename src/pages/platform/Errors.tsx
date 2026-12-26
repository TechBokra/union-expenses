import { useEffect, useState } from 'react';
import { num } from '../../lib/dates';
import { errorText } from '../../lib/errors';
import { clearErrors, siteErrors, type AppError } from '../../services/crash';

/** The screen's Arabic name, from the first part of its address. */
const PLACES: Record<string, string> = {
  '': 'الرئيسية',
  payments: 'التحصيل',
  transactions: 'المعاملات',
  maintenance: 'الأعمال',
  votes: 'التصويت',
  fund: 'الصندوق والميزانية',
  building: 'العمارة والوحدات',
  reports: 'التقارير',
  notifications: 'الإعلانات',
  settings: 'المجلس والإعدادات',
  law: 'قانون الاتحاد',
  compound: 'الكمبوند',
  portfolio: 'كل العمارات',
  'general-assembly': 'الجمعية العمومية',
  dues: 'حساب مقدم الخدمة',
  account: 'حسابي',
  platform: 'إدارة الموقع',
  login: 'دخول السكان',
  admin: 'دخول الإدارة',
  unit: 'صفحة الوحدة',
  r: 'التقرير العام',
  b: 'رابط العمارة',
  search: 'البحث',
  city: 'أحياء المدينة',
  'reset-password': 'كلمة مرور جديدة',
};
const placeName = (path: string) => PLACES[path.split('/')[1] ?? ''] ?? 'صفحة تانية';

/** What broke on people's devices in the last 30 days. */
export function ErrorsTab() {
  const [list, setList] = useState<AppError[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    siteErrors().then(setList, (e) => setErr(errorText(e)));
  }, []);
  if (err) return <p className="error">{err}</p>;
  if (!list) return <p className="center">جارٍ التحميل...</p>;
  return (
    <div className="panel inline">
      <h2>أعطال التطبيق</h2>
      <p className="muted">الأعطال اللي حصلت على أجهزة الناس في آخر 30 يوم. من غير أسماء ولا بيانات عمارات.</p>
      {list.length === 0 ? (
        <p className="ok">مفيش أعطال متسجلة.</p>
      ) : (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>العطل</th>
                  <th>الصفحة</th>
                  <th>المرات</th>
                  <th>آخر مرة</th>
                </tr>
              </thead>
              <tbody>
                {list.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <details>
                        <summary>عطل رقم {num(e.id)}</summary>
                        <p className="muted small">التفاصيل دي للمبرمج، ابعتهاله زي ما هي:</p>
                        <pre dir="ltr" className="small" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                          {e.message}
                          {'\n'}
                          {e.version}
                          {'\n'}
                          {e.stack}
                        </pre>
                      </details>
                    </td>
                    <td>{placeName(e.place)}</td>
                    <td className="num">{num(e.times)}</td>
                    <td>{new Date(e.last_at).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="link danger" onClick={() => clearErrors().then(() => setList([]), (e) => setErr(errorText(e)))}>
            امسح القائمة
          </button>
        </>
      )}
    </div>
  );
}
