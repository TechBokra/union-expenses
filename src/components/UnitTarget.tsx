import { useState } from 'react';
import type { ExtendedUnit } from '../hooks';
import type { UnitGroup } from '../types';
import { num } from '../lib/dates';
import { GroupSheet } from './GroupSheet';

/** Who something is for: everyone ('') or one group of units. A new group can be made on the spot. */
export function UnitTarget({
  units,
  groups,
  value,
  onChange,
  label = 'لمين؟',
}: {
  units: ExtendedUnit[];
  groups: UnitGroup[];
  value: string;
  onChange: (groupId: string) => void;
  label?: string;
}) {
  const [adding, setAdding] = useState(false);
  const chosen = groups.find((g) => g.id === value);
  return (
    <div>
      <label>
        {label}
        <select value={value} onChange={(e) => (e.target.value === '+' ? setAdding(true) : onChange(e.target.value))}>
          <option value="">كل السكان</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name} ({num(g.unitNumbers.length)} وحدة)
            </option>
          ))}
          <option value="+">+ مجموعة جديدة</option>
        </select>
      </label>
      {chosen && <p className="muted small">هيظهر لوحدات {chosen.unitNumbers.join('، ')} والإدارة ومراجع الحسابات بس.</p>}
      {adding && <GroupSheet units={units} onClose={() => setAdding(false)} onSaved={onChange} />}
    </div>
  );
}

/** Marks something that only one group sees. */
export const GroupTag = ({ groups, id }: { groups: UnitGroup[]; id?: string }) =>
  id ? <span className="muted small"> · لـ {groups.find((g) => g.id === id)?.name ?? 'مجموعة'}</span> : null;
