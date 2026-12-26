import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Choice } from '../../components/Choice';
import { Sheet } from '../../components/Sheet';
import { fmtDay } from '../../lib/dates';
import { REQUEST_LABEL, REQUEST_STATUS_LABEL, type RequestKind } from '../../services/accountRequests';
import {
  deleteUser,
  moveUser,
  passwordCode,
  rejectRequest,
  removeMember,
  suspendUser,
  sitePlaces,
  siteRequests,
  siteUsers,
  type Place,
  type SiteRequest,
  type SiteUser,
  type UserPlace,
} from '../../services/platform';
import { OCCUPANT_LABEL, ROLE_LABEL, type OccupantType, type Role } from '../../types';
import { errorText } from '../../lib/errors';
import { ask } from '../../services/ask';

const LOG_LABEL: Record<SiteUser['log'][number]['action'], string> = {
  move: 'نقل',
  remove: 'شيل من عمارة',
  suspended: 'إيقاف',
  active: 'إعادة تشغيل',
  password: 'كود كلمة مرور',
};
const LIST_LIMIT = 100;
const placeText = (p: UserPlace) =>
  [p.name, p.units.length ? `وحدة ${p.units.join('، ')}` : '', ROLE_LABEL[p.role], p.occupant ? OCCUPANT_LABEL[p.occupant] : ''].filter(Boolean).join(' · ');

type Open = { user: SiteUser; request?: SiteRequest };

/** Requests users sent about their accounts, and every account with what can be done to it. */
export function UsersTab() {
  const [q, setQ] = useState('');
  const [users, setUsers] = useState<SiteUser[] | null>(null);
  const [requests, setRequests] = useState<SiteRequest[]>([]);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<Open | null>(null);
  const [rejecting, setRejecting] = useState<SiteRequest | null>(null);

  const loadUsers = useCallback(async (text: string) => {
    try {
      setUsers(await siteUsers(text));
    } catch (e) {
      setErr(errorText(e));
    }
  }, []);
  const loadRequests = useCallback(() => siteRequests().then(setRequests, (e) => setErr(errorText(e))), []);
  useEffect(() => {
    loadUsers('');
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
    loadUsers(q);
    loadRequests();
  };
  const search = (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    loadUsers(q);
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
                {!u.places.length && !u.compounds.length && <small>لسه من غير عمارة</small>}
                <small>
                  سجل {fmtDay(u.created_at)} · {u.last_seen ? `آخر دخول ${fmtDay(u.last_seen)}` : 'لسه مدخلش'}
                </small>
                {u.state !== 'active' && <small className="warn-text">موقوف</small>}
                {u.is_staff && <small className="warn-text">من فريق الموقع</small>}
              </div>
              <div className="actions">
                <button type="button" onClick={() => setOpen({ user: u })}>
                  إدارة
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

function useRun(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setErr('');
    try {
      await work();
      onDone();
    } catch (e) {
      setErr(errorText(e));
      setBusy(false);
    }
  }
  return { busy, err, run };
}

/** Everything staff can do to one account. When it answers a request, only the requested action is offered. */
function UserSheet({ user, request, onClose, onDone }: Open & { onClose: () => void; onDone: () => void }) {
  const blocked = user.state !== 'active';
  const [action, setAction] = useState<RequestKind>(request?.kind ?? 'transfer');
  const [reason, setReason] = useState(request ? request.details.slice(0, 500) || 'بناءً على طلبه' : '');
  const { busy, err, run } = useRun(onDone);
  const name = user.name || user.email;

  return (
    <Sheet title={name} onClose={onClose}>
      <div className="stack">
        {request?.details && <p className="muted">الطلب: {request.details}</p>}
        {!request && user.places.length > 0 && (
          <ul className="place-list">
            {user.places.map((p) => (
              <li key={p.id}>
                <div>{placeText(p)}</div>
                <button
                  type="button"
                  className="danger"
                  disabled={busy}
                  onClick={() => ask(`تشيل ${name} من ${p.name}؟ المدفوعات المسجلة بتفضل في العمارة.`, () => run(() => removeMember(user.id, p.id)))}
                >
                  شيله منها
                </button>
              </li>
            ))}
          </ul>
        )}
        {blocked && !request ? (
          <>
            <p className="error">
              الحساب ده موقوف، ومش بيقدر يدخل.
            </p>
            <button type="button" className="primary" disabled={busy} onClick={() => run(() => suspendUser(user.id, false, ''))}>
              تشغيل الحساب تاني
            </button>
          </>
        ) : (
          <>
            {!request && !user.is_staff && (
              <Choice
                label="عايز تعمل إيه؟"
                value={action}
                onChange={setAction}
                options={[
                  { value: 'transfer', label: 'نقل أو إضافة' },
                  { value: 'suspend', label: 'إيقاف' },
                  { value: 'cancel', label: 'إلغاء' },
                ]}
              />
            )}
            {action === 'transfer' ? (
              <MoveForm user={user} request={request} busy={busy} run={run} />
            ) : (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (action === 'suspend') run(() => suspendUser(user.id, true, reason, request?.id));
                  else void ask(`تلغي حساب ${name}؟ هيتمسح نهائي ومش هينفع يرجع.`, () => run(() => deleteUser(user.id, request?.id)));
                }}
              >
                <p className="muted">
                  {action === 'cancel'
                    ? 'الحساب هيتمسح نهائي وهيخرج من كل العمارات والكمبوندات، ومش هينفع يرجع. المدفوعات المسجلة على وحدته بتفضل في حسابات العمارة. لو مش متأكد، الإيقاف بيترجع فيه.'
                    : 'مش هيقدر يدخل ولا يشوف أي حاجة من اللحظة دي، وكل بياناته بتفضل مكانها لحد ما تشغله تاني.'}
                </p>
                {action === 'suspend' && (
                  <label>
                    السبب (لفريق الموقع بس)
                    <textarea rows={2} required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
                  </label>
                )}
                <button className="danger" disabled={busy || (action === 'suspend' && !reason.trim())}>
                  {action === 'cancel' ? 'إلغاء الحساب' : 'إيقاف الحساب'}
                </button>
              </form>
            )}
          </>
        )}
        {!request && !blocked && !user.is_staff && <PasswordCode user={user} />}
        {err && <p className="error" role="alert">{err}</p>}
        {user.log.length > 0 && (
          <details className="more">
            <summary>اللي اتعمل على الحساب قبل كده</summary>
            <ul className="place-list">
              {user.log.map((l) => (
                <li key={l.at}>
                  <div>
                    {LOG_LABEL[l.action]}
                    <small>{[fmtDay(l.at), l.detail].filter(Boolean).join(' · ')}</small>
                  </div>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Sheet>
  );
}

/** For a user who forgot the password. Whoever has the code can take the account, so staff check who is asking first. */
function PasswordCode({ user }: { user: SiteUser }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function create() {
    if (!(await ask(`اتأكدت إن اللي بيطلب هو صاحب حساب ${user.email}؟ أي حد معاه الكود يقدر يدخل الحساب.`))) return;
    setBusy(true);
    setErr('');
    try {
      setCode(await passwordCode(user.id));
    } catch (e) {
      setErr(errorText(e));
    }
    setBusy(false);
  }
  return (
    <details className="more">
      <summary>نسي كلمة المرور؟</summary>
      {code ? (
        <>
          <p role="status">
            الكود: <strong dir="ltr">{code}</strong>
          </p>
          <p className="muted small">شغال 24 ساعة ولمرة واحدة، ومش هيظهر تاني. ابعته لصاحب الحساب بس، ويكتبه في صفحة «نسيت كلمة المرور».</p>
        </>
      ) : (
        <button type="button" disabled={busy} onClick={create}>
          طلّع كود لمرة واحدة
        </button>
      )}
      {err && <p className="error" role="alert">{err}</p>}
    </details>
  );
}

function MoveForm({
  user,
  request,
  busy,
  run,
}: {
  user: SiteUser;
  request?: SiteRequest;
  busy: boolean;
  run: (work: () => Promise<unknown>) => void;
}) {
  // What the user leaves: nothing, one unit, or a whole building.
  const sources = user.places.flatMap((p) => [
    ...p.units.map((u) => ({ label: `${p.name}، وحدة ${u}`, building: p.id, unit: u as string | null })),
    ...(p.units.length === 1 ? [] : [{ label: p.units.length ? `${p.name}، كل وحداته` : p.name, building: p.id, unit: null }]),
  ]);
  const start = sources.findIndex((s) => s.building === request?.building_id);
  const [from, setFrom] = useState(start >= 0 ? start : sources.length ? 0 : -1);
  const [buildings, setBuildings] = useState<Place[]>([]);
  const [to, setTo] = useState('');
  const [unit, setUnit] = useState('');
  const [role, setRole] = useState<Role>('Resident');
  const [occupant, setOccupant] = useState<OccupantType | ''>('');
  const [loadErr, setLoadErr] = useState('');
  useEffect(() => {
    sitePlaces().then((all) => setBuildings(all.filter((p) => p.kind === 'building')), (e) => setLoadErr(errorText(e)));
  }, []);
  const source = sources[from];
  const sameBuilding = !!source && source.building === to;

  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(() =>
          moveUser(
            user.id,
            { from: source?.building ?? null, fromUnit: source?.unit ?? null, to, unit, role, occupant: occupant || null },
            request?.id,
          ),
        );
      }}
    >
      <label>
        هيسيب إيه؟
        <select value={from} onChange={(e) => setFrom(Number(e.target.value))}>
          {sources.map((s, i) => (
            <option key={s.label} value={i}>
              {s.label}
            </option>
          ))}
          <option value={-1}>ولا حاجة، ضيف له وحدة جديدة بس</option>
        </select>
      </label>
      <label>
        هيروح أنهي عمارة؟
        <select
          required
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
            // Someone who already has a role there keeps it unless staff change it.
            setRole(user.places.find((p) => p.id === e.target.value)?.role ?? 'Resident');
          }}
        >
          <option value="">اختار العمارة</option>
          {buildings.map((b) => (
            <option key={b.id} value={b.id}>
              {[b.name, b.area].filter(Boolean).join('، ')}
            </option>
          ))}
        </select>
      </label>
      {loadErr && <p className="error">{loadErr}</p>}
      <label>
        رقم الوحدة الجديدة
        <input maxLength={20} required={role === 'Resident' && !sameBuilding} value={unit} onChange={(e) => setUnit(e.target.value)} />
        {sameBuilding && <small className="muted">سيبها فاضية لو هتغير دوره في العمارة بس.</small>}
      </label>
      <label>
        دوره في العمارة
        <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
      </label>
      <label>
        صفته في الوحدة
        <select value={occupant} onChange={(e) => setOccupant(e.target.value as OccupantType | '')}>
          <option value="">مش محددة</option>
          {(Object.keys(OCCUPANT_LABEL) as OccupantType[]).map((o) => (
            <option key={o} value={o}>
              {OCCUPANT_LABEL[o]}
            </option>
          ))}
        </select>
      </label>
      <p className="muted small">المدفوعات القديمة بتفضل على الوحدة اللي اتسجلت عليها.</p>
      <button className="primary" disabled={busy || !to}>
        {request ? 'تنفيذ النقل' : 'حفظ'}
      </button>
    </form>
  );
}
