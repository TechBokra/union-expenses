import { useNavigate } from 'react-router-dom';
import { enterDemoAs, type DemoRole } from '../demo/roles';

const DOORS: [DemoRole, string, string][] = [
  ['admin', 'اتفرج كمدير', 'التحصيل والمصروفات والميزانية وعمارتين في كمبوند'],
  ['resident', 'اتفرج كساكن', 'عليك كام، والدفع، وبلاغات الصيانة والتصويت'],
  ['contractor', 'اتفرج كشركة صيانة', 'الشغل المطلوب منك وحسابك في عمارتين'],
  ['cleaner', 'اتفرج كفرد نضافة', 'شغل النهارده وحسابك مع العمارة'],
  ['auditor', 'اتفرج كمراجع حسابات', 'كل الحسابات والتقارير من غير تعديل'],
];

/** First page of the demo: pick whose screens to see. */
export function DemoStart() {
  const navigate = useNavigate();
  return (
    <div className="auth demo-start">
      <div className="panel">
        <img src="/logo.svg" alt="" className="auth-logo" />
        <h1>جرّب الأداة من غير تسجيل</h1>
        <p className="muted">عمارة وكمبوند ببيانات متألفة. دوس على أي حاجة وعدّل براحتك، التعديلات عندك بس وبتتمسح لما تقفل الصفحة.</p>
        <div className="doors">
          {DOORS.map(([role, title, hint]) => (
            <button
              key={role}
              type="button"
              onClick={() => {
                enterDemoAs(role);
                navigate('/');
              }}
            >
              <strong>{title}</strong>
              <span>{hint}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
