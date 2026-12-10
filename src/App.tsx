import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthSync, Onboarding, refreshMemberships, useAuth } from './components/AuthGate';
import { Layout } from './components/Layout';
import { BuildingPage } from './pages/BuildingPage';
import { Dashboard } from './pages/Dashboard';
import { Landing } from './pages/Landing';
import { AdminLogin, ResidentLogin } from './pages/Login';
import { MyHome } from './pages/MyHome';
import { Notifications } from './pages/Notifications';
import { Payments } from './pages/Payments';
import { Policy } from './pages/Policy';
import { Reports } from './pages/Reports';
import { Settings } from './pages/Settings';
import { SharedReport } from './pages/SharedReport';
import { Transactions } from './pages/Transactions';
import { useSession } from './store/session';

function Home() {
  const role = useSession((s) => s.role);
  return role === 'UnionAdmin' ? <Dashboard /> : role === 'Contractor' ? <Transactions /> : <MyHome />;
}
/** Admin-only screens: other roles are sent home. */
function AdminRoute({ children }: { children: ReactNode }) {
  const role = useSession((s) => s.role);
  return role === 'UnionAdmin' ? <>{children}</> : <Navigate to="/" replace />;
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
        <Route path="login" element={<ResidentLogin />} />
        <Route path="admin" element={<AdminLogin />} />
        <Route element={<Protected />}>
          <Route index element={<Home />} />
          <Route path="building" element={<AdminRoute><BuildingPage /></AdminRoute>} />
          <Route path="transactions" element={<Transactions />} />
          <Route path="payments" element={<AdminRoute><Payments /></AdminRoute>} />
          <Route path="reports" element={<Reports />} />
          <Route path="settings" element={<AdminRoute><Settings /></AdminRoute>} />
          <Route path="notifications" element={<Notifications />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
