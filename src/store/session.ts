import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { appStorage } from '../demo/mode';
import type { OccupantType, Role } from '../types';

/**
 * In the demo the visitor picks a role (demo/roles.ts), which only hides buttons.
 * Otherwise role and building come from the signed-in user's profile, and RLS enforces them on the server.
 */
export interface BuildingRef {
  id: string;
  name: string;
  role: Role;
  unitNumber?: string;
  occupantType?: OccupantType;
  /** Every unit this person has in the building (unitNumber above is the first one). */
  units?: { unitNumber: string; occupantType?: OccupantType }[];
  /** Read-only financial auditor of this building. */
  isAuditor?: boolean;
}

interface SessionState {
  userId: string;
  role: Role;
  isAuditor: boolean;
  buildingId: string;
  name: string;
  buildings: BuildingRef[];
  /** The unit on screen in each building, for people with more than one. */
  unitOf: Record<string, string>;
  setUnit: (buildingId: string, unitNumber: string) => void;
  setProfile: (p: { userId: string; name: string; buildings: BuildingRef[] }) => void;
  switchBuilding: (id: string) => void;
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      userId: '',
      role: 'Resident',
      isAuditor: false,
      buildingId: '',
      name: '',
      buildings: [],
      unitOf: {},
      setUnit: (buildingId, unitNumber) => set((s) => ({ unitOf: { ...s.unitOf, [buildingId]: unitNumber } })),
      setProfile: ({ userId, name, buildings }) =>
        set((s) => {
          const current = buildings.find((b) => b.id === s.buildingId) ?? buildings[0];
          return { userId, name, buildings, buildingId: current?.id ?? '', role: current?.role ?? 'Resident', isAuditor: !!current?.isAuditor };
        }),
      switchBuilding: (id) =>
        set((s) => {
          const b = s.buildings.find((x) => x.id === id);
          return b ? { buildingId: b.id, role: b.role, isAuditor: !!b.isAuditor } : {};
        }),
    }),
    { name: 'union-session', storage: createJSONStorage(appStorage) },
  ),
);

export const useIsAdmin = () => useSession((s) => s.role === 'UnionAdmin');
export const useCanInspectAll = () => useSession((s) => s.role === 'UnionAdmin' || s.isAuditor);

/** The signed-in person's units in the active building, and the one on screen. */
export function useMyUnits() {
  const buildingId = useSession((s) => s.buildingId);
  const me = useSession((s) => s.buildings.find((b) => b.id === s.buildingId));
  const chosen = useSession((s) => s.unitOf[s.buildingId]);
  const units = me?.units ?? (me?.unitNumber ? [{ unitNumber: me.unitNumber, occupantType: me.occupantType }] : []);
  const current = units.find((u) => u.unitNumber === chosen) ?? units[0];
  return { buildingId, units, unit: current?.unitNumber, occupantType: current?.occupantType };
}
