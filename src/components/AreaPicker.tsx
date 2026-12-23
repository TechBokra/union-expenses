import { useState } from 'react';
import { DISTRICTS, districtByName } from '../services/city';

const OTHER = 'other';

/** Neighborhood of the city, or free text for anywhere else. Saves the plain name. */
export function AreaPicker({ value, onChange, disabled }: { value: string; onChange: (area: string) => void; disabled?: boolean }) {
  const [other, setOther] = useState(false);
  const known = districtByName(value);
  const isOther = other || (!!value && !known);
  return (
    <>
      <label>
        الحي
        <select
          disabled={disabled}
          value={isOther ? OTHER : (known?.name ?? '')}
          onChange={(e) => {
            const v = e.target.value;
            setOther(v === OTHER);
            onChange(v === OTHER ? '' : v);
          }}
        >
          <option value="">اختار الحي</option>
          {DISTRICTS.map((d) => (
            <option key={d.n} value={d.name}>
              {d.name}
            </option>
          ))}
          <option value={OTHER}>مكان تاني أو مش في القائمة</option>
        </select>
      </label>
      {isOther && (
        <label>
          اكتب المكان
          <input maxLength={120} disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)} />
        </label>
      )}
    </>
  );
}
