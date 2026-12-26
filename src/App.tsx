import { lazy, Suspense, useEffect, useRef, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AccountBlocked } from './components/AccountBlocked';
import { AuthSync, Onboarding, refreshMemberships, Unreachable, useAuth } from './components/AuthGate';
import { AskHost } from './components/AskHost';
import { DemoBar } from './components/DemoBar';
import { Layout } from './components/Layout';
import { APP_BASE, isDemo } from './demo/mode';
import { Landing } from './pages/Landing';
import { AdminLogin, ResidentLogin } from './pages/Login';
import { ContentSync } from './services/siteContent';
import { reloadIfOutdated, watchVersion } from './services/newVersion';
import { opsSaved } from './services/unionOps';
import { useCanInspectAll, useSession } from './store/session';

// Each screen loads only when it is opened, so the first page shows up faster on phones.
const Account = lazy(() => import('./pages/Account').then((m) => ({ default: m.Account })));
const DemoStart = lazy(() => import('./pages/DemoStart').then((m) => ({ default: m.DemoStart })));
const BuildingPage = lazy(() => import('./pages/BuildingPage').then((m) => ({ default: m.BuildingPage })));
const BuildingEntry = lazy(() => import('./pages/BuildingEntry').then((m) => ({ default: m.BuildingEntry })));
const BuildingSearch = lazy(() => import('./pages/BuildingSearch').then((m) => ({ default: m.BuildingSearch })));
const City = lazy(() => import('./pages/City').then((m) => ({ default: m.City })));
const Compound = lazy(() => import('./pages/Compound').then((m) => ({ default: m.Compound })));
const CompoundOnly = lazy(() => import('./pages/Compound').then((m) => ({ default: m.CompoundOnly })));
const Law = lazy(() => import('./pages/Law').then((m) => ({ default: m.Law })));
const LawShell = lazy(() => import('./pages/Law').then((m) => ({ default: m.LawShell })));
const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const Fund = lazy(() => import('./pages/Fund').then((m) => ({ default: m.Fund })));
const GeneralAssembly = lazy(() => import('./pages/GeneralAssembly').then((m) => ({ default: m.GeneralAssembly })));
const Portfolio = lazy(() => import('./pages/Portfolio').then((m) => ({ default: m.Portfolio })));
const MaintenancePage = lazy(() => import('./pages/MaintenancePage').then((m) => ({ default: m.MaintenancePage })));
const MyHome = lazy(() => import('./pages/MyHome').then((m) => ({ default: m.MyHome })));
const Notifications = lazy(() => import('./pages/Notifications').then((m) => ({ default: m.Notifications })));
const Payments = lazy(() => import('./pages/Payments').then((m) => ({ default: m.Payments })));
const PlatformAdmin = lazy(() => import('./pages/platform/PlatformAdmin').then((m) => ({ default: m.PlatformAdmin })));
const Policy = lazy(() => import('./pages/Policy').then((m) => ({ default: m.Policy })));
const ProviderDues = lazy(() => import('./pages/provider/ProviderDues').then((m) => ({ default: m.ProviderDues })));
const ProviderHome = lazy(() => import('./pages/provider/ProviderHome').then((m) => ({ default: m.ProviderHome })));
const DeleteAccount = lazy(() => import('./pages/DeleteAccount').then((m) => ({ default: m.DeleteAccount })));
const ResetPassword = lazy(() => import('./pages/ResetPassword').then((m) => ({ default: m.ResetPassword })));
const Reports = lazy(() => import('./pages/Reports').then((m) => ({ default: m.Reports })));
const Settings = lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })));
const SharedReport = lazy(() => import('./pages/SharedReport').then((m) => ({ default: m.SharedReport })));
const Transactions = lazy(() => import('./pages/Transactions').then((m) => ({ default: m.Transactions })));
const Votes = lazy(() => import('./pages/Votes').then((m) => ({ default: m.Votes })));
const UnitPublicPage = lazy(() => import('./pages/UnitPublicPage').then((m) => ({ default: m.UnitPublicPage })));

function Home() {
  const role = useSession((s) => s.role);
  const isAuditor = useSession((s) => s.isAuditor);
  return role === 'UnionAdmin' || isAuditor ? <Dashboard /> : role === 'Contractor' ? <ProviderHome /> : <MyHome />;
}
/** A provider has their own two screens: the building's are not theirs to see. */
function MemberRoute({ children }: { children: ReactNode }) {
  return useSession((s) => s.role) === 'Contractor' ? <Navigate to="/" replace /> : <>{children}</>;
}
function ProviderRoute({ children }: { children: ReactNode }) {
  return useSession((s) => s.role) === 'Contractor' ? <>{children}</> : <Navigate to="/" replace />;
}
/** Admin + read-only Financial Auditor screens. */
function InspectRoute({ children }: { children: ReactNode }) {
  const canInspect = useCanInspectAll();
  return canInspect ? <>{children}</> : <Navigate to="/" replace />;
}

/** The signed-in app. Signed-out visitors see the public home page at "/" and the login page elsewhere. */
function Protected() {
  const status = useAuth((s) => s.status);
  const managesCompound = useAuth((s) => s.managesCompound);
  const visitor = useSession((s) => s.userId);
  const { pathname } = useLocation();
  if (isDemo && !visitor) return <DemoStart />;
  if (status === 'offline' || (status === 'loading' && !navigator.onLine)) return <Unreachable />;
  if (status === 'loading') return <p className="center">جارٍ التحميل...</p>;
  if (status === 'out') return pathname === '/' ? <Landing /> : <Navigate to="/login" replace />;
  if (status === 'blocked') return <AccountBlocked />;
  if (status === 'none' && managesCompound) return pathname === '/compound' ? <CompoundOnly /> : <Navigate to="/compound" replace />;
  if (status === 'none') return <Onboarding onDone={() => refreshMemberships()} />;
  return <Layout />;
}

/** Brings a new version of the app when the person moves between screens. */
function VersionSync() {
  const { pathname } = useLocation();
  const last = useRef(pathname);
  useEffect(watchVersion, []);
  useEffect(() => {
    if (last.current === pathname) return;
    last.current = pathname;
    void opsSaved(useSession.getState().buildingId).then(reloadIfOutdated);
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <BrowserRouter basename={APP_BASE || undefined}>
      {isDemo && <DemoBar />}
      <AuthSync />
      <ContentSync />
      <VersionSync />
      <AskHost />
      <Suspense fallback={<p className="center">جارٍ التحميل...</p>}>
      <Routes>
        <Route path="welcome" element={<Landing />} />
        <Route path="features" element={<Landing />} />
        <Route path="how-it-works" element={<Landing />} />
        <Route path="about" element={<Landing />} />
        <Route path="policy" element={<Policy />} />
        <Route path="city" element={<City />} />
        <Route element={<LawShell />}>
          <Route path="law" element={<Law />} />
        </Route>
        <Route path="r/:token" element={<SharedReport />} />
        <Route path="unit/:buildingId/:unitNumber/:code" element={<UnitPublicPage />} />
        <Route path="search" element={<BuildingSearch />} />
        <Route path="b/:link" element={<BuildingEntry />} />
        <Route path="login" element={<ResidentLogin />} />
        <Route path="admin" element={<AdminLogin />} />
        <Route path="delete-account" element={<DeleteAccount />} />
        <Route path="reset-password" element={<ResetPassword />} />
        <Route path="account" element={<Account />} />
        <Route path="platform" element={<PlatformAdmin />} />
        <Route element={<Protected />}>
          <Route index element={<Home />} />
          <Route path="building" element={<InspectRoute><BuildingPage /></InspectRoute>} />
          <Route path="transactions" element={<MemberRoute><Transactions /></MemberRoute>} />
          <Route path="fund" element={<MemberRoute><Fund /></MemberRoute>} />
          <Route path="payments" element={<InspectRoute><Payments /></InspectRoute>} />
          <Route path="maintenance" element={<MemberRoute><MaintenancePage /></MemberRoute>} />
          <Route path="dues" element={<ProviderRoute><ProviderDues /></ProviderRoute>} />
          <Route path="reports" element={<MemberRoute><Reports /></MemberRoute>} />
          <Route path="general-assembly" element={<InspectRoute><GeneralAssembly /></InspectRoute>} />
          <Route path="portfolio" element={<MemberRoute><Portfolio /></MemberRoute>} />
          <Route path="compound" element={<MemberRoute><Compound /></MemberRoute>} />
          <Route path="settings" element={<InspectRoute><Settings /></InspectRoute>} />
          <Route path="votes" element={<MemberRoute><Votes /></MemberRoute>} />
          <Route path="notifications" element={<Notifications />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
