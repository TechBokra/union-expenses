import { HashRouter, Route, Routes } from 'react-router-dom';
import { AuthGate } from './components/AuthGate';
import { Layout } from './components/Layout';
import { BuildingPage } from './pages/BuildingPage';
import { Dashboard } from './pages/Dashboard';
import { Payments } from './pages/Payments';
import { Reports } from './pages/Reports';
import { Settings } from './pages/Settings';
import { Transactions } from './pages/Transactions';
import { MyHome } from './pages/MyHome';
import { Notifications } from './pages/Notifications';
import { useSession } from './store/session';
import type { ReactNode } from 'react';

function Home() {
  const role = useSession((s) => s.role);
  return role === 'UnionAdmin' ? <Dashboard /> : role === 'Contractor' ? <Transactions /> : <MyHome />;
}
/** Admin-only screens: other roles are sent home. */
function AdminRoute({ children }: { children: ReactNode }) {
  const role = useSession((s) => s.role);
  return role === 'UnionAdmin' ? <>{children}</> : <Home />;
}

export default function App() {
  return (
    <AuthGate>
    <HashRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="building" element={<AdminRoute><BuildingPage /></AdminRoute>} />
          <Route path="transactions" element={<Transactions />} />
          <Route path="payments" element={<AdminRoute><Payments /></AdminRoute>} />
          <Route path="reports" element={<Reports />} />
          <Route path="settings" element={<AdminRoute><Settings /></AdminRoute>} />
          <Route path="notifications" element={<Notifications />} />
        </Route>
      </Routes>
    </HashRouter>
    </AuthGate>
  );
}
