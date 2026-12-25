import { useState, type FormEvent } from 'react';
import type { ExtendedUnit } from '../hooks';
import { errorText } from '../lib/errors';
import { opsSaved, requireOps, saveUnitGroup } from '../services/unionOps';
import { useSession } from '../store/session';
import type { UnitGroup } from '../types';
import { Sheet } from './Sheet';
import { UnitChecks } from './UnitChecks';

export function GroupSheet({ units, group, onClose, onSaved }: { units: ExtendedUnit[]; group?: UnitGroup; onClose: () => void; onSaved?: (id: string) => void }) {
  const buildingId = useSession((s) => s.buildingId);
  const [name, setName] = useState(group?.name ?? '');
  const [picked, setPicked] = useState(group?.unitNumbers ?? []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    // Opened from inside another form.
    e.stopPropagation();
    if (!name.trim()) return setErr('اكتب اسم المجموعة.');
    if (!picked.length) return setErr('اختار وحدة واحدة على الأقل.');
    setBusy(true);
    setErr('');
    const id = group?.id ?? crypto.randomUUID();
    try {
      await requireOps(buildingId);
      saveUnitGroup(buildingId, { id, buildingId, name: name.trim(), unitNumbers: picked });
      if (!(await opsSaved(buildingId))) throw new Error('المجموعة ما اتحفظتش. حاول تاني.');
      onSaved?.(id);
      onClose();
    } catch (x) {
      setErr(errorText(x));
      setBusy(false);
    }
  }

  return (
    <Sheet title={group ? 'تعديل المجموعة' : 'مجموعة جديدة'} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <label>
          اسم المجموعة
          <input required maxLength={60} placeholder="مثال: مشتركين الجراج" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <UnitChecks units={units} value={picked} onChange={setPicked} />
        {err && <p className="error" role="alert">{err}</p>}
        <button className="primary large" disabled={busy}>
          {busy ? 'جارٍ الحفظ...' : 'حفظ المجموعة'}
        </button>
      </form>
    </Sheet>
  );
}
