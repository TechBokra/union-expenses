import { useEffect, useState } from 'react';
import { num } from '../../lib/dates';
import { errorText } from '../../lib/errors';
import { clearErrors, siteErrors, type AppError } from '../../services/crash';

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
                        <summary dir="ltr">{e.message}</summary>
                        <pre dir="ltr" className="small" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                          {e.version}
                          {'\n'}
                          {e.stack}
                        </pre>
                      </details>
                    </td>
                    <td dir="ltr">{e.place}</td>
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
