import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Choice } from '../../components/Choice';
import { Sheet } from '../../components/Sheet';
import { fmtDay } from '../../lib/dates';
import type { RequestKind } from '../../services/accountRequests';
import {
  deleteUser,
  moveUser,
  NEED_LABEL,
  passwordCode,
  removeMember,
  renameUser,
  sitePlaces,
  STAFF_ACTION_LABEL,
  suspendUser,
  type Place,
  type SiteRequest,
  type SiteUser,
  type UserPlace,
} from '../../services/platform';
import { stepsFromMissing } from '../../services/setup';
import { OCCUPANT_LABEL, ROLE_LABEL, type OccupantType, type Role } from '../../types';
import { errorText } from '../../lib/errors';
import { ask } from '../../services/ask';

export type OpenUser = { user: SiteUser; request?: SiteRequest };
export const placeText = (p: UserPlace) =>
  [p.name, p.units.length ? `وحدة ${p.units.join('، ')}` : '', ROLE_LABEL[p.role], p.occupant ? OCCUPANT_LABEL[p.occupant] : ''].filter(Boolean).join(' · ');


export function useRun(onDone: () => void) {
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
export function UserSheet({ user, request, onClose, onDone }: OpenUser & { onClose: () => void; onDone: () => void }) {
  const blocked = user.state !== 'active';
  const [action, setAction] = useState<RequestKind>(request?.kind ?? 'transfer');
  const [reason, setReason] = useState(request ? request.details.slice(0, 500) || 'بناءً على طلبه' : '');
  const { busy, err, run } = useRun(onDone);
  const name = user.name || user.email;

  return (
    <Sheet title={name} onClose={onClose}>
      <div className="stack">
        {request?.details && <p className="muted">الطلب: {request.details}</p>}
        {!request && <Facts user={user} />}
        {!request && !blocked && <RenameForm user={user} busy={busy} run={run} />}
        {!request && user.places.length > 0 && (
          <ul className="place-list">
            {user.places.map((p) => (
              <li key={p.id}>
                <div>
                  {placeText(p)}
                  <small>انضم {fmtDay(p.joined)}</small>
                  {p.missing.length > 0 && (
                    <small className="warn-text">
                      ناقصها:{' '}
                      {stepsFromMissing(p.missing)
                        .filter((s) => !s.done)
                        .map((s) => s.title)
                        .join('، ')}
                    </small>
                  )}
                </div>
                <div className="actions">
                <Link className="link" to={`/platform?tab=places&b=${p.id}`} onClick={onClose}>
                  {p.missing.length ? 'ساعده في الضبط' : 'افتح العمارة'}
                </Link>
                <button
                  type="button"
                  className="danger"
                  disabled={busy}
                  onClick={() => ask(`تشيل ${name} من ${p.name}؟ المدفوعات المسجلة بتفضل في العمارة.`, () => run(() => removeMember(user.id, p.id)))}
                >
                  شيله منها
                </button>
                </div>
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
                    {STAFF_ACTION_LABEL[l.action]}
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

/** Who this is and what is holding them back. */
function Facts({ user }: { user: SiteUser }) {
  return (
    <div>
      <p style={{ margin: 0 }}>
        <bdi>{user.email}</bdi>
      </p>
      <p className="muted small" style={{ margin: 0 }}>
        سجل {fmtDay(user.created_at)} · {user.last_seen ? `آخر دخول ${fmtDay(user.last_seen)}` : 'لسه مدخلش'}
      </p>
      {user.compounds.length > 0 && <p className="muted small" style={{ margin: 0 }}>مدير كمبوند: {user.compounds.join('، ')}</p>}
      {user.needs.length > 0 ? (
        <p className="warn-text" style={{ margin: '0.35rem 0 0' }}>
          واقف عند: {user.needs.map((n) => NEED_LABEL[n]).join('، ')}
        </p>
      ) : (
        <p className="ok" style={{ margin: '0.35rem 0 0' }}>حسابه مظبوط ومفيش حاجة ناقصة.</p>
      )}
    </div>
  );
}

function RenameForm({ user, busy, run }: { user: SiteUser; busy: boolean; run: (work: () => Promise<unknown>) => void }) {
  const [name, setName] = useState(user.name);
  return (
    <details className="more" open={!user.name}>
      <summary>{user.name ? 'تعديل الاسم' : 'اكتب اسمه'}</summary>
      <form
        className="actions"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => renameUser(user.id, name));
        }}
      >
        <input style={{ flex: 1 }} required maxLength={120} aria-label="الاسم" value={name} onChange={(e) => setName(e.target.value)} />
        <button disabled={busy || !name.trim() || name.trim() === user.name}>حفظ الاسم</button>
      </form>
    </details>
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
