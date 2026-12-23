import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { api } from '../data';
import { supabase } from '../data/supabase';
import { useBuilding, useBuildingPhoto, useNotifications } from '../hooks';
import { useAppLang } from '../services/unionOps';
import { useSession } from '../store/session';
import type { Role } from '../types';
import { ROLE_LABEL } from '../types';
import { BuildingSwitcher } from './BuildingSwitcher';
import { FeedbackButton } from './FeedbackButton';

type IconKey = 'home' | 'building' | 'tx' | 'pay' | 'report' | 'bell' | 'users' | 'work' | 'wrench' | 'compound';

function NavIcon({ name }: { name: IconKey }) {
  const props = {
    className: 'nav-svg',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (name) {
    case 'home':
      return (
        <svg {...props}>
          <path d="M3 10.5 12 3l9 7.5" />
          <path d="M5 9.5V20h14V9.5" />
        </svg>
      );
    case 'building':
      return (
        <svg {...props}>
          <rect x="4" y="3" width="16" height="18" rx="1.5" />
          <path d="M9 8h2M13 8h2M9 12h2M13 12h2M10 21v-4h4v4" />
        </svg>
      );
    case 'tx':
      return (
        <svg {...props}>
          <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" />
          <path d="M9 8h6M9 12h6M9 16h4" />
        </svg>
      );
    case 'pay':
      return (
        <svg {...props}>
          <rect x="2.5" y="5.5" width="19" height="13" rx="2" />
          <path d="M2.5 10h19M7 14.5h3" />
        </svg>
      );
    case 'report':
      return (
        <svg {...props}>
          <path d="M4 20V10M10 20V4M16 20v-7M21 20H3" />
        </svg>
      );
    case 'bell':
      return (
        <svg {...props}>
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.7 21a2 2 0 0 1-3.4 0" />
        </svg>
      );
    case 'users':
      return (
        <svg {...props}>
          <circle cx="9" cy="8" r="3.5" />
          <path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" />
          <circle cx="17" cy="9" r="2.5" />
          <path d="M16.5 14.5c2.2.4 4.5 2 4.5 5.5" />
        </svg>
      );
    case 'compound':
      return (
        <svg {...props}>
          <path d="M3 21V10l5-3v14M8 21V4l8 3v14M16 11l5 2v8M2 21h20" />
          <path d="M11 10h2M11 14h2" />
        </svg>
      );
    case 'work':
    case 'wrench':
      return (
        <svg {...props}>
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z" />
        </svg>
      );
  }
}

interface NavItem {
  to: string;
  label: string;
  enLabel: string;
  icon: IconKey;
  end?: boolean;
}

/** Admins always see it (to register a compound); everyone else only when the building is in one. */
const COMPOUND_LINK: NavItem = { to: '/compound', label: 'الكمبوند', enLabel: 'Compound', icon: 'compound' };

const ADMIN_LINKS: NavItem[] = [
  { to: '/', label: 'لوحة الإدارة', enLabel: 'Dashboard', icon: 'home', end: true },
  { to: '/building', label: 'العمارة والوحدات', enLabel: 'Building & Units', icon: 'building' },
  { to: '/transactions', label: 'المعاملات', enLabel: 'Transactions', icon: 'tx' },
  { to: '/payments', label: 'المدفوعات والمتأخرات', enLabel: 'Payments & Dues', icon: 'pay' },
  { to: '/maintenance', label: 'الصيانة والخدمات', enLabel: 'Maintenance', icon: 'wrench' },
  { to: '/reports', label: 'التقارير والمراجعة', enLabel: 'Reports & Audit', icon: 'report' },
  { to: '/notifications', label: 'التواصل والقرارات', enLabel: 'Decisions & Alerts', icon: 'bell' },
  { to: '/settings', label: 'المجلس والإعدادات', enLabel: 'Board & Settings', icon: 'users' },
  COMPOUND_LINK,
];
const MEMBER_LINKS: NavItem[] = [
  { to: '/', label: 'وحدتي والعمارة', enLabel: 'My Unit', icon: 'home', end: true },
  { to: '/transactions', label: 'مصروفات العمارة', enLabel: 'Expenses', icon: 'tx' },
  { to: '/maintenance', label: 'الصيانة والخدمات', enLabel: 'Maintenance', icon: 'wrench' },
  { to: '/reports', label: 'التقارير', enLabel: 'Reports', icon: 'report' },
  { to: '/notifications', label: 'التواصل والقرارات', enLabel: 'Decisions & Alerts', icon: 'bell' },
  COMPOUND_LINK,
];
const CONTRACTOR_LINKS: NavItem[] = [
  { to: '/', label: 'أعمالي', enLabel: 'My Jobs', icon: 'work', end: true },
  { to: '/maintenance', label: 'بلاغات الصيانة', enLabel: 'Maintenance', icon: 'wrench' },
  { to: '/notifications', label: 'الإشعارات', enLabel: 'Alerts', icon: 'bell' },
];

export const linksFor = (role: Role, isAuditor = false): NavItem[] =>
  role === 'UnionAdmin' || isAuditor ? ADMIN_LINKS : role === 'Contractor' ? CONTRACTOR_LINKS : MEMBER_LINKS;

/** Shown while the phone has no internet: what's on screen stays readable, but changes can't be saved. */
function OfflineBanner() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  if (online) return null;
  return (
    <p className="error no-print" role="status" style={{ margin: '0 0 1rem' }}>
      أنت غير متصل بالإنترنت الآن. تقدر تتصفح، لكن أي تعديل مش هيتحفظ لحد ما النت يرجع.
    </p>
  );
}

export function Layout(): ReactNode {
  const building = useBuilding();
  const photo = useBuildingPhoto();
  const { role, isAuditor, setRole, name } = useSession();
  const { unread } = useNotifications();
  const [lang, setLang] = useAppLang();
  const navigate = useNavigate();

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
    return () => {
      document.documentElement.lang = 'ar';
      document.documentElement.dir = 'rtl';
    };
  }, [lang]);

  const showCompound = api.mode === 'supabase' && (role === 'UnionAdmin' || !!building?.compoundId);
  const links = linksFor(role, isAuditor).filter((l) => l !== COMPOUND_LINK || showCompound);

  const portalSubtitle =
    lang === 'en'
      ? role === 'UnionAdmin'
        ? 'Union Management'
        : isAuditor
          ? 'Financial Auditor (Read-only)'
          : role === 'Contractor'
            ? 'Contractor Portal'
            : 'Resident & Owner Portal'
      : role === 'UnionAdmin'
        ? 'إدارة الاتحاد'
        : isAuditor
          ? 'مراجع حسابات (للاطلاع)'
          : role === 'Contractor'
            ? 'بوابة المقاول'
            : 'بوابة الساكن والمالك';

  const localSwitcherValue = isAuditor ? 'Auditor' : role;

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
                <small>{portalSubtitle}</small>
              </div>
            </div>
          )}
          {photo && (
            <>
              <strong>{building?.name ?? 'اتحاد الشاغلين'}</strong>
              <small>{portalSubtitle}</small>
            </>
          )}
        </div>
        {api.mode === 'supabase' && <BuildingSwitcher />}
        <nav aria-label="القائمة الرئيسية">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end}>
              <NavIcon name={l.icon} />
              <span className="nav-label">{lang === 'en' ? l.enLabel : l.label}</span>
              {l.to === '/notifications' && unread > 0 && <span className="new-badge">{unread}</span>}
            </NavLink>
          ))}
        </nav>
        {api.mode === 'local' ? (
          <label className="role">
            الدور (وضع تجريبي محلي)
            <select
              value={localSwitcherValue}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'Auditor') setRole('Resident', true);
                else setRole(v as Role, false);
              }}
            >
              <option value="UnionAdmin">مدير الاتحاد</option>
              <option value="Auditor">مراجع حسابات (للاطلاع فقط)</option>
              <option value="Resident">ساكن / مالك</option>
              <option value="Contractor">مقاول</option>
            </select>
          </label>
        ) : (
          <div className="role">
            <span>{name}</span>
            <small>{ROLE_LABEL[role]}</small>
            <button className="link" onClick={() => supabase!.auth.signOut().then(() => navigate('/'))}>
              تسجيل الخروج
            </button>
            <FeedbackButton />
          </div>
        )}
        <footer>
          <small>مجاني من TechBokra</small>
          <button
            type="button"
            className="link lang-toggle"
            onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
          >
            {lang === 'ar' ? 'EN' : 'عربي'}
          </button>
        </footer>
      </aside>
      <main>
        <OfflineBanner />
        <Suspense fallback={<p className="center">جارٍ التحميل...</p>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
