import { invalidate } from '../data';
import { useFilters } from '../store/filters';
import { useMyUnits, useSession } from '../store/session';
import { OCCUPANT_LABEL } from '../types';

/** Someone with more than one unit picks which one the page shows, across all their buildings. */
export function UnitPicker() {
  const { buildings, buildingId, setUnit, switchBuilding } = useSession();
  const { unit } = useMyUnits();
  const clear = useFilters((s) => s.clear);
  const all = buildings.flatMap((b) => (b.units ?? []).map((u) => ({ ...u, buildingId: b.id, building: b.name })));
  if (all.length < 2) return null;
  const manyBuildings = new Set(all.map((u) => u.buildingId)).size > 1;

  function pick(u: (typeof all)[number]) {
    setUnit(u.buildingId, u.unitNumber);
    if (u.buildingId !== buildingId) {
      switchBuilding(u.buildingId);
      clear();
      invalidate();
    }
  }

  return (
    <div className="unit-picker no-print" role="group" aria-label="وحداتي" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', marginBottom: '1rem' }}>
      <strong className="small">وحداتي ({all.length}):</strong>
      {all.map((u) => {
        const active = u.buildingId === buildingId && u.unitNumber === unit;
        return (
          <button key={`${u.buildingId}:${u.unitNumber}`} type="button" className={active ? 'primary' : ''} aria-pressed={active} onClick={() => pick(u)}>
            {manyBuildings && `${u.building} · `}وحدة {u.unitNumber}
            {u.occupantType && ` (${OCCUPANT_LABEL[u.occupantType]})`}
          </button>
        );
      })}
    </div>
  );
}
