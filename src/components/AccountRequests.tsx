import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../data/supabase';
import { fmtDay } from '../lib/dates';
import {
  myRequests,
  newAnswers,
  REQUEST_LABEL,
  REQUEST_STATUS_LABEL,
  sendRequest,
  withdrawRequest,
  type AccountRequest,
  type RequestKind,
} from '../services/accountRequests';
import { useSession } from '../store/session';
import { useAuth } from './AuthGate';
import { Choice } from './Choice';
import { Sheet } from './Sheet';
import { errorText } from '../lib/errors';

const HINT: Record<RequestKind, string> = {
  transfer: 'اكتب عايز تتنقل لأنهي عمارة ووحدة، ولو هتسيب وحدتك الحالية ولا لأ.',
  suspend: 'حسابك هيقف ومش هتقدر تدخل لحد ما تطلب تشغيله تاني. كل بياناتك بتفضل زي ما هي.',
  cancel: 'حسابك هيتمسح نهائي وهتخرج من كل عماراتك، ومش هينفع يرجع. المدفوعات المسجلة على وحدتك بتفضل في حسابات العمارة.',
};
const seenKey = (uid: string) => `requests-seen-${uid}`;

/** Lets a user ask the site's staff to move, suspend or cancel their account, and see the answer. */
export function AccountRequests({ start = 'transfer', label = 'نقل أو إيقاف حسابي' }: { start?: RequestKind; label?: string }) {
  const uid = useAuth((s) => s.session?.user.id);
  const hasBuilding = useAuth((s) => s.status === 'ready');
  const buildingId = useSession((s) => s.buildingId);
  const [rows, setRows] = useState<AccountRequest[]>([]);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<RequestKind>(start);
  const [details, setDetails] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [seen, setSeen] = useState('');

  const load = useCallback(async () => {
    if (uid) setRows(await myRequests(uid));
  }, [uid]);
  useEffect(() => {
    // The badge is a bonus: when this fails the button still opens the form.
    if (supabase) load().catch(() => undefined);
  }, [load]);
  if (!supabase || !uid) return null;

  const unread = newAnswers(rows, seen || localStorage.getItem(seenKey(uid)) || '');
  function show() {
    setMsg(null);
    setOpen(true);
    const now = new Date().toISOString();
    localStorage.setItem(seenKey(uid!), now);
    setSeen(now);
    load().catch((e: Error) => setMsg({ ok: false, text: errorText(e) }));
  }
  async function run(work: () => Promise<void>, done: string) {
    setBusy(true);
    setMsg(null);
    try {
      await work();
      await load();
      setMsg({ ok: true, text: done });
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await sendRequest(kind, details, hasBuilding ? buildingId || null : null);
      setDetails('');
    }, 'طلبك وصل لإدارة الموقع، والرد هيظهر لك هنا.');
  };

  return (
    <>
      <button type="button" className="link" onClick={show}>
        {label}
        {unread > 0 && <span className="new-badge">{unread}</span>}
      </button>
      {open && (
        <Sheet title="طلب بخصوص حسابي" onClose={() => setOpen(false)}>
          <form className="stack" onSubmit={submit}>
            <Choice
              label="عايز إيه؟"
              value={kind}
              onChange={setKind}
              options={(['transfer', 'suspend', 'cancel'] as const).map((k) => ({ value: k, label: REQUEST_LABEL[k] }))}
            />
            <p className="muted small">{HINT[kind]}</p>
            <label>
              {kind === 'transfer' ? 'تفاصيل النقل' : 'السبب (اختياري)'}
              <textarea rows={3} required={kind === 'transfer'} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} />
            </label>
            {msg && (
              <p className={msg.ok ? 'success' : 'error'} role="status">
                {msg.text}
              </p>
            )}
            <button className="primary" disabled={busy || (kind === 'transfer' && !details.trim())}>
              إرسال الطلب
            </button>
          </form>
          {rows.length > 0 && (
            <>
              <h3 style={{ marginTop: '1.25rem' }}>طلباتي</h3>
              <ul className="place-list">
                {rows.map((r) => (
                  <li key={r.id}>
                    <div>
                      <strong>
                        {REQUEST_LABEL[r.kind]}: {REQUEST_STATUS_LABEL[r.status]}
                      </strong>
                      <small>
                        {[fmtDay(r.created_at), r.details].filter(Boolean).join(' · ')}
                      </small>
                      {r.answer && <small className="warn-text">الرد: {r.answer}</small>}
                    </div>
                    {r.status === 'pending' && (
                      <button type="button" disabled={busy} onClick={() => run(() => withdrawRequest(r.id), 'الطلب اتسحب.')}>
                        سحب الطلب
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
