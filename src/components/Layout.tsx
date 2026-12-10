import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { api } from '../data';
import { supabase } from '../data/supabase';
import { useBuilding, useBuildingPhoto, useNotifications } from '../hooks';
import { useSession } from '../store/session';
import type { Role } from '../types';
import { ROLE_LABEL } from '../types';
import { BuildingSwitcher } from './BuildingSwitcher';

const ADMIN_LINKS = [
  { to: '/', label: 'لوحة الإدارة', end: true },
  { to: '/building', label: 'العمارة والشقق' },
  { to: '/transactions', label: 'المعاملات' },
  { to: '/payments', label: 'المدفوعات' },
  { to: '/reports', label: 'التقارير' },
  { to: '/notifications', label: 'الإشعارات' },
  { to: '/settings', label: 'الأعضاء والكود' },
];
const MEMBER_LINKS = [
  { to: '/', label: 'الرئيسية', end: true },
  { to: '/transactions', label: 'مصروفات العمارة' },
  { to: '/reports', label: 'التقارير' },
  { to: '/notifications', label: 'الإشعارات' },
];
const CONTRACTOR_LINKS = [
  { to: '/', label: 'أعمالي', end: true },
  { to: '/notifications', label: 'الإشعارات' },
];

export const linksFor = (role: Role) => (role === 'UnionAdmin' ? ADMIN_LINKS : role === 'Contractor' ? CONTRACTOR_LINKS : MEMBER_LINKS);

export function Layout() {
  const building = useBuilding();
  const photo = useBuildingPhoto();
  const { role, setRole, name } = useSession();
  const { unread } = useNotifications();
  const navigate = useNavigate();
  return (
    <div className="shell">
      <aside className="sidebar no-print">
        <div className="brand">
          {photo ? <img className="brand-photo" src={photo} alt="" /> : <img className="brand-logo" src="/logo.svg" alt="" />}
          <strong>{building?.name ?? 'اتحاد الشاغلين'}</strong>
          <small>{role === 'UnionAdmin' ? 'شاشة الإدارة' : 'شاشة الساكن'}</small>
        </div>
        {api.mode === 'supabase' && <BuildingSwitcher />}
        <nav>
          {linksFor(role).map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end}>
              {l.label}
              {l.to === '/notifications' && unread > 0 && <span className="new-badge">{unread}</span>}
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
            <button className="link" onClick={() => supabase!.auth.signOut().then(() => navigate('/'))}>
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
