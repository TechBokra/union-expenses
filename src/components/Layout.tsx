import { NavLink, Outlet } from 'react-router-dom';

import { supabase } from '../data/supabase';
import { api, api as dataApi, useQuery } from '../data';
import { useBuilding } from '../hooks';
import { BuildingSwitcher } from './BuildingSwitcher';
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
  const { role, setRole, name, buildingId } = useSession();
  // in-app notification: announcements newer than the last time the dashboard was opened
  const anns = useQuery(() => dataApi.listAnnouncements(buildingId), [buildingId], []);
  const seen = localStorage.getItem(`ann-seen-${buildingId}`) ?? '';
  const unseen = anns.filter((a) => a.date > seen).length;
  return (
    <div className="shell">
      <aside className="sidebar no-print">
        <div className="brand">
          <strong>اتحاد الشاغلين</strong>
          <small>{building?.name ?? '...'}</small>
        </div>
        {api.mode === 'supabase' && <BuildingSwitcher />}
        <nav>
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end}>
              {l.label}
              {l.to === '/' && unseen > 0 && <span className="new-badge">{unseen} جديد</span>}
            </NavLink>
          ))}
        </nav>
        {api.mode === 'local' ? (
          <label className="role">
            الدور (وضع تجريبي محلي)
            <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {(['UnionAdmin', 'Resident'] as Role[]).map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="role">
            <span>{name}</span>
            <small>{ROLE_LABEL[role]}</small>
            <button className="link" onClick={() => supabase!.auth.signOut()}>
              تسجيل الخروج
            </button>
          </div>
        )}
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
