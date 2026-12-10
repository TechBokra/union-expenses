import { AdminOnly } from '../components/Can';
import { exportJsonBackup } from '../services/export';
import { resetData } from '../seed';
import { useIsAdmin } from '../store/session';

export function Settings() {
  const isAdmin = useIsAdmin();
  return (
    <section>
      <header className="page-head">
        <h1>الإعدادات</h1>
      </header>
      {!isAdmin && <p className="muted">الإعدادات متاحة لمدير الاتحاد فقط.</p>}
      <AdminOnly>
        <div className="panel inline">
          <h3>نسخة احتياطية</h3>
          <p className="muted">
            البيانات محفوظة في هذا المتصفح فقط. نزّل نسخة JSON بانتظام؛ ستُستخدم أيضاً للانتقال إلى Supabase في المرحلة الثانية.
          </p>
          <button onClick={exportJsonBackup}>تنزيل نسخة JSON</button>
        </div>
        <div className="panel inline">
          <h3>إعادة ضبط البيانات</h3>
          <p className="muted">يحذف كل المعاملات والمرفقات ويعيد البيانات التجريبية.</p>
          <button
            className="danger"
            onClick={async () => {
              if (confirm('سيتم حذف كل البيانات في هذا المتصفح. متابعة؟')) {
                await resetData();
                location.reload();
              }
            }}
          >
            إعادة ضبط
          </button>
        </div>
      </AdminOnly>
    </section>
  );
}
