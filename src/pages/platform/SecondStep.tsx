import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../data/supabase';
import { errorText } from '../../lib/errors';
import { cleanTotp, confirmTotp, startTotp, type NewTotp } from '../../services/mfa';
import { Shell } from '../Login';

/** Site staff confirm with a code from an authenticator app. The first time, they link the app. */
export function SecondStep({ first, onDone }: { first: boolean; onDone: () => void }) {
  const [app, setApp] = useState<NewTotp | null>(null);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setMsg('');
    try {
      await work();
    } catch (e) {
      setMsg(errorText(e));
    }
    setBusy(false);
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await confirmTotp(code, app?.id);
      onDone();
    });
  };

  return (
    <Shell admin>
      <h2>{first ? 'ربط تطبيق الأكواد' : 'الخطوة التانية'}</h2>
      {first && !app && (
        <>
          <p>
            إدارة الموقع بقت محتاجة كود من موبايلك مع كلمة المرور، عشان لو حد عرف كلمة المرور ميقدرش يدخل. نزّل على موبايلك جوجل أوثنتيكيتور (Google Authenticator) أو أي تطبيق أكواد
            زيه، وبعدين كمّل.
          </p>
          <button type="button" className="primary" disabled={busy} onClick={() => run(async () => setApp(await startTotp()))}>
            التطبيق جاهز، كمّل
          </button>
        </>
      )}
      {app && (
        <>
          <p>افتح تطبيق الأكواد، دوس على علامة + وصوّر المربع ده:</p>
          <img src={app.qr} alt="مربع الربط" width={200} height={200} style={{ background: '#fff', padding: 8, display: 'block', margin: '0 auto' }} />
          <p className="muted small">
            فاتح من نفس الموبايل؟ <a href={app.uri}>افتح تطبيق الأكواد من هنا</a>، أو اكتب المفتاح ده جواه:
          </p>
          <p dir="ltr" className="mono" style={{ overflowWrap: 'anywhere', userSelect: 'all' }}>
            {app.secret}
          </p>
          <p className="muted small">احفظ المفتاح في مكان أمين. لو الموبايل ضاع، هو اللي هيرجّعلك الأكواد على موبايل تاني.</p>
        </>
      )}
      {(!first || app) && (
        <form className="stack" onSubmit={submit}>
          <label>
            الكود اللي ظاهر في التطبيق (6 أرقام)
            <input
              required
              autoFocus={!first}
              dir="ltr"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(cleanTotp(e.target.value))}
            />
          </label>
          <button className="primary" disabled={busy || code.length < 6}>
            {first ? 'اربط وادخل' : 'دخول'}
          </button>
        </form>
      )}
      {msg && (
        <p className="error" role="alert">
          {msg}
        </p>
      )}
      <p className="muted small">
        <Link to="/">الرجوع لحسابي</Link> ·{' '}
        <button type="button" className="link" onClick={() => supabase!.auth.signOut()}>
          تسجيل الخروج
        </button>
      </p>
    </Shell>
  );
}
