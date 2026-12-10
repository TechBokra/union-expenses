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
}

interface SessionState {
  userId: string;
  role: Role;
  buildingId: string;
  name: string;
  buildings: BuildingRef[];
  setRole: (role: Role) => void;
  setProfile: (p: { userId: string; name: string; buildings: BuildingRef[] }) => void;
  switchBuilding: (id: string) => void;
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      userId: 'u-admin',
      role: 'UnionAdmin',
      buildingId: SEED_BUILDING_ID,
      name: '',
      buildings: [],
      setRole: (role) => set({ role, userId: role === 'UnionAdmin' ? 'u-admin' : 'u-res-1' }),
      setProfile: ({ userId, name, buildings }) =>
        set((s) => {
          const current = buildings.find((b) => b.id === s.buildingId) ?? buildings[0];
          return { userId, name, buildings, buildingId: current?.id ?? '', role: current?.role ?? 'Resident' };
        }),
      switchBuilding: (id) =>
        set((s) => {
          const b = s.buildings.find((x) => x.id === id);
          return b ? { buildingId: b.id, role: b.role } : {};
        }),
    }),
    { name: 'union-session' },
  ),
);

export const useIsAdmin = () => useSession((s) => s.role === 'UnionAdmin');
