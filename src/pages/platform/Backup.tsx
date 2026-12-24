import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { num } from '../../lib/dates';
import { errorText } from '../../lib/errors';
import { backupNow, backupStatus, connectDropbox, dropboxLink, newVerifier, type BackupRun, type BackupStatus } from '../../services/backup';

const when = (iso: string) => new Date(iso).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
const size = (bytes: number) => `${(bytes / 1024).toLocaleString('ar-EG', { maximumFractionDigits: 0 })} كيلو`;

/** The weekly copy to Dropbox: is it working, make one now, and link the Dropbox account. */
export function BackupTab() {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [linking, setLinking] = useState(false);
  const load = useCallback(() => backupStatus().then(setStatus, (e) => setFailed(errorText(e))), []);
  useEffect(() => {
    void load();
  }, [load]);

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setMsg(null);
    try {
      await action();
      setMsg({ ok: true, text: 'النسخة وصلت Dropbox سليمة.' });
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    }
    setLinking(false);
    await load();
    setBusy(false);
  }

  if (failed) return <p className="error">{failed}</p>;
  if (!status) return <p className="center">جارٍ التحميل...</p>;
  const last = status.runs[0];
  const broken = status.connected && (status.late || (last && !last.ok && last.finished_at));
  return (
    <>
      <div className="panel inline">
        <h2>النسخ الاحتياطي على Dropbox</h2>
        {!status.connected && <p>لسه مفيش نسخ احتياطي. اربط Dropbox من تحت، وأول نسخة هتتعمل على طول.</p>}
        {status.connected && (
          <>
            <p className={broken ? 'error' : 'ok'}>
              {status.last_ok ? `آخر نسخة سليمة: ${when(status.last_ok)}` : 'لسه مفيش نسخة سليمة.'}
              {status.late && ' دي متأخرة عن ميعادها.'}
            </p>
            <p className="muted">بتتعمل لوحدها كل يوم جمعة، ولو فشلت بتتعاد كل ساعة. بنحتفظ بآخر 26 نسخة من البيانات.</p>
            <div className="actions">
              <button type="button" className="primary" disabled={busy} onClick={() => act(backupNow)}>
                {busy ? 'بننسخ، استنى لحظة...' : 'اعمل نسخة دلوقتي'}
              </button>
              {!linking && (
                <button type="button" className="link" disabled={busy} onClick={() => setLinking(true)}>
                  اربط Dropbox من جديد
                </button>
              )}
            </div>
          </>
        )}
        {msg && (
          <p role="status" className={msg.ok ? 'ok' : 'error'}>
            {msg.text}
          </p>
        )}
      </div>
      {(!status.connected || linking) && <LinkForm busy={busy} onLink={(key, code, verifier) => act(() => connectDropbox(key, code, verifier))} />}
      {status.runs.length > 0 && <Runs runs={status.runs} />}
      <p className="muted small">
        النسخة فيها البيانات كلها وحسابات الدخول والصور والملفات. اللي بيفتح فولدر النسخ على Dropbox يقدر يشوفها، فمتشاركوش مع حد.
      </p>
    </>
  );
}

function LinkForm({ busy, onLink }: { busy: boolean; onLink: (key: string, code: string, verifier: string) => void }) {
  const [key, setKey] = useState('');
  const [code, setCode] = useState('');
  const [verifier] = useState(newVerifier);
  const [link, setLink] = useState('');
  const valid = /^[a-z0-9]{10,20}$/.test(key.trim());
  useEffect(() => {
    let alive = true;
    if (valid) void dropboxLink(key, verifier).then((url) => alive && setLink(url));
    return () => {
      alive = false;
    };
  }, [key, valid, verifier]);
  return (
    <form
      className="panel inline stack"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onLink(key, code, verifier);
      }}
    >
      <h2>ربط Dropbox</h2>
      <label>
        1. الـ App key من تبويب Settings في تطبيق Dropbox
        <input dir="ltr" required autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
      </label>
      {key.trim() !== '' && !valid && <p className="error">الـ App key حروف إنجليزي صغيرة وأرقام بس. ومتكتبش هنا الـ App secret.</p>}
      <p>
        2.{' '}
        {valid && link ? (
          <a href={link} target="_blank" rel="noreferrer">
            افتح Dropbox ووافق
          </a>
        ) : (
          <span className="muted">افتح Dropbox ووافق (هيشتغل بعد ما تكتب الـ App key)</span>
        )}
        . هيظهرلك كود، انسخه.
      </p>
      <label>
        3. الكود اللي ظهر
        <input dir="ltr" required autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
      </label>
      <button className="primary" disabled={busy || !valid || !code.trim()}>
        {busy ? 'بنربط ونعمل أول نسخة...' : 'اربط واعمل أول نسخة'}
      </button>
    </form>
  );
}

function Runs({ runs }: { runs: BackupRun[] }) {
  return (
    <div className="panel inline">
      <h2>آخر المحاولات</h2>
      <table>
        <thead>
          <tr>
            <th>الوقت</th>
            <th>النتيجة</th>
            <th>الحجم</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.id}>
              <td>{when(r.started_at)}</td>
              <td>
                {r.ok ? (
                  <span className="ok">سليمة{r.files ? `، و${num(r.files)} ملف جديد` : ''}</span>
                ) : (
                  <span className="error">{r.finished_at ? r.error : 'مكملتش'}</span>
                )}
              </td>
              <td className="num">{r.db_bytes ? size(r.db_bytes) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
