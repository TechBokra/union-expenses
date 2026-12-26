import { useState } from 'react';
import { fmtDay } from '../lib/dates';
import { localDate } from '../lib/today';
import { Foot, useSave } from './MoneyFields';
import { Sheet } from './Sheet';
import { DateInput } from './DateInput';

/** Whether a copy of the minutes went to the local unit, and an admin's button to say so. The app sends nothing itself. */
export function MinutesSent({
  sentOn,
  note,
  earliest,
  isAdmin,
  onSave,
}: {
  sentOn?: string | null;
  note?: string | null;
  /** The day of the meeting. */
  earliest: string;
  isAdmin: boolean;
  onSave: (on: string | null, note: string) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState(localDate());
  const [words, setWords] = useState('');
  const { busy, err, save } = useSave(() => setOpen(false));
  if (!sentOn && !isAdmin) return null;
  return (
    <p className="small minutes-sent">
      {sentOn ? `المحضر اتبعت للوحدة المحلية يوم ${fmtDay(sentOn)}${note ? ` (${note})` : ''}.` : 'المحضر لسه ما اتعلّمش إنه اتبعت للوحدة المحلية.'}{' '}
      {isAdmin && (
        <button
          type="button"
          className="link"
          onClick={() => {
            setOn(sentOn ?? localDate());
            setWords(note ?? '');
            setOpen(true);
          }}
        >
          {sentOn ? 'تعديل' : 'سجّل إنه اتبعت'}
        </button>
      )}
      {open && (
        <Sheet title="إرسال المحضر للوحدة المحلية" onClose={() => setOpen(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void save(() => onSave(on, words));
            }}
          >
            <p className="small muted">التطبيق مش بيبعت حاجة للحي أو جهاز المدينة. دي علامة ليك إنك سلّمت صورة المحضر.</p>
            <label>
              اتبعت يوم
              <DateInput required min={earliest} max={localDate()} value={on} onChange={(v) => setOn(v)} />
            </label>
            <label>
              رقم الوارد أو اسم المستلم (اختياري)
              <input maxLength={200} value={words} onChange={(e) => setWords(e.target.value)} />
            </label>
            <Foot err={err} busy={busy} label="حفظ" />
            {sentOn && (
              <button type="button" className="link danger" disabled={busy} onClick={() => void save(() => onSave(null, ''))}>
                المحضر ما اتبعتش، شيل العلامة
              </button>
            )}
          </form>
        </Sheet>
      )}
    </p>
  );
}
