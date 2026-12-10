import type { Session } from '@supabase/supabase-js';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { invalidate } from '../data';
import { supabase } from '../data/supabase';
import { useSession } from '../store/session';
import type { Role } from '../types';

/**
 * Supabase mode only: requires sign-in, loads the user's profile (role + building),
 * and sends a user with no building to onboarding. Local mode renders children directly.
 */
let reloadProfile: () => void = () => {};
/** Re-reads the signed-in user's buildings (after creating one). */
export const refreshMemberships = () => reloadProfile();

export function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null);
  const [profile, setProfileState] = useState<'loading' | 'none' | 'ready'>('loading');
  const setProfile = useSession((s) => s.setProfile);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  async function loadProfile(s: Session) {
    const [{ data: prof }, { data: mems, error }] = await Promise.all([
      supabase!.from('profiles').select('name').eq('id', s.user.id).maybeSingle(),
      supabase!.from('memberships').select('building_id, role, buildings(name)').eq('user_id', s.user.id),
    ]);
    if (error || !mems?.length) return setProfileState('none');
    setProfile({
      userId: s.user.id,
      name: prof?.name || s.user.email || '',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      buildings: mems.map((m: any) => ({ id: m.building_id, role: m.role as Role, name: m.buildings?.name ?? '' })),
    });
    setProfileState('ready');
    invalidate();
  }

  reloadProfile = () => session && loadProfile(session);
  useEffect(() => {
    if (session) loadProfile(session);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user.id]);

  if (!supabase) return <>{children}</>;
  if (session === undefined) return <p className="center">جارٍ التحميل...</p>;
  if (!session) return <Login />;
  if (profile === 'loading') return <p className="center">جارٍ تحميل الحساب...</p>;
  if (profile === 'none') return <Onboarding onDone={() => loadProfile(session)} />;
  return <>{children}</>;
}

function Login() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [form, setForm] = useState({ email: '', password: '', name: '' });
  const [msg, setMsg] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    const { email, password, name } = form;
    const res =
      mode === 'in'
        ? await supabase!.auth.signInWithPassword({ email, password })
        : await supabase!.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: window.location.origin } });
    if (res.error) setMsg(res.error.message);
    else if (mode === 'up' && !res.data.session) setMsg('تم إنشاء الحساب. افتح الرابط المرسل إلى بريدك لتفعيله ثم سجّل الدخول.');
  }
  return (
    <div className="auth">
      <form className="panel" onSubmit={submit}>
        <h1>اتحاد الشاغلين</h1>
        <p className="muted">{mode === 'in' ? 'تسجيل الدخول' : 'إنشاء حساب جديد'}</p>
        {mode === 'up' && (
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
          كلمة المرور
          <input type="password" dir="ltr" minLength={6} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </label>
        {msg && <p className="error">{msg}</p>}
        <button className="primary">{mode === 'in' ? 'دخول' : 'إنشاء الحساب'}</button>
        <button type="button" className="link" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
          {mode === 'in' ? 'ليس لديك حساب؟ أنشئ حساباً' : 'لديك حساب؟ سجّل الدخول'}
        </button>
      </form>
    </div>
  );
}

export function Onboarding({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const [form, setForm] = useState({ name: '', address: '', units: 12, contact: '' });
  const [msg, setMsg] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    const { data, error } = await supabase!.rpc('create_building', {
      p_name: form.name,
      p_address: form.address,
      p_unit_count: form.units,
      p_admin_contact: form.contact,
    });
    if (error) return setMsg(error.message);
    useSession.setState({ buildingId: data as string }); // make the new building active
    onDone();
  }
  return (
    <div className="auth">
      <form className="panel" onSubmit={submit}>
        <h1>{onCancel ? 'مبنى جديد' : 'مرحباً'}</h1>
        {!onCancel && (
          <p className="muted">
            حسابك غير مرتبط بمبنى بعد. إذا كنت ساكناً، اطلب من مدير الاتحاد إضافتك ببريدك الإلكتروني ثم أعد تحميل الصفحة. إذا كنت مدير
            الاتحاد، أنشئ المبنى الآن:
          </p>
        )}
        <label>
          اسم المبنى
          <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label>
          العنوان
          <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
        </label>
        <label>
          عدد الوحدات
          <input type="number" min={1} value={form.units} onChange={(e) => setForm({ ...form, units: Number(e.target.value) })} />
        </label>
        <label>
          مسؤول التواصل
          <input value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
        </label>
        {msg && <p className="error">{msg}</p>}
        <button className="primary">إنشاء المبنى وأكون مديره</button>
        {onCancel ? (
          <button type="button" onClick={onCancel}>
            إلغاء
          </button>
        ) : (
          <button type="button" className="link" onClick={() => supabase!.auth.signOut()}>
            تسجيل الخروج
          </button>
        )}
      </form>
    </div>
  );
}
