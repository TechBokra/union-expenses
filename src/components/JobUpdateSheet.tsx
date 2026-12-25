import { useState } from 'react';
import { sendJobUpdate } from '../services/jobs';
import { FilePick } from './Choice';
import { useSave } from './MoneyFields';
import { Sheet } from './Sheet';

export interface UpdateSheetProps {
  job: { id: string; buildingId: string; title: string };
  /** The step this line makes, or none for a note only. */
  status?: 'in_progress' | 'review' | 'resolved';
  title: string;
  hint?: string;
  button: string;
  /** Whether the writer may ask for a price: the provider only. */
  price?: 'shown' | 'folded';
  onSent?: () => void;
  onClose: () => void;
}

/** A note with a picture on a job, for the provider and the admins. */
export function JobUpdateSheet({ job, status, title, hint, button, price, onSent, onClose }: UpdateSheetProps) {
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [photo, setPhoto] = useState<File>();
  const { busy, err, save } = useSave(() => {
    onSent?.();
    onClose();
  });
  const priceField = (
    <label>
      السعر المطلوب بالجنيه (اختياري)
      <input type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
    </label>
  );
  return (
    <Sheet title={title} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save(async () => {
            if (!status && !note.trim() && !amount && !photo) throw new Error('اكتب ملاحظة أو أضف صورة');
            await sendJobUpdate(job, { note, amount: Number(amount) || undefined, status, photo });
          });
        }}
      >
        <p className="muted">
          {job.title}
          {hint && <><br />{hint}</>}
        </p>
        <FilePick label="صوّر الشغل" accept="image/*" fileNames={photo ? [photo.name] : []} onPick={([f]) => setPhoto(f)} />
        <label>
          ملاحظة (اختياري)
          <textarea maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {price === 'shown' && priceField}
        {price === 'folded' && (
          <details className="more">
            <summary>عايز تكتب سعر؟</summary>
            {priceField}
          </details>
        )}
        {err && <p className="error" role="alert">{err}</p>}
        <button className="primary large" disabled={busy}>
          {busy ? 'بيتبعت...' : button}
        </button>
      </form>
    </Sheet>
  );
}
