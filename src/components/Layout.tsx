import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { invalidate } from '../data';
import { supabase } from '../data/supabase';
import { isDemo } from '../demo/mode';
import { useBuilding, useBuildingPhoto, useNotifications } from '../hooks';
import { useAppLang, useOpsFailed } from '../services/unionOps';
import { useSession } from '../store/session';
import type { Role } from '../types';
import { ROLE_LABEL } from '../types';
import { AccountRequests } from './AccountRequests';
import { BuildingSwitcher } from './BuildingSwitcher';
import { FeedbackButton } from './FeedbackButton';
import { InstallButton } from './InstallButton';
import { PushInvite } from './PushSwitch';
import { loadPush, showUnread } from '../services/push';
import { Sheet } from './Sheet';

type IconKey = 'home' | 'building' | 'tx' | 'pay' | 'report' | 'bell' | 'users' | 'work' | 'wrench' | 'more' | 'compound' | 'law' | 'fund' | 'vote';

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
    case 'more':
      return (
        <svg {...props}>
          <path d="M4 7h16M4 12h16M4 17h16" />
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
    case 'law':
      return (
        <svg {...props}>
          <path d="M12 4v16M8 20h8M5 7l7-2 7 2" />
          <path d="M5 7l-3 7a3 3 0 0 0 6 0L5 7ZM19 7l-3 7a3 3 0 0 0 6 0l-3-7Z" />
        </svg>
      );
    case 'vote':
      return (
        <svg {...props}>
          <path d="M4 13h16v7H4zM8 13V4h8v9M8 16.5h8" />
          <path d="m10 8 1.5 1.5L14.5 6.5" />
        </svg>
      );
    case 'fund':
      return (
        <svg {...props}>
          <rect x="3" y="6" width="18" height="14" rx="2" />
          <path d="M3 10h18M7 6V4h10v2" />
          <circle cx="16.5" cy="15" r="1.4" />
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

// On phones the first four links sit in the bottom bar and the rest open from "المزيد", so keep the most used first.
const TAB_COUNT = 4;
const ADMIN_LINKS: NavItem[] = [
  { to: '/', label: 'الرئيسية', enLabel: 'Home', icon: 'home', end: true },
  { to: '/payments', label: 'التحصيل', enLabel: 'Collection', icon: 'pay' },
  { to: '/transactions', label: 'المعاملات', enLabel: 'Transactions', icon: 'tx' },
  { to: '/maintenance', label: 'الصيانة', enLabel: 'Maintenance', icon: 'wrench' },
  { to: '/votes', label: 'التصويت', enLabel: 'Votes', icon: 'vote' },
  { to: '/fund', label: 'الصندوق والميزانية', enLabel: 'Fund & Budget', icon: 'fund' },
  { to: '/building', label: 'العمارة والوحدات', enLabel: 'Building & Units', icon: 'building' },
  { to: '/reports', label: 'التقارير', enLabel: 'Reports', icon: 'report' },
  { to: '/notifications', label: 'الإعلانات والقرارات', enLabel: 'News & Decisions', icon: 'bell' },
  { to: '/settings', label: 'المجلس والإعدادات', enLabel: 'Board & Settings', icon: 'users' },
  { to: '/law', label: 'قانون الاتحاد', enLabel: 'Union Law', icon: 'law' },
  COMPOUND_LINK,
];
const MEMBER_LINKS: NavItem[] = [
  { to: '/', label: 'وحدتي', enLabel: 'My Unit', icon: 'home', end: true },
  { to: '/transactions', label: 'المصروفات', enLabel: 'Expenses', icon: 'tx' },
  { to: '/maintenance', label: 'الصيانة', enLabel: 'Maintenance', icon: 'wrench' },
  { to: '/notifications', label: 'الإعلانات', enLabel: 'News', icon: 'bell' },
  { to: '/votes', label: 'التصويت', enLabel: 'Votes', icon: 'vote' },
  { to: '/fund', label: 'الصندوق والميزانية', enLabel: 'Fund & Budget', icon: 'fund' },
  { to: '/reports', label: 'التقارير', enLabel: 'Reports', icon: 'report' },
  { to: '/law', label: 'قانون الاتحاد', enLabel: 'Union Law', icon: 'law' },
  COMPOUND_LINK,
];
const CONTRACTOR_LINKS: NavItem[] = [
  { to: '/', label: 'أعمالي', enLabel: 'My Jobs', icon: 'work', end: true },
  { to: '/maintenance', label: 'بلاغات الصيانة', enLabel: 'Maintenance', icon: 'wrench' },
  { to: '/notifications', label: 'الإشعارات', enLabel: 'Alerts', icon: 'bell' },
];

const linksFor = (role: Role, isAuditor = false): NavItem[] =>
  role === 'UnionAdmin' || isAuditor ? ADMIN_LINKS : role === 'Contractor' ? CONTRACTOR_LINKS : MEMBER_LINKS;

/** Shown while the phone has no internet: what's on screen stays readable, but changes can't be saved. */
function OfflineBanner() {
  const failed = useOpsFailed(useSession((s) => s.buildingId));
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
  if (online && failed)
    return (
      <p className="error no-print" role="alert" style={{ margin: '0 0 1rem' }}>
        بيانات العمارة ما اتحملتش كلها، فالأرقام اللي قدامك ممكن تكون ناقصة. هنحاول تاني لوحدنا، أو اقفل الصفحة وافتحها.
      </p>
    );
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
  const { role, isAuditor, name } = useSession();
  const { unread } = useNotifications();
  const [lang, setLang] = useAppLang();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menuAt, setMenuAt] = useState(''); // the page the phone menu was opened on; moving to another page hides it
  const menuOpen = menuAt === pathname;

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
    return () => {
      document.documentElement.lang = 'ar';
      document.documentElement.dir = 'rtl';
    };
  }, [lang]);

  useEffect(() => {
    if (isDemo) return;
    void loadPush();
    // A notification that arrives while the app is open updates the list too.
    const onPush = (e: MessageEvent) => e.data === 'push' && invalidate();
    navigator.serviceWorker?.addEventListener('message', onPush);
    return () => navigator.serviceWorker?.removeEventListener('message', onPush);
  }, []);
  useEffect(() => {
    if (!isDemo) showUnread(unread);
  }, [unread]);

  const showCompound = role === 'UnionAdmin' || !!building?.compoundId;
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

  const text = (l: NavItem) => (lang === 'en' ? l.enLabel : l.label);
  const badge = (l: NavItem) => l.to === '/notifications' && unread > 0 && <span className="new-badge">{unread}</span>;
  const restHasUnread = unread > 0 && links.slice(TAB_COUNT).some((l) => l.to === '/notifications');

  const account =
    isDemo ? (
      <div className="role">
        <span>{name}</span>
        <small>شخصية متألفة للتجربة</small>
        <button
          type="button"
          className="link"
          onClick={() => {
            import('../demo/store').then((d) => {
              d.resetDemo();
              invalidate();
              navigate('/');
            });
          }}
        >
          ابدأ التجربة من الأول
        </button>
        <a href="/admin" className="link">
          سجّل عمارتك الحقيقية
        </a>
      </div>
    ) : (
      <div className="role">
        <span>{name}</span>
        <small>{ROLE_LABEL[role]}</small>
        <NavLink to="/account" className="link">
          حسابي وكلمة المرور
        </NavLink>
        <InstallButton />
        <button className="link" onClick={() => supabase!.auth.signOut().then(() => navigate('/'))}>
          تسجيل الخروج
        </button>
        <AccountRequests />
        <FeedbackButton />
      </div>
    );
  const langToggle = (
    <button type="button" className="link lang-toggle" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>
      {lang === 'ar' ? 'English' : 'عربي'}
    </button>
  );

  return (
    <div className="shell">
      <aside className="sidebar no-print">
        <div className="brand">
          {photo && <img className="brand-photo" src={photo} alt="" referrerPolicy="no-referrer" />}
          <div className="brand-row">
            {!photo && <img className="brand-logo" src="/logo.svg" alt="" />}
            <div>
              <strong>{building?.name ?? 'اتحاد الشاغلين'}</strong>
              <small>{portalSubtitle}</small>
            </div>
          </div>
        </div>
        <BuildingSwitcher />
        <nav aria-label="القائمة الرئيسية">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end}>
              <NavIcon name={l.icon} />
              <span className="nav-label">{text(l)}</span>
              {badge(l)}
            </NavLink>
          ))}
        </nav>
        {account}
        <footer>
          <small>من TechBokra</small>
          {langToggle}
        </footer>
      </aside>

      <header className="topbar no-print">
        <img className="brand-logo" src={photo || '/logo.svg'} alt="" referrerPolicy="no-referrer" />
        <div>
          <strong>{building?.name ?? 'اتحاد الشاغلين'}</strong>
          <small>{portalSubtitle}</small>
        </div>
      </header>

      <main>
        <OfflineBanner />
        {!isDemo && pathname === '/' && <PushInvite />}
        <Suspense fallback={<p className="center">جارٍ التحميل...</p>}>
          <Outlet />
        </Suspense>
      </main>

      <nav className="tabbar no-print" aria-label="التنقل السريع">
        {links.slice(0, TAB_COUNT).map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end}>
            <NavIcon name={l.icon} />
            <span>{text(l)}</span>
            {badge(l)}
          </NavLink>
        ))}
        <button
          type="button"
          className={links.slice(TAB_COUNT).some((l) => pathname.startsWith(l.to)) ? 'active' : ''}
          aria-expanded={menuOpen}
          onClick={() => setMenuAt(pathname)}
        >
          <NavIcon name="more" />
          <span>{lang === 'en' ? 'More' : 'المزيد'}</span>
          {restHasUnread && <span className="new-badge">{unread}</span>}
        </button>
      </nav>

      {menuOpen && (
        <Sheet title={lang === 'en' ? 'Menu' : 'القائمة'} onClose={() => setMenuAt('')}>
          <div className="menu-sheet">
            <nav aria-label="باقي الصفحات">
              {links.slice(TAB_COUNT).map((l) => (
                <NavLink key={l.to} to={l.to} onClick={() => setMenuAt('')}>
                  <NavIcon name={l.icon} />
                  <span>{text(l)}</span>
                  {badge(l)}
                </NavLink>
              ))}
            </nav>
            <BuildingSwitcher />
            {account}
            {langToggle}
          </div>
        </Sheet>
      )}
    </div>
  );
}
