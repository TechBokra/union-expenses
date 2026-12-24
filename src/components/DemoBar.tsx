import { useNavigate } from 'react-router-dom';
import { DEMO_ROLE_LABEL, enterDemoAs, useDemoRole, type DemoRole } from '../demo/roles';
import { useFilters } from '../store/filters';
import { clearQueries } from '../data';

/** On top of every demo page: says the data isn't real, switches the role, and leads out to the real site. */
export function DemoBar() {
  const role = useDemoRole();
  const clear = useFilters((s) => s.clear);
  const navigate = useNavigate();
  return (
    <aside className="demo-bar no-print" aria-label="النسخة التجريبية">
      <strong>نسخة تجريبية</strong>
      <span className="demo-note">كل الأسماء والأرقام مش حقيقية</span>
      {role && (
        <label>
          بتتفرج كـ
          <select
            value={role}
            onChange={(e) => {
              enterDemoAs(e.target.value as DemoRole);
              clear();
              clearQueries();
              navigate('/');
            }}
          >
            {(Object.keys(DEMO_ROLE_LABEL) as DemoRole[]).map((r) => (
              <option key={r} value={r}>
                {DEMO_ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
      )}
      {/* Plain links: leaving the demo loads the real app again. */}
      <a href="/">خروج</a>
    </aside>
  );
}
