import type { ExtendedUnit } from '../hooks';
import { num } from '../lib/dates';

/** Picks units by tapping their numbers, or a whole kind at once. */
export function UnitChecks({ units, value, onChange }: { units: ExtendedUnit[]; value: string[]; onChange: (units: string[]) => void }) {
  const on = new Set(value);
  const inOrder = (picked: Set<string>) => units.map((u) => u.unitNumber).filter((n) => picked.has(n));
  const toggle = (n: string) => {
    const next = new Set(on);
    if (!next.delete(n)) next.add(n);
    onChange(inOrder(next));
  };
  const kinds = [
    { label: 'الشقق', units: units.filter((u) => u.unitType === 'apartment') },
    { label: 'المحلات والمكاتب', units: units.filter((u) => u.unitType !== 'apartment') },
    { label: 'المؤجّرة', units: units.filter((u) => u.occupancy === 'rented') },
  ].filter((k) => k.units.length && k.units.length < units.length);
  return (
    <fieldset className="unit-checks">
      <legend>الوحدات ({num(value.length)})</legend>
      <div className="actions">
        {kinds.map((k) => (
          <button key={k.label} type="button" className="link" onClick={() => onChange(inOrder(new Set([...value, ...k.units.map((u) => u.unitNumber)])))}>
            + {k.label}
          </button>
        ))}
        {value.length > 0 && (
          <button type="button" className="link" onClick={() => onChange([])}>
            امسح الاختيار
          </button>
        )}
      </div>
      <div className="unit-grid">
        {units.map((u) => (
          <label key={u.unitNumber} className={on.has(u.unitNumber) ? 'on' : ''}>
            <input type="checkbox" checked={on.has(u.unitNumber)} onChange={() => toggle(u.unitNumber)} />
            {u.unitNumber}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
