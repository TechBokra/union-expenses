import type { Session } from '@supabase/supabase-js';
import { useEffect, useState, type FormEvent } from 'react';
import { create } from 'zustand';
import { invalidate } from '../data';
import { supabase } from '../data/supabase';
import { upgradeUrl } from '../services/plans';
import { resetRemoteOps } from '../services/unionOps';
import { useSession } from '../store/session';
import type { Role } from '../types';

/**
 * Supabase auth state shared by the whole app.
 * status: loading → out (signed out) | none (signed in, no building) | ready.
 * Local mode is always "ready".
 */
type Status = 'loading' | 'out' | 'none' | 'ready';
export const useAuth = create<{ status: Status; session: Session | null }>(() => ({
  status: supabase ? 'loading' : 'ready',
  session: null,
}));

/** Something to do right after the first sign-in (e.g. when email confirmation delayed it). */
type Pending = { type: 'invite'; code: string } | { type: 'building'; name: string; units: number; contact: string };
const PENDING_KEY = 'pending-onboarding';
export const setPending = (p: Pending) => localStorage.setItem(PENDING_KEY, JSON.stringify(p));
function takePending(): Pending | null {
  const raw = localStorage.getItem(PENDING_KEY);
  localStorage.removeItem(PENDING_KEY);
  try {
    return raw ? (JSON.parse(raw) as Pending) : null;
  } catch {
    return null;
  }
}

export async function runPending(p: Pending) {
  const { data, error } =
    p.type === 'invite'
      ? await supabase!.rpc('redeem_invite', { p_code: p.code })
      : await supabase!.rpc('create_building', { p_name: p.name, p_address: '', p_unit_count: p.units, p_admin_contact: p.contact });
  if (error) throw new Error(error.message);
  useSession.setState({ buildingId: data as string });
}

async function loadProfile(s: Session) {
  const [{ data: prof }, { data: mems, error }] = await Promise.all([
    supabase!.from('profiles').select('name').eq('id', s.user.id).maybeSingle(),
    supabase!.from('memberships').select('building_id, role, unit_number, occupant_type, is_auditor, buildings(name)').eq('user_id', s.user.id),
  ]);
  if (error || !mems?.length) {
    const p = takePending();
    if (p) {
      try {
        await runPending(p);
        return loadProfile(s);
      } catch {
        /* fall through to onboarding */
      }
    }
    return useAuth.setState({ status: 'none', session: s });
  }
  useSession.getState().setProfile({
    userId: s.user.id,
    name: prof?.name || s.user.email || '',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    buildings: mems.map((m: any) => ({ id: m.building_id, role: m.role as Role, name: m.buildings?.name ?? '', unitNumber: m.unit_number ?? undefined, occupantType: m.occupant_type ?? undefined, isAuditor: !!m.is_auditor })),
  });
  useAuth.setState({ status: 'ready', session: s });
  invalidate();
}

/** Re-reads the signed-in user's buildings (after joining or creating one). */
export const refreshMemberships = () => {
  const s = useAuth.getState().session;
  if (s) return loadProfile(s);
};

/** Mount once: keeps useAuth in sync with Supabase. */
export function AuthSync() {
  useEffect(() => {
    if (!supabase) return;
    let last: string | undefined;
    const apply = (s: Session | null) => {
      if (!s) {
        last = undefined;
        resetRemoteOps();
        return useAuth.setState({ status: 'out', session: null });
      }
      if (s.user.id === last) return useAuth.setState({ session: s });
      last = s.user.id;
      resetRemoteOps();
      useAuth.setState({ status: 'loading', session: s });
      loadProfile(s);
    };
    supabase.auth.getSession().then(({ data }) => apply(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => apply(s));
    return () => data.subscription.unsubscribe();
  }, []);
  return null;
}

/** Signed in but no building yet: redeem an invite code, or (admins) create a building. */
export function Onboarding({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const [tab, setTab] = useState<'invite' | 'create'>('invite');
  const [code, setCode] = useState('');
  const [form, setForm] = useState({ name: '', address: '', units: 12, contact: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function done(id: unknown, error: { message: string } | null) {
    setBusy(false);
    if (error) return setMsg(error.message);
    useSession.setState({ buildingId: id as string });
    onDone();
  }
  async function submitInvite(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await supabase!.rpc('redeem_invite', { p_code: code });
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
        <img src="/logo.svg" alt="" className="auth-logo" />
        <h1>{onCancel ? 'إضافة عمارة' : 'أهلاً بيك'}</h1>
        <div className="tabs">
          <button className={tab === 'invite' ? 'active' : ''} onClick={() => setTab('invite')}>
            عندي كود دعوة
          </button>
          <button className={tab === 'create' ? 'active' : ''} onClick={() => setTab('create')}>
            أنشئ عمارة جديدة (للإدارة)
          </button>
        </div>
        {tab === 'invite' ? (
          <form onSubmit={submitInvite} className="stack">
            <p className="muted">كود الدعوة شخصي ويُستخدم مرة واحدة، وبيديهولك مدير اتحاد العمارة.</p>
            <label>
              كود الدعوة
              <input required dir="ltr" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
            </label>
            {msg && <p className="error">{msg}</p>}
            <button className="primary" disabled={busy}>
              تأكيد الكود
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
            {msg &&
              (msg.includes('PLAN_LIMIT') ? (
                <p className="error">
                  {msg.replace(/^.*PLAN_LIMIT:\s*/, '')}{' '}
                  <a href={upgradeUrl('باقة لعمارات أكتر')} target="_blank" rel="noreferrer">
                    اطلب الترقية على واتساب
                  </a>
                </p>
              ) : (
                <p className="error">{msg}</p>
              ))}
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
