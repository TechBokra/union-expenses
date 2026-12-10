import type { Session } from '@supabase/supabase-js';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { invalidate } from '../data';
import { supabase } from '../data/supabase';
import { useSession } from '../store/session';
import type { OccupantType, Role } from '../types';
import { OCCUPANT_LABEL } from '../types';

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
      supabase!.from('memberships').select('building_id, role, unit_number, occupant_type, buildings(name)').eq('user_id', s.user.id),
    ]);
    if (error || !mems?.length) return setProfileState('none');
    setProfile({
      userId: s.user.id,
      name: prof?.name || s.user.email || '',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      buildings: mems.map((m: any) => ({ id: m.building_id, role: m.role as Role, name: m.buildings?.name ?? '', unitNumber: m.unit_number ?? undefined, occupantType: m.occupant_type ?? undefined })),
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
  const [tab, setTab] = useState<'join' | 'create'>('join');
  const [join, setJoin] = useState({ code: '', unit: '', occupant: 'resident' as OccupantType });
  const [form, setForm] = useState({ name: '', address: '', units: 12, contact: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function done(id: unknown, error: { message: string } | null) {
    setBusy(false);
    if (error) return setMsg(error.message);
    useSession.setState({ buildingId: id as string }); // make it the active building
    onDone();
  }
  async function submitJoin(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await supabase!.rpc('join_building', { p_code: join.code, p_unit: join.unit, p_occupant: join.occupant });
    done(data, error);
  }
  async function submitCreate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await supabase!.rpc('create_building', {
      p_name: form.name,
      p_address: form.address,
      p_unit_count: form.units,
      p_admin_contact: form.contact,
    });
    done(data, error);
  }

  return (
    <div className="auth">
      <div className="panel">
        <h1>{onCancel ? 'إضافة عمارة' : 'أهلاً بيك'}</h1>
        <div className="tabs">
          <button className={tab === 'join' ? 'active' : ''} onClick={() => setTab('join')}>
            انضم لعمارتك بالكود
          </button>
          <button className={tab === 'create' ? 'active' : ''} onClick={() => setTab('create')}>
            أنشئ عمارة جديدة (للإدارة)
          </button>
        </div>
        {tab === 'join' ? (
          <form onSubmit={submitJoin} className="stack">
            <p className="muted">اطلب كود العمارة من مدير الاتحاد.</p>
            <label>
              كود العمارة
              <input required dir="ltr" maxLength={6} value={join.code} onChange={(e) => setJoin({ ...join, code: e.target.value.toUpperCase() })} />
            </label>
            <label>
              رقم الشقة
              <input required value={join.unit} onChange={(e) => setJoin({ ...join, unit: e.target.value })} />
            </label>
            <label>
              صفتك في الشقة
              <select value={join.occupant} onChange={(e) => setJoin({ ...join, occupant: e.target.value as OccupantType })}>
                {(Object.keys(OCCUPANT_LABEL) as OccupantType[]).map((k) => (
                  <option key={k} value={k}>
                    {OCCUPANT_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
            {msg && <p className="error">{msg}</p>}
            <button className="primary" disabled={busy}>
              انضمام وحفظ العمارة
            </button>
          </form>
        ) : (
          <form onSubmit={submitCreate} className="stack">
            <label>
              اسم العمارة
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label>
              العنوان
              <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </label>
            <label>
              عدد الشقق
              <input type="number" min={1} value={form.units} onChange={(e) => setForm({ ...form, units: Number(e.target.value) })} />
            </label>
            <label>
              رقم التواصل
              <input value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
            </label>
            {msg && <p className="error">{msg}</p>}
            <button className="primary" disabled={busy}>
              إنشاء العمارة وأكون مديرها
            </button>
          </form>
        )}
        {onCancel ? (
          <button type="button" onClick={onCancel}>
            إلغاء
          </button>
        ) : (
          <button type="button" className="link" onClick={() => supabase!.auth.signOut()}>
            تسجيل الخروج
          </button>
        )}
      </div>
    </div>
  );
}
