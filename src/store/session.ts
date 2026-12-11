import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { OccupantType, Role } from '../types';
import { SEED_BUILDING_ID } from '../seed';

/**
 * Local mode: no login, the role switcher only hides admin buttons (demo).
 * Supabase mode: role and building come from the signed-in user's profile, and RLS enforces them on the server.
 */
export interface BuildingRef {
  id: string;
  name: string;
  role: Role;
  unitNumber?: string;
  occupantType?: OccupantType;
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
  setRole: (role: Role, asAuditor?: boolean) => void;
  setProfile: (p: { userId: string; name: string; buildings: BuildingRef[] }) => void;
  switchBuilding: (id: string) => void;
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      userId: 'u-admin',
      role: 'UnionAdmin',
      isAuditor: false,
      buildingId: SEED_BUILDING_ID,
      name: '',
      buildings: [],
      setRole: (role, asAuditor = false) =>
        set({
          role,
          isAuditor: asAuditor,
          userId: role === 'UnionAdmin' ? 'u-admin' : role === 'Contractor' ? 'u-contractor' : asAuditor ? 'u-auditor' : 'u-res-1',
        }),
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
    { name: 'union-session' },
  ),
);

export const useIsAdmin = () => useSession((s) => s.role === 'UnionAdmin');
export const useCanInspectAll = () => useSession((s) => s.role === 'UnionAdmin' || s.isAuditor);
