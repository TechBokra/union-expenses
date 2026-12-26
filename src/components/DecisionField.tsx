import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { fmtDay } from '../lib/dates';
import { localDate } from '../lib/today';
import type { DecisionRef } from '../services/decisions';
import { useBuildingOps } from '../services/unionOps';
import { useVotes } from '../services/votes';
import { useSession } from '../store/session';
import { Choice, type ChoiceOption } from './Choice';
import { Foot, useSave } from './MoneyFields';
import { Sheet } from './Sheet';
import { DateInput } from './DateInput';

type Source = 'vote' | 'paper' | 'later';

/**
 * Which decision of the general assembly stands behind this: a vote held in the app, or one on paper. Polls bind nobody, so they aren't offered.
 * `later`: what happens when there is none yet, where that is allowed. `board`: electing the board.
 */
export function DecisionField({
  value,
  onChange,
  later,
  board = false,
  changedAt,
}: {
  value: DecisionRef | undefined;
  onChange: (v: DecisionRef | undefined) => void;
  later?: string;
  board?: boolean;
  /** When the thing itself was last changed: a vote that opened before that may have been on something else. */
  changedAt?: string;
}) {
  const buildingId = useSession((s) => s.buildingId);
  const minutes = useBuildingOps(buildingId).meetingDecisions;
  const passed = useVotes(buildingId)?.votes.filter((v) => v.kind === 'decision' && v.board === board && v.status === 'closed' && v.result?.passed) ?? [];
  const [picked, setPicked] = useState<Source | null>(null);
  const source = picked ?? (later ? 'later' : passed.length ? 'vote' : 'paper');
  const vote = passed.find((v) => v.id === value?.voteId);

  const options: ChoiceOption<Source>[] = [
    ...(later ? [{ value: 'later' as const, label: 'لسه', hint: later }] : []),
    ...(passed.length ? [{ value: 'vote' as const, label: 'تصويت على التطبيق' }] : []),
    { value: 'paper', label: 'قرار على ورق', hint: 'بتاريخه ومحضره' },
  ];

  return (
    <>
      {options.length > 1 && (
        <Choice
          label={board ? 'المجلس اتنتخب إزاي؟' : 'قرار الجمعية العمومية'}
          value={source}
          options={options}
          onChange={(s) => {
            setPicked(s);
            onChange(undefined);
          }}
        />
      )}
      {source === 'vote' && (
        <label>
          أنهي قرار؟
          <select required value={value?.voteId ?? ''} onChange={(e) => onChange(e.target.value ? { voteId: e.target.value } : undefined)}>
            <option value="">اختار</option>
            {passed.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title}
                {v.closedAt && ` (${fmtDay(v.closedAt)})`}
              </option>
            ))}
          </select>
        </label>
      )}
      {vote && changedAt && (vote.openedAt ?? '') < changedAt && <p className="notice warn">الأرقام دي اتعدلت بعد التصويت. اتأكد إن الجمعية وافقت على نفس الأرقام.</p>}
      {source === 'paper' && (
        <>
          <label>
            {board ? 'يوم الانتخاب' : 'يوم القرار'}
            <DateInput required max={localDate()} value={value?.on ?? ''} onChange={(v) => onChange({ ...value, on: v || undefined })} />
          </label>
          <label>
            {board ? 'رقم المحضر (اختياري)' : 'رقم المحضر أو نص القرار'}
            <input
              list="written-minutes"
              required={!board}
              maxLength={500}
              value={value?.note ?? ''}
              onChange={(e) => {
                const from = minutes.find((m) => m.title === e.target.value);
                onChange({ ...value, note: e.target.value, on: value?.on ?? from?.meetingDate });
              }}
            />
            <datalist id="written-minutes">
              {minutes.map((m) => (
                <option key={m.id} value={m.title} />
              ))}
            </datalist>
          </label>
        </>
      )}
      {source !== 'later' && (
        <p className="muted small">
          استطلاع الرأي مش موافقة. لو لسه مفيش قرار، ادعي الجمعية من <Link to="/votes">صفحة التصويت</Link>.
        </p>
      )}
    </>
  );
}

/** Records the assembly's decision on something that is already saved. */
export function DecisionSheet({
  title,
  children,
  label = 'سجّل القرار',
  onSave,
  onClose,
  ...field
}: {
  title: string;
  children?: ReactNode;
  label?: string;
  onSave: (r: DecisionRef) => Promise<unknown>;
  onClose: () => void;
  board?: boolean;
  changedAt?: string;
}) {
  const [decision, setDecision] = useState<DecisionRef>();
  const { busy, err, save } = useSave(onClose);
  return (
    <Sheet title={title} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save(() => onSave(decision ?? {}));
        }}
      >
        {children}
        <DecisionField value={decision} onChange={setDecision} {...field} />
        <Foot err={err} busy={busy} label={label} />
      </form>
    </Sheet>
  );
}

/** "وافقت الجمعية العمومية يوم ٥ مايو: محضر ٣" */
export const decisionText = (on: string, note?: string) => `وافقت الجمعية العمومية يوم ${fmtDay(on)}${note ? `: ${note}` : ''}`;
