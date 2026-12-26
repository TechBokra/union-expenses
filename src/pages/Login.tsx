import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { redeemInvite, refreshMemberships, setPending, Unreachable, useAuth } from '../components/AuthGate';
import { AreaPicker } from '../components/AreaPicker';
import { supabase } from '../data/supabase';
import { useSession } from '../store/session';
import { OCCUPANT_LABEL, ROLE_LABEL, type OccupantType, type Role } from '../types';
import { errorText } from '../lib/errors';
import { BAD_CODE, isCompoundCode, MAX_CODE, MIN_CODE, MIN_PASSWORD } from '../lib/invites';
import { ThemeButton } from '../components/Theme';

interface InviteInfo {
  building_name: string;
  name: string;
  unit_number: string | null;
  occupant_type: OccupantType | null;
  role: Role;
}

export function Shell({ admin, children }: { admin?: boolean; children: React.ReactNode }) {
  return (
    <div className={`auth ${admin ? 'auth-admin' : ''}`}>
      <div className="panel">
        <div className="auth-brand-row">
          <Link to="/" className="auth-brand">
            <img src="/logo.svg" alt="" className="auth-logo" />
            <span>اتحاد الشاغلين</span>
          </Link>
          <ThemeButton />
        </div>
        {children}
      </div>
    </div>
  );
}

/** Wrong-password text, also used to tell that apart from other failures. */
export const WRONG_LOGIN = 'البريد أو كلمة المرور غير صحيحة';

export async function signIn(email: string, password: string) {
  const { error } = await supabase!.auth.signInWithPassword({ email, password });
  if (error?.code === 'user_banned') return 'الحساب ده موقوف. لو عايز تشغله تاني كلّم إدارة الموقع.';
  if (error?.message === 'Invalid login credentials') return WRONG_LOGIN;
  return error ? errorText(error) : undefined;
}

/**
 * Sign in, or register the first time with a personal invite code. With `link`, only codes of that building are accepted.
 * `onRegister` runs before sign-up; `onRegisterFailed` hands back the unused code so it can be added after signing in.
 */
export function ResidentAuthForm({
  initialCode = '',
  link,
  onRegister,
  onRegisterFailed,
}: {
  initialCode?: string;
  link?: string;
  onRegister: () => void;
  onRegisterFailed: (code: string) => void;
}) {
  const [tab, setTab] = useState<'in' | 'invite'>(initialCode ? 'invite' : 'in');
  const [form, setForm] = useState({ email: '', password: '', name: '', code: initialCode.toUpperCase() });
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function checkCode(code = form.code) {
    setMsg('');
    const { row, error } = await lookupInvite(code, link);
    setInfo(row);
    if (error) setMsg(error);
    else if (row?.name && !form.name) setForm((f) => ({ ...f, name: row.name }));
  }
  useEffect(() => {
    if (form.code.length >= MIN_CODE) checkCode();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    if (tab === 'in') {
      const err = await signIn(form.email, form.password);
      if (err) setMsg(err);
    } else {
      setPending({ type: 'invite', code: form.code });
      onRegister();
      const { data, error } = await supabase!.auth.signUp({
        email: form.email,
        password: form.password,
        options: { data: { name: form.name }, emailRedirectTo: `${location.origin}/login` },
      });
      if (error) {
        localStorage.removeItem('pending-onboarding');
        onRegisterFailed(form.code);
        setMsg(
          /already registered/i.test(error.message)
            ? 'الإيميل ده ليه حساب قبل كده. ادخل من «عندي حساب» والكود هيتضاف لحسابك.'
            : errorText(error),
        );
      } else if (!data.session) setMsg('تم إنشاء الحساب. افتح الرابط اللي وصلك على الإيميل وبعدين سجّل دخول.');
    }
    setBusy(false);
  }

  return (
    <>
      <div className="tabs">
        <button type="button" className={tab === 'in' ? 'active' : ''} onClick={() => setTab('in')}>
          عندي حساب
        </button>
        <button type="button" className={tab === 'invite' ? 'active' : ''} onClick={() => setTab('invite')}>
          أول مرة؟ معايا كود
        </button>
      </div>
      <form className="stack" onSubmit={submit}>
        {tab === 'in' && initialCode && <p className="muted">ادخل بحسابك، وبعدها هنضيف الوحدة الجديدة ليه.</p>}
        {tab === 'invite' && (
          <>
            <p className="muted">التسجيل بيتم عن طريق إدارة العمارة بس. الإدارة بتديك كود شخصي يُستخدم مرة واحدة.</p>
            <label>
              كود الدعوة
              <div className="row">
                <input
                  required
                  dir="ltr"
                  maxLength={MAX_CODE}
                  value={form.code}
                  onChange={(e) => {
                    setInfo(null);
                    setForm({ ...form, code: e.target.value.toUpperCase() });
                  }}
                />
                <button type="button" onClick={() => checkCode()} disabled={form.code.length < MIN_CODE}>
                  تحقق
                </button>
              </div>
            </label>
            {info && <InviteSummary info={info} />}
          </>
        )}
        {(tab === 'in' || info) && (
          <>
            {tab === 'invite' && (
              <label>
                الاسم
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
            )}
            <label>
              البريد الإلكتروني
              <input type="email" dir="ltr" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </label>
            <label>
              كلمة المرور {tab === 'invite' && <small className="muted">({MIN_PASSWORD} حروف أو أكتر)</small>}
              <input type="password" dir="ltr" minLength={tab === 'invite' ? MIN_PASSWORD : undefined} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </label>
            <button className="primary" disabled={busy}>
              {tab === 'in' ? 'دخول' : 'إنشاء الحساب والانضمام'}
            </button>
            {tab === 'in' && <Link to="/reset-password">نسيت كلمة المرور؟</Link>}
          </>
        )}
        {msg && <p className="error">{msg}</p>}
      </form>
    </>
  );
}

function InviteSummary({ info }: { info: InviteInfo }) {
  return (
    <div className="invite-info">
      <b>{info.building_name}</b>
      {info.unit_number && <> · شقة {info.unit_number}</>}
      {info.occupant_type && <> · {OCCUPANT_LABEL[info.occupant_type]}</>}
      {info.role !== 'Resident' && <> · {ROLE_LABEL[info.role]}</>}
    </div>
  );
}

/** What an unused code is for, or why it can't be used here. */
async function lookupInvite(code: string, link?: string): Promise<{ row: InviteInfo | null; error: string }> {
  if (isCompoundCode(code)) {
    const { data: name, error } = await supabase!.rpc('compound_invite_info', { p_code: code });
    if (!name) return { row: null, error: error ? errorText(error) : BAD_CODE };
    return { row: { building_name: `إدارة «${name}»`, name: '', unit_number: null, occupant_type: null, role: 'Resident' }, error: '' };
  }
  const [{ data, error }, { data: codeLink }] = await Promise.all([
    supabase!.rpc('invite_info', { p_code: code }),
    supabase!.rpc('invite_link', { p_code: code }),
  ]);
  const row = (data as InviteInfo[] | null)?.[0] ?? null;
  if (!row) return { row: null, error: error ? errorText(error) : BAD_CODE };
  if (link && codeLink !== link) return { row: null, error: 'الكود ده لعمارة تانية. افتح الرابط اللي وصلك مع الكود.' };
  return { row, error: '' };
}

/** Already signed in: a code adds another unit (or building) to the same account. */
export function RedeemForAccount({ initialCode = '', link, onDone }: { initialCode?: string; link?: string; onDone: () => void }) {
  const session = useAuth((s) => s.session);
  const [code, setCode] = useState(initialCode.toUpperCase());
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function check() {
    setMsg('');
    const { row, error } = await lookupInvite(code, link);
    setInfo(row);
    setMsg(error);
  }
  useEffect(() => {
    if (code.length >= MIN_CODE) check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function confirmCode() {
    setBusy(true);
    try {
      await redeemInvite(code);
      if (info?.unit_number) useSession.getState().setUnit(useSession.getState().buildingId, info.unit_number.trim());
      await refreshMemberships();
      onDone();
    } catch (e) {
      setMsg(errorText(e));
      setBusy(false);
    }
  }

  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (info) confirmCode();
        else check();
      }}
    >
      <p className="muted">
        إنت داخل بحساب <b dir="ltr">{session?.user.email}</b>. الكود هيضيف الوحدة لنفس الحساب.
      </p>
      <label>
        كود الدعوة
        <input
          required
          dir="ltr"
          maxLength={MAX_CODE}
          value={code}
          onChange={(e) => {
            setInfo(null);
            setCode(e.target.value.toUpperCase());
          }}
        />
      </label>
      {info && <InviteSummary info={info} />}
      {msg && <p className="error">{msg}</p>}
      <button className="primary" disabled={busy || code.length < MIN_CODE}>
        {info ? 'إضافة لحسابي' : 'تحقق من الكود'}
      </button>
      <button type="button" className="link" onClick={() => supabase!.auth.signOut()}>
        مش حسابك؟ سجّل خروج
      </button>
    </form>
  );
}

export function ResidentLogin() {
  const status = useAuth((s) => s.status);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [unusedCode, setUnusedCode] = useState('');
  const code = unusedCode || (params.get('code') ?? '');
  // A new account uses its code right after sign-up, so there is nothing left to confirm.
  const [submitted, setSubmitted] = useState(false);

  if (!supabase) return <Navigate to="/" replace />;
  if (status === 'offline') return <Unreachable />;
  const signedIn = status === 'ready' || status === 'none';
  if (signedIn && (!code || submitted)) return <Navigate to="/" replace />;

  return (
    <Shell>
      <h2>{signedIn ? 'إضافة وحدة لحسابك' : 'دخول السكان'}</h2>
      {signedIn ? (
        <RedeemForAccount initialCode={code} onDone={() => navigate('/', { replace: true })} />
      ) : (
        <>
          <ResidentAuthForm
            initialCode={code}
            onRegister={() => setSubmitted(true)}
            onRegisterFailed={(c) => {
              setSubmitted(false);
              setUnusedCode(c);
            }}
          />
          <p className="muted small">
            مش معاك رابط عمارتك؟ <Link to="/search">ابحث عنها بالاسم</Link>
          </p>
        </>
      )}
      <p className="muted small">
        باستخدامك التطبيق فأنت موافق على <Link to="/policy">سياسة الاستخدام</Link> · <Link to="/admin">دخول الإدارة</Link>
      </p>
    </Shell>
  );
}

/** Union admins: a separate entrance. A new admin account creates its building. */
export function AdminLogin() {
  const status = useAuth((s) => s.status);
  const managesCompound = useAuth((s) => s.managesCompound);
  const [tab, setTab] = useState<'in' | 'new' | 'compound'>('in');
  const [form, setForm] = useState({ email: '', password: '', name: '', building: '', area: '', units: 12, contact: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!supabase || ((status === 'ready' || (status === 'none' && managesCompound)) && !busy)) return <Navigate to="/" replace />;
  if (status === 'offline') return <Unreachable />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    if (tab === 'in') {
      const err = await signIn(form.email, form.password);
      if (err) setMsg(err);
      else {
        const uid = (await supabase!.auth.getUser()).data.user?.id ?? '';
        const [{ data, error }, { data: compounds, error: compoundsError }] = await Promise.all([
          supabase!.from('memberships').select('role').eq('user_id', uid).eq('role', 'UnionAdmin').limit(1),
          supabase!.from('compound_admins').select('compound_id').eq('user_id', uid).limit(1),
        ]);
        // A failed read doesn't mean this isn't an admin; the no-internet screen takes over.
        if (!error && !compoundsError && !data?.length && !compounds?.length) {
          await supabase!.auth.signOut();
          setMsg('هذا الحساب ليس حساب إدارة. السكان يدخلون من صفحة دخول السكان.');
        }
      }
    } else {
      setPending(
        tab === 'compound'
          ? { type: 'compound', name: form.building, area: form.area, contact: form.contact }
          : { type: 'building', name: form.building, area: form.area, units: form.units, contact: form.contact },
      );
      const { data, error } = await supabase!.auth.signUp({
        email: form.email,
        password: form.password,
        options: { data: { name: form.name }, emailRedirectTo: `${location.origin}/admin` },
      });
      if (error) {
        localStorage.removeItem('pending-onboarding');
        setMsg(errorText(error));
      } else if (!data.session) setMsg('تم إنشاء الحساب. افتح الرابط المرسل إلى بريدك الإلكتروني ثم سجّل الدخول.');
    }
    setBusy(false);
  }

  return (
    <Shell admin>
      <h2>دخول الإدارة</h2>
      <p className="muted">هذه الصفحة مخصصة لمديري اتحاد الشاغلين فقط.</p>
      <div className="tabs">
        <button className={tab === 'in' ? 'active' : ''} onClick={() => setTab('in')}>
          دخول
        </button>
        <button className={tab === 'new' ? 'active' : ''} onClick={() => setTab('new')}>
          عمارة جديدة
        </button>
        <button className={tab === 'compound' ? 'active' : ''} onClick={() => setTab('compound')}>
          كمبوند جديد
        </button>
      </div>
      <form className="stack" onSubmit={submit}>
        {tab !== 'in' && (
          <>
            <label>
              اسمك
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label>
              {tab === 'compound' ? 'اسم الكمبوند' : 'اسم العمارة'}
              <input required value={form.building} onChange={(e) => setForm({ ...form, building: e.target.value })} />
            </label>
            <AreaPicker value={form.area} onChange={(area) => setForm({ ...form, area })} />
            <div className="grid2">
              {tab === 'new' && (
                <label>
                  عدد الشقق
                  <input type="number" min={1} value={form.units} onChange={(e) => setForm({ ...form, units: Number(e.target.value) })} />
                </label>
              )}
              <label>
                رقم التواصل
                <input value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
              </label>
            </div>
          </>
        )}
        <label>
          البريد الإلكتروني
          <input type="email" dir="ltr" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </label>
        <label>
          كلمة المرور {tab !== 'in' && <small className="muted">({MIN_PASSWORD} حروف أو أكتر)</small>}
          <input type="password" dir="ltr" minLength={tab === 'in' ? undefined : MIN_PASSWORD} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </label>
        {msg && <p className="error">{msg}</p>}
        <button className="primary" disabled={busy}>
          {tab === 'in' ? 'دخول الإدارة' : tab === 'compound' ? 'إنشاء الحساب والكمبوند' : 'إنشاء الحساب والعمارة'}
        </button>
      </form>
      <p className="muted small">
        <Link to="/reset-password">نسيت كلمة المرور؟</Link> · <Link to="/login">دخول السكان</Link> · <Link to="/">الصفحة الرئيسية</Link>
      </p>
    </Shell>
  );
}
