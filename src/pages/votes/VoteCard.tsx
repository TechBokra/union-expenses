import { useState } from 'react';
import { Link } from 'react-router-dom';
import { num } from '../../lib/dates';
import { errorText } from '../../lib/errors';
import { CHOICES, choiceLabel, fmtWhen, myVotingUnits, share, voteCall, type BuildingVotes, type VoteChoice, type VoteItem, type VoteResult } from '../../services/votes';
import { useCanInspectAll, useIsAdmin } from '../../store/session';
import { ask } from '../../services/ask';

/** One vote: the question, the buttons for each of the person's units, and the result once it is closed. */
export function VoteCard({ vote: v, data, focused }: { vote: VoteItem; data: BuildingVotes; focused?: boolean }) {
  const isAdmin = useIsAdmin();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const decision = v.kind === 'decision';
  const mine = myVotingUnits(data, v);
  const a = decision ? data.assemblies.find((x) => x.id === v.assemblyId) : undefined;
  const voted = v.ballots.length;
  const outOf = decision ? (a?.units.filter((u) => u.attendance === 'present' || u.attendance === 'proxy').length ?? 0) : v.units?.length;

  async function run(fn: () => Promise<unknown>) {
    setErr('');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const close = () => {
    const text = decision ? 'تقفل التصويت وتطلّع النتيجة؟ بعد القفل مفيش حاجة بتتغير.' : 'تقفل الاستطلاع دلوقتي؟ بعد القفل مفيش حاجة بتتغير.';
    void ask(text, () => run(() => voteCall('close_vote', { p_vote: v.id })));
  };
  const cancel = () => ask(`تلغي «${v.title}» من غير نتيجة؟`, () => run(() => voteCall('cancel_vote', { p_vote: v.id })));

  return (
    <article className={`panel vote ${focused ? 'focused' : ''}`} id={`vote-${v.id}`}>
      <p className="vote-kind">
        <span className={`vote-badge ${v.kind}`}>{decision ? 'قرار جمعية عمومية' : 'استطلاع رأي'}</span>
        {v.secret && <span className="vote-badge">سري</span>}
        {v.late && <span className="vote-badge">بند مستجد</span>}
        {v.units && <span className="vote-badge">{num(v.units.length)} وحدات بس</span>}
        {v.status === 'cancelled' && <span className="vote-badge">اتلغى</span>}
      </p>
      <h3>{v.title}</h3>
      {v.details && <p style={{ whiteSpace: 'pre-line' }}>{v.details}</p>}

      {v.status === 'open' && (
        <>
          <p className="small muted">
            {num(voted)} {outOf ? `من ${num(outOf)} ` : ''}وحدة صوّتت{v.closesAt && <> · بيقفل {fmtWhen(v.closesAt)}</>} · النتيجة بتظهر بعد القفل
          </p>
          {mine.map((unit) => (
            <Ballot key={unit} vote={v} unit={unit} many={mine.length > 1} owes={decision && data.owing.includes(unit)} busy={busy} onPick={(c) => run(() => voteCall('cast_vote', { p_vote: v.id, p_unit: unit, p_choice: c }))} />
          ))}
          {!mine.length && !isAdmin && (
            <p className="small muted">
              {decision ? 'التصويت للأعضاء الحاضرين في الاجتماع أو اللي موكّلين عضو حاضر. لو حضرت، خلّي الإدارة تسجّل حضورك.' : 'التصويت لوحدتك بيتم من حساب الشخص اللي ساكن فيها.'}
            </p>
          )}
        </>
      )}

      {v.status === 'closed' && v.result && <Result v={v} r={v.result} />}

      {err && <p className="error" role="alert">{err}</p>}
      {isAdmin && v.status === 'open' && (
        <div className="actions" style={{ marginTop: '0.9rem' }}>
          <button type="button" className={decision ? 'primary' : ''} disabled={busy} onClick={close}>
            اقفل وطلّع النتيجة
          </button>
          <button type="button" className="link danger" disabled={busy} onClick={cancel}>
            إلغاء التصويت
          </button>
        </div>
      )}
    </article>
  );
}

function Ballot({ vote: v, unit, many, owes, busy, onPick }: { vote: VoteItem; unit: string; many: boolean; owes: boolean; busy: boolean; onPick: (c: VoteChoice) => void }) {
  const [picked, setPicked] = useState<VoteChoice | null>(null);
  const cast = v.ballots.find((b) => b.unit === unit);
  if (v.secret && cast) return <p className="ok">{many ? `صوت وحدة ${unit} اتسجل` : 'صوتك اتسجل'}. التصويت سري، فماحدش يقدر يشوف اختيارك ولا يغيره.</p>;
  if (v.secret && owes)
    return (
      <p className="error">
        على وحدة {unit} متأخرات، والقانون مابيحسبش صوتها لحد ما تتسدد. <Link to="/law?t=voting">المادة 81</Link>
      </p>
    );
  const shown = picked ?? cast?.choice;
  return (
    <div className="ballot">
      {many && <strong>وحدة {unit}</strong>}
      {owes && (
        <p className="small warn-text">
          على الوحدة متأخرات. لو ماتسددتش قبل قفل التصويت، صوتها مش هيتحسب. <Link to="/law?t=voting">المادة 81</Link>
        </p>
      )}
      <div className="ballot-row" role="group" aria-label={`صوت وحدة ${unit}`}>
        {CHOICES.map(([c, label]) => (
          <button key={c} type="button" className={`${c} ${shown === c ? 'on' : ''}`} aria-pressed={shown === c} disabled={busy} onClick={() => (v.secret ? setPicked(c) : onPick(c))}>
            {label}
          </button>
        ))}
      </div>
      {v.secret ? (
        <button type="button" className="primary large" disabled={busy || !picked} onClick={() => onPick(picked!)}>
          ابعت الصوت نهائي
        </button>
      ) : (
        cast && <p className="small muted">{cast.via === 'hall' ? 'الإدارة سجلته من القاعة.' : 'صوتك اتسجل.'} تقدر تغيّره لحد ما التصويت يقفل.</p>
      )}
    </div>
  );
}

function Result({ v, r }: { v: VoteItem; r: VoteResult }) {
  const inspector = useCanInspectAll();
  const decision = v.kind === 'decision';
  // A decision is measured against everyone present who may vote, so silence shows as the missing part of the bar.
  const cast = CHOICES.reduce((s, [c]) => s + (r.choices[c]?.w ?? 0), 0);
  const whole = decision ? (r.entitledWeight ?? 0) : cast;
  const votedUnits = CHOICES.reduce((s, [c]) => s + (r.choices[c]?.n ?? 0), 0);
  const [yes, no] = [r.choices.yes?.n ?? 0, r.choices.no?.n ?? 0];
  const lateCount = r.late?.length ?? r.lateCount ?? 0;
  return (
    <>
      <p className={`vote-outcome ${decision ? (r.passed ? 'yes' : 'no') : ''}`}>
        {decision ? (r.passed ? 'اتوافق عليه' : 'ماتوافقش عليه') : votedUnits === 0 ? 'ماحدش صوّت' : yes > no ? 'الأغلبية موافقة' : no > yes ? 'الأغلبية مش موافقة' : 'تعادل'}
      </p>
      <dl className="tally">
        {CHOICES.map(([c, label]) => (
          <div key={c}>
            <dt>{label}</dt>
            <dd>
              <span className={`meter vote-${c}`}>
                <i style={{ width: `${share(r.choices[c]?.w ?? 0, whole)}%` }} />
              </span>
              <span className="num">
                {num(share(r.choices[c]?.w ?? 0, whole))}% <small>({num(r.choices[c]?.n ?? 0)} وحدة)</small>
              </span>
            </dd>
          </div>
        ))}
      </dl>
      {decision ? (
        <>
          <p className="small muted">
            حضر أو وكّل {num(r.attending ?? 0)} من {num(r.members)} عضو. النسب بنصيب الوحدات من الأرض، والقرار بيعدي بأكتر من نص نصيب الحاضرين اللي لهم صوت.
            {lateCount > 0 && ` ${num(lateCount)} وحدة صوتها ماتحسبش بسبب المتأخرات${r.late?.length && inspector ? ` (${r.late.join('، ')})` : ''}.`}
          </p>
          {r.basis === 'area' && <p className="small warn-text">نصيب الأرض مش متسجل لكل الوحدات، فالوزن اتحسب بمساحة الوحدة بشكل تقريبي.</p>}
          {r.passed !== r.passedByHeads && <p className="small warn-text">لو اتحسبت صوت لكل وحدة كانت النتيجة هتختلف. راجعوا الأوزان قبل كتابة المحضر.</p>}
        </>
      ) : (
        <p className="small muted">صوّتت {num(votedUnits)} من {num(r.members)} وحدة، صوت لكل وحدة. ده رأي للاسترشاد، مش قرار ملزم.</p>
      )}
      {!v.secret && v.ballots.length > 0 && (
        <details className="more">
          <summary>مين صوّت بإيه</summary>
          {CHOICES.map(([c]) => {
            const list = v.ballots.filter((b) => b.choice === c);
            return list.length ? (
              <p key={c} className="small">
                <strong>{choiceLabel(c)}:</strong> وحدات {list.map((b) => b.unit + (b.via === 'hall' ? ' (من القاعة)' : b.via === 'proxy' ? ' (بتوكيل)' : '')).join('، ')}
              </p>
            ) : null;
          })}
        </details>
      )}
    </>
  );
}
