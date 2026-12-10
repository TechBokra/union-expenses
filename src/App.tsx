import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthSync, Onboarding, refreshMemberships, useAuth } from './components/AuthGate';
import { Layout } from './components/Layout';
import { BuildingPage } from './pages/BuildingPage';
import { Dashboard } from './pages/Dashboard';
import { Landing } from './pages/Landing';
import { AdminLogin, ResidentLogin } from './pages/Login';
import { MaintenancePage } from './pages/MaintenancePage';
import { MyHome } from './pages/MyHome';
import { Notifications } from './pages/Notifications';
import { Payments } from './pages/Payments';
import { Policy } from './pages/Policy';
import { Reports } from './pages/Reports';
import { Settings } from './pages/Settings';
import { SharedReport } from './pages/SharedReport';
import { Transactions } from './pages/Transactions';
import { UnitPublicPage } from './pages/UnitPublicPage';
import { useCanInspectAll, useSession } from './store/session';

function Home() {
  const role = useSession((s) => s.role);
  const isAuditor = useSession((s) => s.isAuditor);
  return role === 'UnionAdmin' || isAuditor ? <Dashboard /> : role === 'Contractor' ? <Transactions /> : <MyHome />;
}
/** Admin + read-only Financial Auditor screens. */
function InspectRoute({ children }: { children: ReactNode }) {
  const canInspect = useCanInspectAll();
  return canInspect ? <>{children}</> : <Navigate to="/" replace />;
}

/** The signed-in app. Signed-out visitors see the public home page at "/" and the login page elsewhere. */
function Protected() {
  const status = useAuth((s) => s.status);
  const { pathname } = useLocation();
  if (status === 'loading') return <p className="center">جارٍ التحميل...</p>;
  if (status === 'out') return pathname === '/' ? <Landing /> : <Navigate to="/login" replace />;
  if (status === 'none') return <Onboarding onDone={() => refreshMemberships()} />;
  return <Layout />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthSync />
      <Routes>
        <Route path="welcome" element={<Landing />} />
        <Route path="features" element={<Landing />} />
        <Route path="how-it-works" element={<Landing />} />
        <Route path="about" element={<Landing />} />
        <Route path="policy" element={<Policy />} />
        <Route path="r/:token" element={<SharedReport />} />
        <Route path="unit/:buildingId/:unitNumber/:code" element={<UnitPublicPage />} />
        <Route path="login" element={<ResidentLogin />} />
        <Route path="admin" element={<AdminLogin />} />
        <Route element={<Protected />}>
          <Route index element={<Home />} />
          <Route path="building" element={<InspectRoute><BuildingPage /></InspectRoute>} />
          <Route path="transactions" element={<Transactions />} />
          <Route path="payments" element={<InspectRoute><Payments /></InspectRoute>} />
          <Route path="maintenance" element={<MaintenancePage />} />
          <Route path="reports" element={<Reports />} />
          <Route path="settings" element={<InspectRoute><Settings /></InspectRoute>} />
          <Route path="notifications" element={<Notifications />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
