import { invalidate } from '../../data';
import { num } from '../../lib/dates';
import { useProviderHome, type ProviderHome } from '../../services/jobs';
import { useSession } from '../../store/session';

/** The provider's work in all their buildings (null until known), and in the one on screen. */
export function useMyWork() {
  const buildingId = useSession((s) => s.buildingId);
  const all = useProviderHome();
  return { all, here: all?.find((h) => h.buildingId === buildingId) };
}

/** For someone who serves several buildings: one tap moves between them, with how many jobs wait in each. */
export function BuildingPills({ all }: { all: ProviderHome[] }) {
  const { buildings, buildingId, switchBuilding } = useSession();
  const mine = buildings.filter((b) => b.role === 'Contractor');
  if (mine.length < 2) return null;
  const waiting = (id: string) => all.find((h) => h.buildingId === id)?.jobs.filter((j) => j.status === 'new' || j.status === 'in_progress').length ?? 0;
  return (
    <div className="chips provider-buildings">
      {mine.map((b) => (
        <button
          key={b.id}
          type="button"
          className={b.id === buildingId ? 'on' : ''}
          aria-pressed={b.id === buildingId}
          onClick={() => {
            switchBuilding(b.id);
            invalidate();
          }}
        >
          {b.name}
          {waiting(b.id) > 0 && ` (${num(waiting(b.id))})`}
        </button>
      ))}
    </div>
  );
}
