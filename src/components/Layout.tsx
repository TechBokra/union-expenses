import { NavLink, Outlet } from 'react-router-dom';
import { useBuilding } from '../hooks';
import { useSession } from '../store/session';
import type { Role } from '../types';
import { ROLE_LABEL } from '../types';

const links = [
  { to: '/', label: 'لوحة المعلومات', end: true },
  { to: '/building', label: 'المبنى' },
  { to: '/transactions', label: 'المعاملات' },
  { to: '/payments', label: 'المدفوعات' },
  { to: '/reports', label: 'التقارير' },
  { to: '/settings', label: 'الإعدادات' },
];

export function Layout() {
  const building = useBuilding();
  const { role, setRole } = useSession();
  return (
    <div className="shell">
      <aside className="sidebar no-print">
        <div className="brand">
          <strong>اتحاد الشاغلين</strong>
          <small>{building?.name ?? '...'}</small>
        </div>
        <nav>
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end}>
              {l.label}
            </NavLink>
          ))}
        </nav>
        <label className="role">
          الدور (تجريبي)
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {(['UnionAdmin', 'Resident'] as Role[]).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <footer>
          <small>إصدار مجاني من TechBokra</small>
        </footer>
      </aside>
      <main>
        <Outlet />
      </main>
    </div>
  );
}
