import { fmtDay } from '../../lib/dates';
import { useVotes } from '../../services/votes';
import { useSession } from '../../store/session';

export interface AssemblyDecision {
  voteId?: string;
  note: string;
}

/** Which decision of the general assembly allows the work: one voted on here, or one written in the minutes. Polls bind nobody, so they aren't offered. */
export function DecisionPicker({ value, onChange, minutes }: { value: AssemblyDecision; onChange: (v: AssemblyDecision) => void; minutes: string[] }) {
  const passed = useVotes(useSession((s) => s.buildingId))?.votes.filter((v) => v.kind === 'decision' && !v.board && v.status === 'closed' && v.result?.passed) ?? [];
  return (
    <>
      {(passed.length > 0 || value.voteId) && (
        <label>
          أنهي قرار؟
          <select value={value.voteId ?? ''} onChange={(e) => onChange({ voteId: e.target.value || undefined, note: passed.find((v) => v.id === e.target.value)?.title ?? '' })}>
            <option value="">قرار تاني، هكتبه بنفسي</option>
            {value.voteId && !passed.some((v) => v.id === value.voteId) && <option value={value.voteId}>{value.note}</option>}
            {passed.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title}
                {v.closedAt && ` (${fmtDay(v.closedAt)})`}
              </option>
            ))}
          </select>
        </label>
      )}
      {!value.voteId && (
        <label>
          قرار إمتى؟ (التاريخ أو رقم المحضر)
          <input list="job-minutes" required maxLength={400} value={value.note} onChange={(e) => onChange({ note: e.target.value })} />
          <datalist id="job-minutes">
            {minutes.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>
      )}
    </>
  );
}
