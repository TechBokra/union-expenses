import type { ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { api } from '../data';
import { supabase } from '../data/supabase';
import { useBuilding, useBuildingPhoto, useNotifications } from '../hooks';
import { useSession } from '../store/session';
import type { Role } from '../types';
import { ROLE_LABEL } from '../types';
import { BuildingSwitcher } from './BuildingSwitcher';

type IconKey = 'home' | 'building' | 'tx' | 'pay' | 'report' | 'bell' | 'users' | 'work';

function NavIcon({ name }: { name: IconKey }) {
  const props = { className: 'nav-svg', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (name) {
    case 'home':
      return <svg {...props}><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V20h14V9.5" /></svg>;
    case 'building':
      return <svg {...props}><rect x="4" y="3" width="16" height="18" rx="1.5" /><path d="M9 8h2M13 8h2M9 12h2M13 12h2M10 21v-4h4v4" /></svg>;
    case 'tx':
      return <svg {...props}><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" /><path d="M9 8h6M9 12h6M9 16h4" /></svg>;
    case 'pay':
      return <svg {...props}><rect x="2.5" y="5.5" width="19" height="13" rx="2" /><path d="M2.5 10h19M7 14.5h3" /></svg>;
    case 'report':
      return <svg {...props}><path d="M4 20V10M10 20V4M16 20v-7M21 20H3" /></svg>;
    case 'bell':
      return <svg {...props}><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></svg>;
    case 'users':
      return <svg {...props}><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" /><circle cx="17" cy="9" r="2.5" /><path d="M16.5 14.5c2.2.4 4.5 2 4.5 5.5" /></svg>;
    case 'work':
      return <svg {...props}><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z" /></svg>;
  }
}

const ADMIN_LINKS: { to: string; label: string; icon: IconKey; end?: boolean }[] = [
  { to: '/', label: 'لوحة الإدارة', icon: 'home', end: true },
  { to: '/building', label: 'العمارة والشقق', icon: 'building' },
  { to: '/transactions', label: 'المعاملات', icon: 'tx' },
  { to: '/payments', label: 'المدفوعات والمتأخرات', icon: 'pay' },
  { to: '/reports', label: 'التقارير', icon: 'report' },
  { to: '/notifications', label: 'الإشعارات', icon: 'bell' },
  { to: '/settings', label: 'الأعضاء والكود', icon: 'users' },
];
const MEMBER_LINKS: { to: string; label: string; icon: IconKey; end?: boolean }[] = [
  { to: '/', label: 'شقتي والعمارة', icon: 'home', end: true },
  { to: '/transactions', label: 'مصروفات العمارة', icon: 'tx' },
  { to: '/reports', label: 'التقارير', icon: 'report' },
  { to: '/notifications', label: 'الإشعارات', icon: 'bell' },
];
const CONTRACTOR_LINKS: { to: string; label: string; icon: IconKey; end?: boolean }[] = [
  { to: '/', label: 'أعمالي', icon: 'work', end: true },
  { to: '/notifications', label: 'الإشعارات', icon: 'bell' },
];

export const linksFor = (role: Role): { to: string; label: string; icon: IconKey; end?: boolean }[] =>
  role === 'UnionAdmin' ? ADMIN_LINKS : role === 'Contractor' ? CONTRACTOR_LINKS : MEMBER_LINKS;

export function Layout(): ReactNode {
  const building = useBuilding();
  const photo = useBuildingPhoto();
  const { role, setRole, name } = useSession();
  const { unread } = useNotifications();
  const navigate = useNavigate();
  return (
    <div className="shell">
      <aside className="sidebar no-print">
        <div className="brand">
          {photo ? (
            <img className="brand-photo" src={photo} alt="" referrerPolicy="no-referrer" />
          ) : (
            <div className="brand-row">
              <img className="brand-logo" src="/logo.svg" alt="" />
              <div>
                <strong>{building?.name ?? 'اتحاد الشاغلين'}</strong>
                <br />
                <small>{role === 'UnionAdmin' ? 'إدارة الاتحاد' : role === 'Contractor' ? 'بوابة المقاول' : 'بوابة الساكن'}</small>
              </div>
            </div>
          )}
          {photo && (
            <>
              <strong>{building?.name ?? 'اتحاد الشاغلين'}</strong>
              <small>{role === 'UnionAdmin' ? 'إدارة الاتحاد' : role === 'Contractor' ? 'بوابة المقاول' : 'بوابة الساكن'}</small>
            </>
          )}
        </div>
        {api.mode === 'supabase' && <BuildingSwitcher />}
        <nav aria-label="القائمة الرئيسية">
          {linksFor(role).map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end}>
              <NavIcon name={l.icon} />
              <span className="nav-label">{l.label}</span>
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
