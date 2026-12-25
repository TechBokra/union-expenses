import { useSession } from '../store/session';
import { useBuildingOps } from '../services/unionOps';
import { PROVIDER_KIND_LABEL } from '../types';

/** Pick one of the building's service providers. Those the building stopped working with show only where already chosen. */
export function ProviderSelect({
  label,
  none,
  value,
  onChange,
}: {
  label: string;
  none: string;
  value?: string;
  onChange: (id: string | undefined, name: string) => void;
}) {
  const ops = useBuildingOps(useSession((s) => s.buildingId));
  const list = ops.serviceContacts.filter((c) => !c.endedOn || c.id === value);
  return (
    <label>
      {label}
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined, list.find((c) => c.id === e.target.value)?.name ?? '')}>
        <option value="">{none}</option>
        {list.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} ({c.specialty || PROVIDER_KIND_LABEL[c.kind]})
          </option>
        ))}
      </select>
    </label>
  );
}
