import { useEffect, useState } from 'react';
import { disablePush, enablePush, loadPush, testPush, usePush } from '../services/push';
import { InstallButton } from './InstallButton';
import { errorText } from '../lib/errors';

const DISMISSED = 'push-invite-dismissed';

function useAction() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function run(action: () => Promise<void>, done = '') {
    setBusy(true);
    setMsg(null);
    try {
      await action();
      if (done) setMsg({ ok: true, text: done });
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }
  return { busy, msg, run };
}

/** Account page: turn this phone's notifications on or off, and try them. */
export function PushSwitch() {
  const state = usePush((s) => s.state);
  const { busy, msg, run } = useAction();
  useEffect(() => {
    void loadPush();
  }, []);
  if (state === 'loading' || state === 'none') return null;
  return (
    <div className="stack">
      <h3>إشعارات الموبايل</h3>
      {state === 'install' && (
        <>
          <p className="muted">على الآيفون الإشعارات بتشتغل بعد ما تثبّت التطبيق وتفتحه من الشاشة الرئيسية.</p>
          <InstallButton />
        </>
      )}
      {state === 'denied' && <p className="muted">الإشعارات مقفولة من إعدادات الموبايل. افتح إعدادات التطبيق أو المتصفح، واسمح بالإشعارات، وارجع هنا.</p>}
      {state === 'off' && (
        <>
          <p className="muted">يوصلك إشعار بالإعلانات والمدفوعات وبلاغات الصيانة حتى لو التطبيق مقفول.</p>
          <button type="button" className="primary" disabled={busy} onClick={() => run(enablePush)}>
            {busy ? 'لحظة...' : 'شغّل الإشعارات'}
          </button>
        </>
      )}
      {state === 'on' && (
        <>
          <p className="ok">الإشعارات شغالة على الجهاز ده.</p>
          <div className="actions">
            <button type="button" disabled={busy} onClick={() => run(testPush, 'بعتنا إشعار تجربة. هيظهر خلال ثواني.')}>
              ابعت إشعار تجربة
            </button>
            <button type="button" className="link" disabled={busy} onClick={() => run(disablePush)}>
              اقفل الإشعارات
            </button>
          </div>
        </>
      )}
      {msg && (
        <p className={msg.ok ? 'ok' : 'error'} role="status">
          {msg.text}
        </p>
      )}
    </div>
  );
}

/** Home page: offers notifications once, until answered. */
export function PushInvite() {
  const state = usePush((s) => s.state);
  const [hidden, setHidden] = useState(() => !!localStorage.getItem(DISMISSED));
  const { busy, msg, run } = useAction();
  if (hidden || (state !== 'off' && state !== 'install')) return null;
  return (
    <div className="panel stack no-print push-invite">
      <strong>تحب يوصلك الجديد في عمارتك على الموبايل؟</strong>
      <p className="muted small">
        {state === 'install' ? 'ثبّت التطبيق الأول، وبعدها شغّل الإشعارات من «حسابي».' : 'إعلانات ومدفوعات وبلاغات صيانة، حتى لو التطبيق مقفول.'}
      </p>
      <div className="actions">
        {state === 'install' ? (
          <InstallButton />
        ) : (
          <button type="button" className="primary" disabled={busy} onClick={() => run(enablePush)}>
            {busy ? 'لحظة...' : 'شغّل الإشعارات'}
          </button>
        )}
        <button
          type="button"
          className="link"
          onClick={() => {
            localStorage.setItem(DISMISSED, '1');
            setHidden(true);
          }}
        >
          مش دلوقتي
        </button>
      </div>
      {msg && <p className="error" role="status">{msg.text}</p>}
    </div>
  );
}
