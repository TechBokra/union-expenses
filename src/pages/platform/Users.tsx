import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Sheet } from '../../components/Sheet';
import { fmtDay, num } from '../../lib/dates';
import { REQUEST_LABEL, REQUEST_STATUS_LABEL } from '../../services/accountRequests';
import {
  NEED_LABEL,
  rejectRequest,
  siteRequests,
  siteUserCounts,
  siteUsers,
  type Need,
  type SiteRequest,
  type SiteUser,
} from '../../services/platform';
import { errorText } from '../../lib/errors';
import { placeText, UserSheet, useRun, type OpenUser } from './UserSheet';

const LIST_LIMIT = 100;

/** Requests users sent about their accounts, and every account with what can be done to it. */
export function UsersTab() {
  const [q, setQ] = useState('');
  const [show, setShow] = useState<Need | ''>('');
  const [counts, setCounts] = useState<Partial<Record<Need, number>>>({});
  const [users, setUsers] = useState<SiteUser[] | null>(null);
  const [requests, setRequests] = useState<SiteRequest[]>([]);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<OpenUser | null>(null);
  const [rejecting, setRejecting] = useState<SiteRequest | null>(null);

  const asked = useRef(0);
  const loadUsers = useCallback(async (text: string, need: Need | '') => {
    const mine = ++asked.current;
    try {
      const [list, n] = await Promise.all([siteUsers(text, need), siteUserCounts()]);
      // A later search may have answered first.
      if (mine !== asked.current) return;
      setUsers(list);
      setCounts(n);
    } catch (e) {
      if (mine === asked.current) setErr(errorText(e));
    }
  }, []);
  const loadRequests = useCallback(() => siteRequests().then(setRequests, (e) => setErr(errorText(e))), []);
  useEffect(() => {
    loadUsers('', '');
    loadRequests();
  }, [loadUsers, loadRequests]);

  async function answer(r: SiteRequest) {
    setErr('');
    try {
      const user = (await siteUsers(r.email)).find((u) => u.id === r.user_id);
      if (!user) throw new Error('الحساب ده مش موجود.');
      setOpen({ user, request: r });
    } catch (e) {
      setErr(errorText(e));
    }
  }
  const done = () => {
    setOpen(null);
    setRejecting(null);
    loadUsers(q, show);
    loadRequests();
  };
  const search = (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    loadUsers(q, show);
  };
  const pending = requests.filter((r) => r.status === 'pending');
  const answered = requests.filter((r) => r.status !== 'pending');

  return (
    <>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="panel inline stack">
        <h2>طلبات مستنية ردك ({pending.length})</h2>
        {pending.length === 0 && <p className="muted">مفيش طلبات دلوقتي. المستخدم بيبعت الطلب من «نقل أو إيقاف حسابي» في القائمة.</p>}
        <ul className="place-list">
          {pending.map((r) => (
            <li key={r.id}>
              <RequestText r={r} />
              <div className="actions">
                <button type="button" className="primary" onClick={() => answer(r)}>
                  تنفيذ الطلب
                </button>
                <button type="button" onClick={() => setRejecting(r)}>
                  رفض
                </button>
              </div>
            </li>
          ))}
        </ul>
        {answered.length > 0 && (
          <details className="more">
            <summary>طلبات اترد عليها ({answered.length})</summary>
            <ul className="place-list">
              {answered.map((r) => (
                <li key={r.id}>
                  <RequestText r={r} />
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      <div className="panel inline stack">
        <h2>المستخدمين</h2>
        <form className="actions" onSubmit={search}>
          <input
            type="search"
            style={{ flex: 1 }}
            aria-label="بحث بالاسم أو الإيميل أو العمارة"
            placeholder="بحث بالاسم أو الإيميل أو العمارة"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button type="submit">بحث</button>
        </form>
        <label>
          اعرض
          <select
            value={show}
            onChange={(e) => {
              const need = e.target.value as Need | '';
              setShow(need);
              setErr('');
              loadUsers(q, need);
            }}
          >
            <option value="">كل المستخدمين</option>
            {(Object.keys(NEED_LABEL) as Need[]).map((n) => (
              <option key={n} value={n}>
                {NEED_LABEL[n]} ({num(counts[n] ?? 0)})
              </option>
            ))}
          </select>
        </label>
        {!users && !err && <p className="muted">جارٍ التحميل...</p>}
        {users?.length === 0 && <p className="muted">مفيش نتيجة.</p>}
        <ul className="place-list">
          {users?.map((u) => (
            <li key={u.id}>
              <div>
                <strong>{u.name || u.email}</strong>
                {u.name && <small dir="ltr" style={{ textAlign: 'right' }}>{u.email}</small>}
                {u.places.map((p) => (
                  <small key={p.id}>{placeText(p)}</small>
                ))}
                {u.compounds.length > 0 && <small>مدير كمبوند: {u.compounds.join('، ')}</small>}
                <small>
                  سجل {fmtDay(u.created_at)} · {u.last_seen ? `آخر دخول ${fmtDay(u.last_seen)}` : 'لسه مدخلش'}
                </small>
                {u.needs.length > 0 && <small className="warn-text">{u.needs.map((n) => NEED_LABEL[n]).join(' · ')}</small>}
                {u.state !== 'active' && <small className="warn-text">موقوف</small>}
                {u.is_staff && <small className="warn-text">من فريق الموقع</small>}
              </div>
              <div className="actions">
                <button type="button" onClick={() => setOpen({ user: u })}>
                  بياناته ومساعدته
                </button>
              </div>
            </li>
          ))}
        </ul>
        {users?.length === LIST_LIMIT && <p className="muted small">دول أحدث {LIST_LIMIT} حساب. ابحث عشان توصل للباقي.</p>}
      </div>
      {open && <UserSheet {...open} onClose={() => setOpen(null)} onDone={done} />}
      {rejecting && <RejectSheet request={rejecting} onClose={() => setRejecting(null)} onDone={done} />}
    </>
  );
}

function RequestText({ r }: { r: SiteRequest }) {
  return (
    <div>
      <strong>
        {REQUEST_LABEL[r.kind]}: {r.name || r.email}
      </strong>
      <small>{[r.building, fmtDay(r.created_at), r.status === 'pending' ? '' : REQUEST_STATUS_LABEL[r.status]].filter(Boolean).join(' · ')}</small>
      <p style={{ margin: '0.25rem 0 0', whiteSpace: 'pre-wrap' }}>{r.details}</p>
      {r.answer && <small>الرد: {r.answer}</small>}
    </div>
  );
}

function RejectSheet({ request, onClose, onDone }: { request: SiteRequest; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState('');
  const { busy, err, run } = useRun(onDone);
  return (
    <Sheet title="رفض الطلب" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => rejectRequest(request.id, text));
        }}
      >
        <label>
          السبب (هيظهر للمستخدم)
          <textarea rows={3} required maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        {err && <p className="error" role="alert">{err}</p>}
        <button className="primary" disabled={busy || !text.trim()}>
          رفض وإرسال الرد
        </button>
      </form>
    </Sheet>
  );
}
