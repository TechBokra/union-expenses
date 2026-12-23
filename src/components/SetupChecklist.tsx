import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '../data';
import { supabase } from '../data/supabase';
import { appStorage } from '../demo/mode';
import { useBuilding, useOccupants, useTransactions, useUnits } from '../hooks';
import { setupSteps } from '../services/setup';
import { useSession } from '../store/session';

/** First-run guide for a new building's admin. Disappears once every step is done, or when dismissed. */
export function SetupChecklist({ onAddIncome }: { onAddIncome: () => void }) {
  const { buildingId } = useSession();
  const building = useBuilding();
  const units = useUnits();
  const occupants = useOccupants();
  const txCount = useTransactions().length;
  const inviteCount = useQuery(
    async () => {
      if (!supabase) return 0;
      const { count } = await supabase.from('invites').select('code', { count: 'exact', head: true }).eq('building_id', buildingId);
      return count ?? 0;
    },
    [buildingId],
    0,
  );
  const key = `setup-hidden-${buildingId}`;
  const [hidden, setHidden] = useState(() => appStorage().getItem(key) === '1');

  const steps = setupSteps({
    hasPhoto: Boolean(building?.photoPath),
    unitsWithArea: units.filter((u) => u.areaM2 > 0).length,
    unitsWithFee: units.filter((u) => u.monthlyFee > 0 || u.ownerFee > 0).length,
    invites: inviteCount,
    members: occupants.length,
    transactions: txCount,
  });
  const done = steps.filter((s) => s.done).length;
  if (hidden || done === steps.length) return null;

  const action = (id: (typeof steps)[number]['id']) => {
    switch (id) {
      case 'photo':
        return <Link to="/building">صفحة العمارة</Link>;
      case 'units':
      case 'fees':
        return <Link to="/building">جدول الوحدات</Link>;
      case 'invite':
        return <Link to="/settings">الإعدادات ← دعوات السكان</Link>;
      case 'first':
        return (
          <button type="button" className="link" onClick={onAddIncome}>
            سجّل أول تحصيل
          </button>
        );
    }
  };

  return (
    <div className="panel inline setup-checklist">
      <div className="section-head" style={{ marginTop: 0 }}>
        <h2 style={{ margin: 0 }}>
          جهّز العمارة · {done} من {steps.length}
        </h2>
        <button
          type="button"
          className="link"
          onClick={() => {
            appStorage().setItem(key, '1');
            setHidden(true);
          }}
        >
          إخفاء
        </button>
      </div>
      <ol>
        {steps.map((s) => (
          <li key={s.id} className={s.done ? 'muted' : ''}>
            <span aria-hidden>{s.done ? '✓' : '○'}</span> <strong>{s.title}</strong>
            {s.hint && <span className="small muted"> · {s.hint}</span>}
            {!s.done && <> · {action(s.id)}</>}
          </li>
        ))}
      </ol>
    </div>
  );
}
