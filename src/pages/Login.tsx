import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { setPending, useAuth } from '../components/AuthGate';
import { supabase } from '../data/supabase';
import { OCCUPANT_LABEL, ROLE_LABEL, type OccupantType, type Role } from '../types';

interface InviteInfo {
  building_name: string;
  name: string;
  unit_number: string | null;
  occupant_type: OccupantType | null;
  role: Role;
}

function Shell({ admin, children }: { admin?: boolean; children: React.ReactNode }) {
  return (
    <div className={`auth ${admin ? 'auth-admin' : ''}`}>
      <div className="panel">
        <Link to="/" className="auth-brand">
          <img src="/logo.svg" alt="" className="auth-logo" />
          <span>اتحاد الشاغلين</span>
        </Link>
        {children}
      </div>
    </div>
  );
}

async function signIn(email: string, password: string) {
  const { error } = await supabase!.auth.signInWithPassword({ email, password });
  return error?.message === 'Invalid login credentials' ? 'البريد أو كلمة المرور غير صحيحة' : error?.message;
}

/** Residents: sign in, or register the first time with a personal invite code. */
export function ResidentLogin() {
  const status = useAuth((s) => s.status);
  const [params] = useSearchParams();
  const [tab, setTab] = useState<'in' | 'invite'>(params.get('code') ? 'invite' : 'in');
  const [form, setForm] = useState({ email: '', password: '', name: '', code: params.get('code')?.toUpperCase() ?? '' });
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function checkCode(code = form.code) {
    setMsg('');
    const { data } = await supabase!.rpc('invite_info', { p_code: code });
    const row = (data as InviteInfo[] | null)?.[0] ?? null;
    setInfo(row);
    if (!row) setMsg('الكود غير صحيح أو اتستخدم قبل كده. اطلب كود جديد من إدارة العمارة.');
    else if (row.name && !form.name) setForm((f) => ({ ...f, name: row.name }));
  }
  useEffect(() => {
    if (form.code.length === 8) checkCode();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!supabase || status === 'ready') return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    if (tab === 'in') {
      const err = await signIn(form.email, form.password);
      if (err) setMsg(err);
    } else {
      setPending({ type: 'invite', code: form.code });
      const { data, error } = await supabase!.auth.signUp({
        email: form.email,
        password: form.password,
        options: { data: { name: form.name }, emailRedirectTo: `${location.origin}/login` },
      });
      if (error) {
        localStorage.removeItem('pending-onboarding');
        setMsg(error.message);
      } else if (!data.session) setMsg('تم إنشاء الحساب. افتح الرابط اللي وصلك على الإيميل وبعدين سجّل دخول.');
    }
    setBusy(false);
  }

  return (
    <Shell>
      <h2>دخول السكان</h2>
      <div className="tabs">
        <button className={tab === 'in' ? 'active' : ''} onClick={() => setTab('in')}>
          عندي حساب
        </button>
        <button className={tab === 'invite' ? 'active' : ''} onClick={() => setTab('invite')}>
          أول مرة؟ معايا كود
        </button>
      </div>
      <form className="stack" onSubmit={submit}>
        {tab === 'invite' && (
          <>
            <p className="muted">التسجيل بيتم عن طريق إدارة العمارة بس. الإدارة بتديك كود شخصي يُستخدم مرة واحدة.</p>
            <label>
              كود الدعوة
              <div className="row">
                <input
                  required
                  dir="ltr"
                  maxLength={8}
                  value={form.code}
                  onChange={(e) => {
                    setInfo(null);
                    setForm({ ...form, code: e.target.value.toUpperCase() });
                  }}
                />
                <button type="button" onClick={() => checkCode()} disabled={form.code.length < 8}>
                  تحقق
                </button>
              </div>
            </label>
            {info && (
              <div className="invite-info">
                عمارة <b>{info.building_name}</b>
                {info.unit_number && <> · شقة {info.unit_number}</>}
                {info.occupant_type && <> · {OCCUPANT_LABEL[info.occupant_type]}</>}
                {info.role !== 'Resident' && <> · {ROLE_LABEL[info.role]}</>}
              </div>
            )}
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
              كلمة المرور {tab === 'invite' && <small className="muted">(6 حروف أو أكتر)</small>}
              <input type="password" dir="ltr" minLength={6} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </label>
            <button className="primary" disabled={busy}>
              {tab === 'in' ? 'دخول' : 'إنشاء الحساب والانضمام'}
            </button>
          </>
        )}
        {msg && <p className="error">{msg}</p>}
      </form>
      <p className="muted small">
        باستخدامك التطبيق فأنت موافق على <Link to="/policy">سياسة الاستخدام</Link> · <Link to="/admin">دخول الإدارة</Link>
      </p>
    </Shell>
  );
}

/** Union admins: a separate entrance. A new admin account creates its building. */
export function AdminLogin() {
  const status = useAuth((s) => s.status);
  const [tab, setTab] = useState<'in' | 'new'>('in');
  const [form, setForm] = useState({ email: '', password: '', name: '', building: '', units: 12, contact: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!supabase || (status === 'ready' && !busy)) return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    if (tab === 'in') {
      const err = await signIn(form.email, form.password);
      if (err) setMsg(err);
      else {
        const { data } = await supabase!.from('memberships').select('role').eq('role', 'UnionAdmin').limit(1);
        if (!data?.length) {
          await supabase!.auth.signOut();
          setMsg('هذا الحساب ليس حساب إدارة. السكان يدخلون من صفحة دخول السكان.');
        }
      }
    } else {
      setPending({ type: 'building', name: form.building, units: form.units, contact: form.contact });
      const { data, error } = await supabase!.auth.signUp({
        email: form.email,
        password: form.password,
        options: { data: { name: form.name }, emailRedirectTo: `${location.origin}/admin` },
      });
      if (error) {
        localStorage.removeItem('pending-onboarding');
        setMsg(error.message);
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
          تسجيل عمارة جديدة
        </button>
      </div>
      <form className="stack" onSubmit={submit}>
        {tab === 'new' && (
          <>
            <label>
              اسمك
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label>
              اسم العمارة
              <input required value={form.building} onChange={(e) => setForm({ ...form, building: e.target.value })} />
            </label>
            <div className="grid2">
              <label>
                عدد الشقق
                <input type="number" min={1} value={form.units} onChange={(e) => setForm({ ...form, units: Number(e.target.value) })} />
              </label>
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
          كلمة المرور
          <input type="password" dir="ltr" minLength={6} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </label>
        {msg && <p className="error">{msg}</p>}
        <button className="primary" disabled={busy}>
          {tab === 'in' ? 'دخول الإدارة' : 'إنشاء الحساب والعمارة'}
        </button>
      </form>
      <p className="muted small">
        <Link to="/login">دخول السكان</Link> · <Link to="/">الصفحة الرئيسية</Link>
      </p>
    </Shell>
  );
}
