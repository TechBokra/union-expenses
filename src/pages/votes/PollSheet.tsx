import { useState, type FormEvent } from 'react';
import { Choice } from '../../components/Choice';
import { Sheet } from '../../components/Sheet';
import { UnitTarget } from '../../components/UnitTarget';
import { useUnits } from '../../hooks';
import { errorText } from '../../lib/errors';
import { useBuildingOps } from '../../services/unionOps';
import { voteCall } from '../../services/votes';
import { useSession } from '../../store/session';

/** Admin: ask the residents a question. */
export function PollSheet({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const buildingId = useSession((s) => s.buildingId);
  const units = useUnits();
  const groups = useBuildingOps(buildingId).unitGroups;
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [days, setDays] = useState<'1' | '3' | '7' | '14'>('3');
  const [secret, setSecret] = useState<'no' | 'yes'>('no');
  const [groupId, setGroupId] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const id = await voteCall('create_poll', {
        p_building: buildingId,
        p_title: title,
        p_details: details,
        p_closes_at: new Date(Date.now() + Number(days) * 86_400_000).toISOString(),
        p_secret: secret === 'yes',
        // The group's units as they are now: a later change of the group doesn't change who votes.
        p_units: groups.find((g) => g.id === groupId)?.unitNumbers ?? null,
      });
      onDone(id!);
    } catch (x) {
      setErr(errorText(x));
      setBusy(false);
    }
  }

  return (
    <Sheet title="اسأل السكان" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <label>
          السؤال
          <input required maxLength={300} placeholder="مثال: نغيّر شركة النظافة؟" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          تفاصيل (اختياري)
          <textarea maxLength={5000} placeholder="التكلفة، السبب، البدائل" value={details} onChange={(e) => setDetails(e.target.value)} />
        </label>
        <Choice label="مفتوح لمدة" value={days} onChange={setDays} options={[{ value: '1', label: 'يوم' }, { value: '3', label: '3 أيام' }, { value: '7', label: 'أسبوع' }, { value: '14', label: 'أسبوعين' }]} />
        <Choice
          label="بعد القفل"
          value={secret}
          onChange={setSecret}
          options={[
            { value: 'no', label: 'علني', hint: 'يظهر مين اختار إيه' },
            { value: 'yes', label: 'سري', hint: 'يظهر العدد بس' },
          ]}
        />
        <UnitTarget label="مين يصوّت" units={units} groups={groups} value={groupId} onChange={setGroupId} />
        <p className="small muted">صوت واحد لكل وحدة. الاستطلاع بيبيّن رأي السكان، ومش بديل عن قرار الجمعية العمومية.</p>
        {err && <p className="error" role="alert">{err}</p>}
        <button type="submit" className="primary large" disabled={busy}>
          {busy ? 'جارٍ النشر...' : 'انشر الاستطلاع'}
        </button>
      </form>
    </Sheet>
  );
}
