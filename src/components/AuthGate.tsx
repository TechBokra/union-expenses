import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { create } from 'zustand';
import { clearQueries, invalidate } from '../data';
import { ACCOUNT_BLOCKED, supabase } from '../data/supabase';
import { createBuilding, createCompound } from '../services/compounds';
import { AccountRequests } from './AccountRequests';
import { AreaPicker } from './AreaPicker';
import { resetRemoteOps } from '../services/unionOps';
import { forgetPush } from '../services/push';
import { useSession } from '../store/session';
import type { OccupantType, Role } from '../types';
import { errorText } from '../lib/errors';
import { BAD_CODE, isCompoundCode, MAX_CODE } from '../lib/invites';

/**
 * Supabase auth state shared by the whole app.
 * status: loading → out (signed out) | none (signed in, no building) | ready | blocked (suspended or deleted by the site's staff) | offline (couldn't reach the server, so we don't know yet).
 * Local mode is always "ready".
 */
type Status = 'loading' | 'out' | 'none' | 'ready' | 'blocked' | 'offline';
export const useAuth = create<{ status: Status; session: Session | null; managesCompound: boolean }>(() => ({
  status: supabase ? 'loading' : 'ready',
  session: null,
  managesCompound: false,
}));

/** Something to do right after the first sign-in (e.g. when email confirmation delayed it). */
type Pending =
  | { type: 'invite'; code: string }
  | { type: 'building'; name: string; area?: string; units: number; contact: string }
  | { type: 'compound'; name: string; area: string; contact: string };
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

const isNetworkError = (e: unknown) => !navigator.onLine || (e instanceof Error && /fetch|network|load failed/i.test(e.message));

async function runPending(p: Pending) {
  if (p.type === 'compound') {
    await createCompound({ name: p.name, area: p.area, address: '', contact: p.contact });
  } else if (p.type === 'building') {
    const id = await createBuilding({ name: p.name, area: p.area ?? '', address: '', units: p.units, contact: p.contact });
    useSession.setState({ buildingId: id });
  } else {
    await redeemInvite(p.code);
  }
}

/** Uses a one-time code: joins a building and makes it the active one, or joins a compound's admins. */
export async function redeemInvite(code: string) {
  const compound = isCompoundCode(code);
  const { data, error } = await supabase!.rpc(compound ? 'redeem_compound_invite' : 'redeem_invite', { p_code: code });
  if (error) throw new Error(error.message);
  if (!data) throw new Error(BAD_CODE);
  if (!compound) useSession.setState({ buildingId: data as string });
}

/** Whether the screen shows what the server said, not only what this device remembers from the last visit. */
let confirmed = false;

/** A failed read says nothing about the account: keep a working screen as it is, otherwise ask to try again. */
function setUnreachable(session: Session | null) {
  if (useAuth.getState().status !== 'ready' || !confirmed) useAuth.setState({ status: 'offline', session });
}

const profileOf = () => {
  const { userId, role, isAuditor, buildingId, buildings } = useSession.getState();
  return { userId, role, isAuditor, buildingId, buildings };
};

async function loadProfile(s: Session): Promise<void> {
  const [{ data: prof }, { data: mems, error }, { data: units, error: unitsError }, { data: managed, error: managedError }] = await Promise.all([
    supabase!.from('profiles').select('name').eq('id', s.user.id).maybeSingle(),
    supabase!.from('memberships').select('building_id, role, unit_number, occupant_type, is_auditor, buildings(name)').eq('user_id', s.user.id),
    supabase!.from('membership_units').select('building_id, unit_number, occupant_type').eq('user_id', s.user.id).order('created_at'),
    supabase!.from('compound_admins').select('compound_id').eq('user_id', s.user.id).limit(1),
  ]);
  if (useAuth.getState().status === 'blocked') return;
  if (error || unitsError || managedError) return setUnreachable(s);
  const managesCompound = !!managed?.length;
  if (!mems?.length) {
    const p = takePending();
    if (p) {
      try {
        await runPending(p);
      } catch (e) {
        if (isNetworkError(e)) {
          setPending(p); // not used yet: the next try picks it up
          return setUnreachable(s);
        }
        return useAuth.setState({ status: 'none', session: s, managesCompound });
      }
      return loadProfile(s);
    }
    return useAuth.setState({ status: 'none', session: s, managesCompound });
  }
  // A tapped notification says which building it is about.
  const here = new URL(location.href);
  const asked = here.searchParams.get('b');
  if (asked) {
    useSession.setState({ buildingId: asked });
    here.searchParams.delete('b');
    history.replaceState(history.state, '', here);
  }
  const before = JSON.stringify(profileOf());
  localStorage.removeItem(PENDING_KEY); // already done, even if its reply never arrived
  useSession.getState().setProfile({
    userId: s.user.id,
    name: prof?.name || s.user.email || '',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    buildings: mems.map((m: any) => ({ id: m.building_id, role: m.role as Role, name: m.buildings?.name ?? '', unitNumber: m.unit_number ?? undefined, occupantType: m.occupant_type ?? undefined, isAuditor: !!m.is_auditor,
      units: (units ?? [])
        .filter((u) => u.building_id === m.building_id)
        .map((u) => ({ unitNumber: u.unit_number as string, occupantType: (u.occupant_type as OccupantType) ?? undefined }))
        .sort((a, b) => a.unitNumber.localeCompare(b.unitNumber, 'en', { numeric: true })),
    })),
  });
  // Opened from memory with nothing changed since: its reads are already on their way.
  const early = !confirmed && useAuth.getState().status === 'ready';
  const same = JSON.stringify(profileOf()) === before;
  confirmed = true;
  useAuth.setState({ status: 'ready', session: s, managesCompound });
  if (!early || !same) invalidate();
}

/** Re-reads the signed-in user's buildings (after joining or creating one). */
export const refreshMemberships = () => {
  const s = useAuth.getState().session;
  if (s) return loadProfile(s);
};

/** Tries again after 'offline'. A sign-in that couldn't be renewed needs a fresh page: supabase-js remembers the failure for a minute. */
function retryAuth() {
  const { status, session } = useAuth.getState();
  if (status !== 'offline' || !session) return location.reload();
  useAuth.setState({ status: 'loading' });
  loadProfile(session);
}

/** Another account must never see what the last one had on screen. */
function forget() {
  resetRemoteOps();
  clearQueries();
}

/** Mount once: keeps useAuth in sync with Supabase. */
export function AuthSync() {
  useEffect(() => {
    if (!supabase) return;
    let last: string | undefined;
    const apply = (s: Session | null) => {
      if (!s) {
        last = undefined;
        forget();
        forgetPush().catch((e) => console.error('push', e));
        return useAuth.setState({ status: 'out', session: null, managesCompound: false });
      }
      if (s.user.id === last) return useAuth.setState({ session: s });
      last = s.user.id;
      forget();
      confirmed = false;
      // Same person as last time: show their screen at once, and check the account behind it.
      const known = useSession.getState();
      const status = known.userId === s.user.id && known.buildings.length && !localStorage.getItem(PENDING_KEY) ? 'ready' : 'loading';
      useAuth.setState({ status, session: s });
      loadProfile(s);
    };
    // With no internet an expired sign-in can't be renewed. It is still saved, so that is not the same as signed out.
    supabase.auth.getSession().then(({ data, error }) => {
      if (!data.session && error && isAuthRetryableFetchError(error)) setUnreachable(null);
      else apply(data.session);
    });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'INITIAL_SESSION' && !s) return; // getSession above tells signed out from unreachable
      apply(s);
    });
    const onBlocked = () => useAuth.setState({ status: 'blocked' });
    window.addEventListener(ACCOUNT_BLOCKED, onBlocked);
    return () => {
      data.subscription.unsubscribe();
      window.removeEventListener(ACCOUNT_BLOCKED, onBlocked);
    };
  }, []);
  return null;
}

/** The account couldn't be read. Goes on by itself when the internet is back. */
export function Unreachable() {
  useEffect(() => {
    window.addEventListener('online', retryAuth);
    return () => window.removeEventListener('online', retryAuth);
  }, []);
  return (
    <div className="auth">
      <div className="panel stack" role="status">
        <img src="/logo.svg" alt="" className="auth-logo" />
        <h1>مش قادرين نوصل لحسابك</h1>
        <p className="muted">غالباً النت فاصل. إنت لسه مسجّل دخولك، وأول ما النت يرجع هنفتح حسابك لوحدنا.</p>
        <button type="button" className="primary" onClick={retryAuth}>
          حاول تاني
        </button>
      </div>
    </div>
  );
}

/** Signed in but no building yet: redeem an invite code, or (admins) create a building or a compound. */
export function Onboarding({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const [tab, setTab] = useState<'invite' | 'create' | 'compound'>('invite');
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [form, setForm] = useState({ name: '', area: '', address: '', units: 12, contact: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(e: FormEvent, work: () => Promise<unknown>) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      await work();
      onDone();
    } catch (err) {
      setMsg(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  const submitInvite = (e: FormEvent) => run(e, () => redeemInvite(code));
  const submitCreate = (e: FormEvent) =>
    run(e, async () => {
      if (tab === 'compound') {
        await createCompound(form);
        navigate('/compound');
      } else {
        useSession.setState({ buildingId: await createBuilding(form) });
      }
    });
  const isCompound = tab === 'compound';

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
            عمارة جديدة
          </button>
          <button className={isCompound ? 'active' : ''} onClick={() => setTab('compound')}>
            كمبوند جديد
          </button>
        </div>
        {tab === 'invite' ? (
          <form onSubmit={submitInvite} className="stack">
            <p className="muted">كود الدعوة شخصي ويُستخدم مرة واحدة، وبيديهولك مدير اتحاد العمارة.</p>
            <label>
              كود الدعوة
              <input required dir="ltr" maxLength={MAX_CODE} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
            </label>
            {msg && <p className="error">{msg}</p>}
            <button className="primary" disabled={busy}>
              تأكيد الكود
            </button>
          </form>
        ) : (
          <form onSubmit={submitCreate} className="stack">
            <p className="muted">
              {isCompound
                ? 'الكمبوند بيجمع أكتر من عمارة، وليه خدماته ومصروفاته لوحده (زي الأمن والجناين) بعيد عن حسابات كل عمارة.'
                : 'للإدارة بس: إنت هتبقى مدير العمارة.'}
            </p>
            <label>
              {isCompound ? 'اسم الكمبوند' : 'اسم العمارة'}
              <input required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <AreaPicker value={form.area} onChange={(area) => setForm({ ...form, area })} />
            <label>
              العنوان
              <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </label>
            {!isCompound && (
              <label>
                عدد الشقق
                <input type="number" min={1} value={form.units} onChange={(e) => setForm({ ...form, units: Number(e.target.value) })} />
              </label>
            )}
            <label>
              رقم التواصل
              <input value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
            </label>
            {msg && <p className="error">{msg}</p>}
            <button className="primary" disabled={busy}>
              {isCompound ? 'إنشاء الكمبوند وأكون مديره' : 'إنشاء العمارة وأكون مديرها'}
            </button>
          </form>
        )}
        {onCancel ? (
          <button type="button" onClick={onCancel}>
            إلغاء
          </button>
        ) : (
          <>
            <Link to="/account">حسابي</Link>
            <AccountRequests />
            <button type="button" className="link" onClick={() => supabase!.auth.signOut()}>
              تسجيل الخروج
            </button>
          </>
        )}
      </div>
    </div>
  );
}
