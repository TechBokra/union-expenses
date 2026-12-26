import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { newBackupKey, savedKeyId } from '../../lib/backupKey';
import { num } from '../../lib/dates';
import { downloadBlob } from '../../lib/download';
import { errorText } from '../../lib/errors';
import { backupNow, backupStatus, connectDropbox, dropboxLink, newVerifier, setBackupKey, type BackupRun, type BackupStatus } from '../../services/backup';
import { FilePick } from '../../components/Choice';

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
      setMsg({ ok: true, text: 'النسخة وصلت دروب بوكس سليمة.' });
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
        <h2>النسخ الاحتياطي على دروب بوكس</h2>
        {!status.connected && <p>لسه مفيش نسخ احتياطي. اربط دروب بوكس من تحت، وأول نسخة هتتعمل على طول.</p>}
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
                  اربط دروب بوكس من جديد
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
      {status.connected && <LockForm keyId={status.key_id} busy={busy} onKey={(key) => act(async () => (await setBackupKey(key), backupNow()))} />}
      {status.runs.length > 0 && <Runs runs={status.runs} />}
      <p className="muted small">
        النسخة فيها البيانات كلها وحسابات الدخول والصور والملفات.{' '}
        {status.key_id ? 'مقفولة بمفتاحك، بس برضه متشاركش الفولدر مع حد.' : 'اللي بيفتح فولدر النسخ على دروب بوكس يقدر يشوفها، فمتشاركوش مع حد.'}
      </p>
    </>
  );
}

const download = (k: { id: string; file: string }) => downloadBlob(new Blob([k.file], { type: 'application/x-pem-file' }), `ettehad-backup-key-${k.id}.pem`);

/** Locks the copies with a key that only the site owner keeps. The key is used only after its saved file was opened once. */
function LockForm({ keyId, busy, onKey }: { keyId: string | null; busy: boolean; onKey: (publicKey: string) => void }) {
  const [fresh, setFresh] = useState<{ publicKey: string; id: string; file: string } | null>(null);
  const [making, setMaking] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const expected = fresh?.id ?? keyId;
  async function make() {
    setMaking(true);
    setNote(null);
    try {
      const made = await newBackupKey();
      setFresh(made);
      download(made);
    } catch (e) {
      setNote({ ok: false, text: errorText(e) });
    }
    setMaking(false);
  }
  async function check(file: File | undefined) {
    if (!file) return;
    const id = await savedKeyId(await file.text());
    if (id !== expected) return setNote({ ok: false, text: id ? 'ده مفتاح تاني، مش المفتاح المطلوب.' : 'الملف ده مش ملف المفتاح.' });
    setNote({ ok: true, text: 'الملف سليم، وهو المفتاح الصح.' });
    if (fresh) {
      setFresh(null);
      onKey(fresh.publicKey);
    }
  }
  return (
    <div className="panel inline stack">
      <h2>قفل النسخ بمفتاح</h2>
      {keyId ? (
        <>
          <p className="ok">
            النسخ مقفولة بالمفتاح <bdi dir="ltr">{keyId}</bdi>، وموجودة في فولدر <bdi dir="ltr">encrypted</bdi> على دروب بوكس.
          </p>
          <p>النسخ اللي اتعملت قبل القفل لسه مفتوحة. بعد أول نسخة سليمة، امسح من دروب بوكس فولدرين database و files اللي بره فولدر encrypted.</p>
        </>
      ) : (
        <p>النسخ على دروب بوكس مش مقفولة. اعمل مفتاح، ومن بعدها محدش يقدر يفتحها غير اللي معاه ملف المفتاح.</p>
      )}
      <p className="error">من غير ملف المفتاح مفيش طريقة تفتح النسخ، ولا حتى إحنا. احفظه في مكانين بره دروب بوكس، ومتبعتوش لحد.</p>
      {fresh ? (
        <p>
          1. نزل ملف اسمه <bdi dir="ltr">ettehad-backup-key-{fresh.id}.pem</bdi>. احفظه.{' '}
          <button type="button" className="link" onClick={() => download(fresh)}>
            نزّله تاني
          </button>
        </p>
      ) : (
        <div className="actions">
          <button type="button" className={keyId ? 'link' : 'primary'} disabled={busy || making} onClick={make}>
            {making ? 'بنعمل المفتاح...' : keyId ? 'اعمل مفتاح جديد' : 'اعمل مفتاح ونزّله'}
          </button>
        </div>
      )}
      {(fresh || keyId) && (
        <div className="stack">
          <span>{fresh ? '2. اختار الملف اللي حفظته، عشان نتأكد إنه سليم ونقفل النسخ' : 'اتأكد إن ملف المفتاح اللي معاك هو الصح'}</span>
          <FilePick label="اختار ملف المفتاح" fileNames={[]} disabled={busy} onPick={([f]) => void check(f)} />
        </div>
      )}
      {note && (
        <p role="status" className={note.ok ? 'ok' : 'error'}>
          {note.text}
        </p>
      )}
    </div>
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
      <h2>ربط دروب بوكس</h2>
      <label>
        1. الـ App key من تبويب Settings في تطبيق دروب بوكس
        <input dir="ltr" required autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
      </label>
      {key.trim() !== '' && !valid && <p className="error">الـ App key حروف إنجليزي صغيرة وأرقام بس. ومتكتبش هنا الـ App secret.</p>}
      <p>
        2.{' '}
        {valid && link ? (
          <a href={link} target="_blank" rel="noreferrer">
            افتح دروب بوكس ووافق
          </a>
        ) : (
          <span className="muted">افتح دروب بوكس ووافق (هيشتغل بعد ما تكتب الـ App key)</span>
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
