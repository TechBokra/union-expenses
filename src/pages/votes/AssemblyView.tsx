import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MinutesSent } from '../../components/MinutesSent';
import { Sheet } from '../../components/Sheet';
import { num } from '../../lib/dates';
import { errorText } from '../../lib/errors';
import { localDate } from '../../lib/today';
import { useNow } from '../../lib/useNow';
import { attends, CHOICES, fmtWhen, quorum, share, voteCall, type Assembly, type AssemblyUnit, type BuildingVotes, type VoteItem } from '../../services/votes';
import { DecisionFields, NEW_DECISION } from './AssemblySheet';
import { VoteCard } from './VoteCard';
import { ask } from '../../services/ask';

const STATUS: Record<Assembly['status'], string> = { called: 'الدعوة اتبعتت', open: 'الاجتماع شغال', ended: 'خلص', cancelled: 'اتلغى' };

/** One general assembly: when and where, who is present, the decisions in order, and its papers. */
export function AssemblyView({ assembly: a, data, isAdmin }: { assembly: Assembly; data: BuildingVotes; isAdmin: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [picked, setPicked] = useState('');
  const [adding, setAdding] = useState(false);
  const [ending, setEnding] = useState(false);
  const [notes, setNotes] = useState('');
  const now = useNow();
  const items = data.votes.filter((v) => v.assemblyId === a.id).sort((x, y) => x.createdAt.localeCompare(y.createdAt));
  const voting = items.find((v) => v.status === 'open');
  const q = quorum(a);
  const active = a.status === 'called' || a.status === 'open';
  const today = now >= Date.parse(a.meetsAt) - 2 * 3_600_000;
  const second = now >= Date.parse(a.secondAt);

  async function run(fn: () => Promise<unknown>) {
    setErr('');
    setBusy(true);
    try {
      await fn();
      return true;
    } catch (e) {
      setErr(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="no-print">
        <Link to="/votes">رجوع للتصويت</Link>
      </p>
      <header className="page-head">
        <div>
          <h1>{a.title}</h1>
          <p className="page-head-sub">
            {STATUS[a.status]} · {fmtWhen(a.meetsAt)} · {a.place}
          </p>
        </div>
        <div className="actions">
          <Link className="button" to={`/votes?a=${a.id}&paper=${a.status === 'ended' ? 'minutes' : 'invite'}`}>
            {a.status === 'ended' ? 'المحضر للطباعة' : 'الدعوة للطباعة'}
          </Link>
        </div>
      </header>
      {err && <p className="error" role="alert">{err}</p>}

      <div className="panel inline">
        <p className="attendance-line">
          <strong className="num">
            {num(q.attending)} من {num(q.members)}
          </strong>{' '}
          حضروا أو وكّلوا
          {a.status === 'called' && ` · الاجتماع الأول محتاج ${num(q.needed)} على الأقل`}
          {a.session === 2 && ' · اجتماع تاني، بيصح بأي عدد'}
        </p>
        <span className={`meter ${q.met ? '' : 'near'}`}>
          <i style={{ width: `${share(q.attending, q.members)}%` }} />
        </span>
        {a.status === 'called' && <p className="small muted">لو العدد ماكملش، الاجتماع التاني {fmtWhen(a.secondAt)} وبيصح بأي عدد (مادة 81).</p>}
        {a.agenda && <p style={{ whiteSpace: 'pre-line' }}>{a.agenda}</p>}

        {active && isAdmin && (
          <>
            {today ? (
              <p className="small">{voting ? 'الحضور مقفول طول ما فيه تصويت مفتوح.' : 'دوس على الوحدة عشان تسجّل حضورها أو توكيلها.'}</p>
            ) : (
              <p className="small muted">الحضور بيتسجل يوم الاجتماع. التوكيل المكتوب ممكن يتسجل من دلوقتي.</p>
            )}
            <div className="seats">
              {a.units.map((u) => (
                <button key={u.unit} type="button" className={attends(a, u.unit) ? 'here' : u.attendance} disabled={busy || !!voting} onClick={() => setPicked(u.unit)} title={u.name}>
                  <b>{u.unit}</b>
                  <small>{seatText(u)}</small>
                </button>
              ))}
            </div>
          </>
        )}
        {active && !isAdmin && data.memberUnits.map((unit) => <MyProxy key={unit} a={a} unit={unit} locked={!!voting || busy} onSet={(to) => run(() => voteCall('set_proxy', { p_assembly: a.id, p_unit: unit, p_to: to }))} />)}

        {isAdmin && a.status === 'called' && (
          <div className="actions" style={{ marginTop: '1rem' }}>
            <button type="button" className="primary" disabled={busy || now < Date.parse(a.meetsAt) || (!second && !q.met)} onClick={() => run(() => voteCall('start_assembly', { p_assembly: a.id, p_session: second ? 2 : 1 }))}>
              {second ? 'ابدأ الاجتماع التاني' : 'ابدأ الاجتماع'}
            </button>
            <button type="button" className="link danger" disabled={busy} onClick={() => ask('تلغي الدعوة؟ السكان هيوصلهم إشعار.', () => run(() => voteCall('cancel_assembly', { p_assembly: a.id })))}>
              إلغاء الدعوة
            </button>
          </div>
        )}
      </div>

      <h2>القرارات</h2>
      <div className="stack">
        {items.map((v) => (
          <div key={v.id}>
            <VoteCard vote={v} data={data} />
            {isAdmin && v.status === 'draft' && a.status === 'open' && (
              <div className="actions vote-under">
                <button type="button" className="primary" disabled={busy || !!voting} onClick={() => run(() => voteCall('open_decision', { p_vote: v.id }))}>
                  افتح التصويت
                </button>
                {v.late && <span className="small muted">البند مش في الدعوة. خد موافقة أغلبية الحاضرين على مناقشته الأول (مادة 167).</span>}
              </div>
            )}
            {isAdmin && v.status === 'open' && !v.secret && <HallVotes a={a} v={v} busy={busy} onSet={(unit, c) => run(() => voteCall('record_hall_vote', { p_vote: v.id, p_unit: unit, p_choice: c }))} />}
          </div>
        ))}
        {!items.length && <div className="empty-state"><p>مفيش قرارات في الاجتماع ده.</p></div>}
      </div>

      {isAdmin && active && (
        <div className="actions" style={{ marginTop: '1rem' }}>
          <button type="button" onClick={() => setAdding(true)}>+ بند مستجد</button>
          {a.status === 'open' && (
            <button type="button" disabled={busy || !!voting} onClick={() => setEnding(true)}>
              إنهاء الاجتماع
            </button>
          )}
        </div>
      )}
      {a.notes && (
        <div className="panel inline" style={{ marginTop: '1rem' }}>
          <h3 style={{ marginTop: 0 }}>ملاحظات المحضر</h3>
          <p style={{ whiteSpace: 'pre-line' }}>{a.notes}</p>
        </div>
      )}

      {a.status === 'ended' && (
        <MinutesSent
          sentOn={a.sentOn}
          note={a.sentNote}
          earliest={localDate(new Date(a.startedAt!))}
          isAdmin={isAdmin}
          onSave={(on, note) => voteCall('set_minutes_sent', { p_assembly: a.id, p_on: on, p_note: note })}
        />
      )}

      {picked && (
        <SeatSheet
          a={a}
          unit={a.units.find((u) => u.unit === picked)!}
          today={today}
          onClose={() => setPicked('')}
          onState={async (s) => (await run(() => voteCall('set_attendance', { p_assembly: a.id, p_unit: picked, p_state: s }))) && setPicked('')}
          onProxy={async (to) => (await run(() => voteCall('set_proxy', { p_assembly: a.id, p_unit: picked, p_to: to }))) && setPicked('')}
        />
      )}
      {adding && <AddDecision a={a} onClose={() => setAdding(false)} />}
      {ending && (
        <Sheet title="إنهاء الاجتماع" onClose={() => setEnding(false)}>
          <div className="stack">
            <label>
              ملاحظات للمحضر (اختياري)
              <textarea maxLength={5000} rows={5} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
            <p className="small muted">بعد الإنهاء مفيش حاجة في الاجتماع بتتغير، والقرارات اللي ماتفتحش التصويت عليها بتتلغى.</p>
            <button type="button" className="primary large" disabled={busy} onClick={async () => (await run(() => voteCall('end_assembly', { p_assembly: a.id, p_notes: notes }))) && setEnding(false)}>
              أنهي الاجتماع
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}

const seatText = (u: AssemblyUnit) => (u.attendance === 'present' ? 'حاضر' : u.attendance === 'proxy' ? `موكّل ${u.proxyUnit}` : u.attendance === 'excused' ? 'اعتذر' : 'غايب');

function SeatSheet({ a, unit, today, onClose, onState, onProxy }: { a: Assembly; unit: AssemblyUnit; today: boolean; onClose: () => void; onState: (s: 'none' | 'present' | 'excused') => void; onProxy: (to: string) => void }) {
  const [to, setTo] = useState(unit.proxyUnit ?? '');
  return (
    <Sheet title={`وحدة ${unit.unit}${unit.name ? ` · ${unit.name}` : ''}`} onClose={onClose}>
      <div className="stack">
        <p className="small muted">العضو: {unit.kind === 'owner' ? 'المالك' : 'المستأجر (إيجار قديم)'}</p>
        <div className="actions stretch">
          <button type="button" className="primary" disabled={!today} onClick={() => onState('present')}>حاضر</button>
          <button type="button" onClick={() => onState('excused')}>اعتذر</button>
          <button type="button" onClick={() => onState('none')}>غايب</button>
        </div>
        <label>
          معاه توكيل مكتوب لعضو تاني
          <select value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">اختار العضو الموكَّل</option>
            {a.units.filter((u) => u.unit !== unit.unit).map((u) => (
              <option key={u.unit} value={u.unit}>
                وحدة {u.unit} {u.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" disabled={!to} onClick={() => onProxy(to)}>سجّل التوكيل</button>
        <p className="small muted">التوكيل لعضو في الجمعية بس (مادة 165). احتفظ بالورقة الأصلية، والوحدة هيوصلها إشعار.</p>
      </div>
    </Sheet>
  );
}

function MyProxy({ a, unit, locked, onSet }: { a: Assembly; unit: string; locked: boolean; onSet: (to: string | null) => void }) {
  const me = a.units.find((u) => u.unit === unit);
  if (!me) return null;
  if (me.attendance === 'present') return <p className="ok">حضور وحدة {unit} متسجل.</p>;
  if (me.attendance === 'proxy')
    return (
      <p>
        وحدة {unit} موكّلة وحدة {me.proxyUnit}.{' '}
        <button type="button" className="link" disabled={locked} onClick={() => onSet(null)}>
          الغي التوكيل
        </button>
      </p>
    );
  return (
    <label>
      مش هتقدر تحضر؟ وكّل عضو تاني يصوّت عن وحدة {unit}
      <select value="" disabled={locked} onChange={(e) => {
        const to = e.target.value; // the list goes back to empty while the question is open
        if (to) void ask(`توكّل وحدة ${to} تحضر وتصوّت عن وحدة ${unit}؟`, () => onSet(to));
      }}>
        <option value="">اختار العضو</option>
        {a.units.filter((u) => u.unit !== unit).map((u) => (
          <option key={u.unit} value={u.unit}>
            وحدة {u.unit} {u.name}
          </option>
        ))}
      </select>
      <span className="small muted">القانون بيطلب كمان تبلّغ رئيس الاتحاد كتابةً قبل الاجتماع.</span>
    </label>
  );
}

/** For members in the room without the app. Whoever voted by themselves is left out. */
function HallVotes({ a, v, busy, onSet }: { a: Assembly; v: VoteItem; busy: boolean; onSet: (unit: string, c: (typeof CHOICES)[number][0]) => void }) {
  const waiting = a.units.filter((u) => attends(a, u.unit) && !v.ballots.some((b) => b.unit === u.unit && b.via !== 'hall'));
  if (!waiting.length) return null;
  return (
    <details className="more panel vote-under">
      <summary>سجّل أصوات اللي في القاعة ومعهمش التطبيق ({num(waiting.length)})</summary>
      <p className="small muted">كل وحدة بيوصلها إشعار بالصوت اللي اتسجل، وتقدر تغيّره بنفسها قبل القفل.</p>
      <ul className="hall">
        {waiting.map((u) => {
          const cast = v.ballots.find((b) => b.unit === u.unit)?.choice;
          return (
            <li key={u.unit}>
              <span>
                <strong>{u.unit}</strong> {u.name}
              </span>
              <span className="actions">
                {CHOICES.map(([c, label]) => (
                  <button key={c} type="button" className={cast === c ? 'primary' : ''} aria-pressed={cast === c} disabled={busy} onClick={() => onSet(u.unit, c)}>
                    {label}
                  </button>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

function AddDecision({ a, onClose }: { a: Assembly; onClose: () => void }) {
  const [d, setD] = useState({ ...NEW_DECISION });
  const [err, setErr] = useState('');
  return (
    <Sheet title="بند مستجد" onClose={onClose}>
      <div className="stack">
        <p className="small">البند ده مش في الدعوة، فمناقشته محتاجة موافقة أغلبية الحاضرين (مادة 167). هيتعلّم عليه «بند مستجد» في المحضر.</p>
        <DecisionFields value={d} onChange={setD} />
        {err && <p className="error" role="alert">{err}</p>}
        <button
          type="button"
          className="primary large"
          disabled={!d.title.trim()}
          onClick={() =>
            voteCall('add_decision', { p_assembly: a.id, p_title: d.title, p_details: d.details, p_board: d.board, p_secret: d.secret })
              .then(onClose)
              .catch((e) => setErr(errorText(e)))
          }
        >
          ضيف البند
        </button>
      </div>
    </Sheet>
  );
}
