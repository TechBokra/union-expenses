import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Unreachable, useAuth } from '../../components/AuthGate';
import { CityPhotosEditor } from '../../components/CityPhotosEditor';
import { supabase } from '../../data/supabase';
import { staffAccess, type StaffAccess } from '../../services/platform';
import { Shell, signIn } from '../Login';
import { BackupTab } from './Backup';
import { BuildingHelp } from './BuildingHelp';
import { ErrorsTab } from './Errors';
import { CityEditor, ContactEditor, FeesEditor, HomeEditor, PolicyEditor } from './ContentEditors';
import { BuildingCap, FeedbackInbox } from './Inbox';
import { PlacesTab } from './Places';
import { SecondStep } from './SecondStep';
import { UsageTab } from './Usage';
import { UsersTab } from './Users';
import { ThemeButton } from '../../components/Theme';
import { ask } from '../../services/ask';

const TABS = [
  ['overview', 'حجم الاستخدام'],
  ['users', 'المستخدمين والطلبات'],
  ['places', 'العمارات المسجلة'],
  ['home', 'الصفحة الرئيسية'],
  ['photos', 'الصور'],
  ['city', 'الأحياء والكمبوندات'],
  ['fees', 'الاشتراك الاسترشادي'],
  ['policy', 'سياسة الاستخدام'],
  ['contact', 'التواصل'],
  ['inbox', 'الملاحظات والحسابات'],
  ['backup', 'النسخ الاحتياطي'],
  ['errors', 'أعطال التطبيق'],
] as const;
const LEAVE = 'فيه تعديل لسه متحفظش. تسيبه وتكمل؟';

/** The site's own admin area, above buildings and compounds, so it needs no building to open. Site staff only. */
export function PlatformAdmin() {
  const status = useAuth((s) => s.status);
  const uid = useAuth((s) => s.session?.user.id);
  const [access, setAccess] = useState<{ uid: string; state: StaffAccess; failed?: boolean } | null>(null);
  const [checks, setChecks] = useState(0);
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    staffAccess().then(({ state, failed }) => alive && setAccess({ uid, state, failed }));
    return () => {
      alive = false;
    };
  }, [uid, checks]);

  if (!supabase) return <Navigate to="/" replace />;
  if (status === 'out') return <StaffLogin />;
  if (status === 'offline') return <Unreachable />;
  if (status === 'loading' || !access || access.uid !== uid) return <p className="center">جارٍ التحميل...</p>;
  if (access.failed) return <p className="center error">تعذّر الاتصال. اتأكد من الإنترنت وافتح الصفحة تاني.</p>;
  if (access.state === 'enroll' || access.state === 'verify') return <SecondStep first={access.state === 'enroll'} onDone={() => setChecks(checks + 1)} />;
  if (access.state !== 'ok')
    return (
      <Shell admin>
        <h2>إدارة الموقع</h2>
        <p>الصفحة دي لفريق الموقع بس، والحساب ده مش منهم.</p>
        <Link to="/" className="btn-primary">
          الرجوع لحسابي
        </Link>
        <button type="button" className="link" onClick={() => supabase!.auth.signOut()}>
          الدخول بحساب تاني
        </button>
      </Shell>
    );
  return <Panel />;
}

function Panel() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find(([k]) => k === params.get('tab'))?.[0] ?? 'overview';
  /** The building staff are helping with. */
  const helping = tab === 'places' ? params.get('b') : null;
  const navigate = useNavigate();
  const [dirty, setDirty] = useState(false);
  const onDirty = useCallback((d: boolean) => setDirty(d), []);
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);
  /** Goes on at once when nothing is unsaved, and asks first otherwise. */
  const leave = (go: () => void) => (dirty ? void ask(LEAVE, go) : go());

  return (
    <div className="site-admin">
      <header className="site-admin-head no-print">
        <img src="/logo.svg" alt="" />
        <div>
          <h1>إدارة الموقع</h1>
          <p>المستخدمين والعمارات وكلام الموقع وصوره. بتظهر لفريق الموقع بس.</p>
        </div>
        <ThemeButton />
        <Link to="/" onClick={(e) => {
            if (!dirty) return;
            e.preventDefault();
            leave(() => navigate('/'));
          }}>
          الرجوع لحسابي
        </Link>
      </header>
      <nav className="site-tabs no-print" aria-label="أقسام إدارة الموقع">
        {TABS.map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-current={tab === k ? 'page' : undefined}
            onClick={() => {
              if (k === tab && !helping) return;
              leave(() => {
                setParams({ tab: k });
                window.scrollTo({ top: 0 });
              });
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      <main>
        {tab === 'overview' && <UsageTab />}
        {tab === 'users' && <UsersTab />}
        {tab === 'home' && <HomeEditor onDirty={onDirty} />}
        {tab === 'photos' && <CityPhotosEditor />}
        {tab === 'city' && <CityEditor onDirty={onDirty} />}
        {tab === 'fees' && <FeesEditor onDirty={onDirty} />}
        {tab === 'policy' && <PolicyEditor onDirty={onDirty} />}
        {tab === 'contact' && <ContactEditor onDirty={onDirty} />}
        {tab === 'places' && !helping && <PlacesTab />}
        {helping && (
          <>
            <p>
              <Link
                to="/platform?tab=places"
                onClick={(e) => {
                  if (!dirty) return;
                  e.preventDefault();
                  leave(() => setParams({ tab: 'places' }));
                }}
              >
                الرجوع لكل العمارات
              </Link>
            </p>
            <BuildingHelp key={helping} id={helping} onDirty={onDirty} />
          </>
        )}
        {tab === 'backup' && <BackupTab />}
        {tab === 'errors' && <ErrorsTab />}
        {tab === 'inbox' && (
          <>
            <FeedbackInbox />
            <BuildingCap />
          </>
        )}
      </main>
    </div>
  );
}

function StaffLogin() {
  const [form, setForm] = useState({ email: '', password: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg((await signIn(form.email, form.password)) ?? '');
    setBusy(false);
  }
  return (
    <Shell admin>
      <h2>دخول إدارة الموقع</h2>
      <p className="muted">لفريق الموقع بس. لو بتدير عمارة أو كمبوند ادخل من <Link to="/admin">دخول الإدارة</Link>.</p>
      <form className="stack" onSubmit={submit}>
        <label>
          البريد الإلكتروني
          <input type="email" dir="ltr" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </label>
        <label>
          كلمة المرور
          <input type="password" dir="ltr" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </label>
        {msg && <p className="error">{msg}</p>}
        <button className="primary" disabled={busy}>
          دخول
        </button>
      </form>
    </Shell>
  );
}
