import { useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { AccountBlocked } from '../components/AccountBlocked';
import { AccountRequests } from '../components/AccountRequests';
import { Unreachable, useAuth } from '../components/AuthGate';
import { InstallButton } from '../components/InstallButton';
import { PushSwitch } from '../components/PushSwitch';
import { supabase } from '../data/supabase';
import { Shell, signIn } from './Login';

/** The signed-in person's own account. Open to people without a building too. */
export function Account() {
  const { status, session } = useAuth();
  if (!supabase) return <Navigate to="/" replace />;
  if (status === 'offline') return <Unreachable />;
  if (status === 'loading') return <p className="center">جارٍ التحميل...</p>;
  if (status === 'blocked') return <AccountBlocked />;
  if (!session) return <Navigate to="/login" replace />;
  return (
    <Shell>
      <h2>حسابي</h2>
      <p className="muted">
        <bdi>{session.user.email}</bdi>
      </p>
      <PushSwitch />
      <PasswordForm email={session.user.email ?? ''} />
      <div className="actions">
        <InstallButton />
        <AccountRequests start="cancel" label="حذف حسابي" />
      </div>
      <p className="muted small">
        <Link to="/">رجوع</Link> · <Link to="/policy">سياسة الاستخدام والخصوصية</Link> · <Link to="/delete-account">إيه اللي بيتمسح؟</Link>
      </p>
    </Shell>
  );
}

const EMPTY = { current: '', next: '', again: '' };

function PasswordForm({ email }: { email: string }) {
  const [form, setForm] = useState(EMPTY);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function change(): Promise<{ ok: boolean; text: string }> {
    if (form.next !== form.again) return { ok: false, text: 'كلمة المرور الجديدة مش متطابقة في الخانتين.' };
    if (form.next === form.current) return { ok: false, text: 'اختار كلمة مرور مختلفة عن الحالية.' };
    // Someone holding an unlocked phone must not be able to take over the account.
    const wrong = await signIn(email, form.current);
    if (wrong) return { ok: false, text: wrong === 'البريد أو كلمة المرور غير صحيحة' ? 'كلمة المرور الحالية غلط.' : wrong };
    const { error } = await supabase!.auth.updateUser({ password: form.next, current_password: form.current });
    if (error) return { ok: false, text: error.message };
    const { error: othersError } = await supabase!.auth.signOut({ scope: 'others' });
    setForm(EMPTY);
    return {
      ok: true,
      text: othersError ? 'كلمة المرور اتغيرت، بس ماقدرناش نخرّج الأجهزة التانية.' : 'كلمة المرور اتغيرت، وأي جهاز تاني فاتح حسابك هيخرج منه خلال ساعة.',
    };
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setMsg(await change());
    setBusy(false);
  }

  const field = (key: keyof typeof EMPTY, label: string, autoComplete: string) => (
    <label>
      {label}
      <input
        type="password"
        dir="ltr"
        required
        minLength={key === 'current' ? undefined : 6}
        autoComplete={autoComplete}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </label>
  );

  return (
    <form className="stack" onSubmit={submit}>
      <h3>تغيير كلمة المرور</h3>
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      {field('current', 'كلمة المرور الحالية', 'current-password')}
      {field('next', 'كلمة المرور الجديدة (6 حروف أو أكتر)', 'new-password')}
      {field('again', 'اكتب الجديدة تاني', 'new-password')}
      {msg && (
        <p className={msg.ok ? 'ok' : 'error'} role="status">
          {msg.text}
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy ? 'جارٍ الحفظ...' : 'غيّر كلمة المرور'}
      </button>
    </form>
  );
}
