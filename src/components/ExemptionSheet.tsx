import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { ExtendedUnit } from '../hooks';
import { errorText } from '../lib/errors';
import { ALL_ITEMS } from '../services/expenseItems';
import { decideExemption, type DecisionRef } from '../services/decisions';
import { opsSaved, requireOps, saveExemption } from '../services/unionOps';
import { useSession } from '../store/session';
import type { ItemExemption } from '../types';
import { DecisionField } from './DecisionField';
import { Sheet } from './Sheet';
import { UnitChecks } from './UnitChecks';

const LIFT = ['elevator', 'elevator_repair'];

export function ExemptionSheet({ units, exemption, onClose }: { units: ExtendedUnit[]; exemption?: ItemExemption; onClose: () => void }) {
  const buildingId = useSession((s) => s.buildingId);
  const [items, setItems] = useState(exemption?.items ?? LIFT);
  const [picked, setPicked] = useState(exemption?.unitNumbers ?? []);
  const [reason, setReason] = useState(exemption?.reason ?? '');
  const [decision, setDecision] = useState<DecisionRef>();
  // Kept through a second try, so that a refused decision doesn't leave two exemptions.
  const [id] = useState(() => exemption?.id ?? crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!items.length) return setErr('اختار بند واحد على الأقل.');
    if (!picked.length) return setErr('اختار الوحدات المستثناة.');
    if (picked.length === units.length) return setErr('مينفعش تستثني كل الوحدات، لازم حد يدفع البند.');
    setBusy(true);
    setErr('');
    try {
      await requireOps(buildingId);
      saveExemption(buildingId, { id, items, unitNumbers: picked, reason: reason.trim() });
      if (!(await opsSaved(buildingId))) throw new Error('الاستثناء ما اتحفظش. حاول تاني.');
      if (decision) await decideExemption(buildingId, id, decision);
      onClose();
    } catch (x) {
      setErr(errorText(x));
      setBusy(false);
    }
  }

  return (
    <Sheet title={exemption ? 'تعديل الاستثناء' : 'استثناء وحدات من بند'} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <fieldset className="unit-checks">
          <legend>مش هيدفعوا في إيه؟</legend>
          <div className="unit-grid wide">
            {ALL_ITEMS.map((i) => (
              <label key={i.key} className={items.includes(i.key) ? 'on' : ''}>
                <input type="checkbox" checked={items.includes(i.key)} onChange={() => setItems(items.includes(i.key) ? items.filter((k) => k !== i.key) : [...items, i.key])} />
                {i.label}
              </label>
            ))}
          </div>
        </fieldset>
        <UnitChecks units={units} value={picked} onChange={setPicked} />
        <label>
          السبب
          <input maxLength={200} placeholder="مثال: الدور الأرضي مش بيستخدم الأسانسير" value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        {exemption ? (
          exemption.inForce !== false && <p className="muted small">لو غيّرت الوحدات أو البنود، الاستثناء هيقف لحد ما تسجّل قرار جديد من الجمعية.</p>
        ) : (
          <DecisionField value={decision} onChange={setDecision} later="مش هيتطبق لحد القرار" />
        )}
        <p className="muted small">
          القانون بيقسم المصاريف على كل الوحدات بنصيبها من الأرض (<Link to="/law?m=reg-157">مادة 157 من اللائحة</Link>) ومفيهوش نص يعفي الدور الأرضي،
          فالاستثناء مايتطبقش غير بقرار من الجمعية العمومية. وبيتطبق على المطالبات والاشتراكات الجديدة بس، والشهور اللي فاتت زي ما هي.
        </p>
        {err && <p className="error" role="alert">{err}</p>}
        <button className="primary large" disabled={busy}>
          {busy ? 'جارٍ الحفظ...' : 'حفظ الاستثناء'}
        </button>
      </form>
    </Sheet>
  );
}
