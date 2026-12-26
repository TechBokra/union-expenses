import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { supabase } from '../data/supabase';
import { useContent } from '../services/siteContent';
import { MIN_PASSWORD } from '../lib/invites';
import { Shell, signIn } from './Login';
import { errorText } from '../lib/errors';

/** Forgotten password: the site's staff hand out a one-time code, so no email is sent. */
export function ResetPassword() {
  const { whatsapp } = useContent('contact');
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', code: '', password: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!supabase) return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    const { data, error } = await supabase!.rpc('reset_password', { p_email: form.email, p_code: form.code, p_password: form.password });
    if (error || !data) {
      setMsg(error ? errorText(error) : 'الإيميل أو الكود غلط، أو الكود انتهى. اتأكد منهم أو اطلب كود جديد.');
      setBusy(false);
      return;
    }
    const failed = await signIn(form.email.trim(), form.password);
    navigate(failed ? '/login' : '/', { replace: true });
  }

  return (
    <Shell>
      <h2>نسيت كلمة المرور؟</h2>
      <ol>
        <li>
          {whatsapp ? (
            <a href={`https://wa.me/${whatsapp}?text=${encodeURIComponent('نسيت كلمة المرور في أداة اتحاد الشاغلين. إيميلي: ')}`} target="_blank" rel="noreferrer">
              ابعت لإدارة الموقع على واتساب
            </a>
          ) : (
            'كلّم إدارة الموقع'
          )}{' '}
          واكتب إيميلك.
        </li>
        <li>هيتأكدوا إن الحساب بتاعك ويبعتولك كود شغال 24 ساعة.</li>
        <li>اكتب الكود هنا واختار كلمة مرور جديدة.</li>
      </ol>
      <form className="stack" onSubmit={submit}>
        <label>
          البريد الإلكتروني
          <input type="email" dir="ltr" required autoComplete="username" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </label>
        <label>
          الكود
          <input dir="ltr" required maxLength={20} autoComplete="one-time-code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
        </label>
        <label>
          كلمة المرور الجديدة ({MIN_PASSWORD} حروف أو أكتر)
          <input type="password" dir="ltr" required minLength={MIN_PASSWORD} maxLength={72} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </label>
        {msg && (
          <p className="error" role="alert">
            {msg}
          </p>
        )}
        <button className="primary" disabled={busy}>
          غيّر كلمة المرور وادخل
        </button>
      </form>
      <p className="muted small">
        <Link to="/login">رجوع لصفحة الدخول</Link>
      </p>
    </Shell>
  );
}
