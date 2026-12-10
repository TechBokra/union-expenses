import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Role } from '../types';
import { SEED_BUILDING_ID } from '../seed';

/**
 * Phase 1 has no real login: the role switcher only hides admin buttons.
 * Real access control arrives in phase 2 with Supabase Auth + RLS.
 */
interface SessionState {
  userId: string;
  role: Role;
  buildingId: string;
  setRole: (role: Role) => void;
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      userId: 'u-admin',
      role: 'UnionAdmin',
      buildingId: SEED_BUILDING_ID,
      setRole: (role) => set({ role, userId: role === 'UnionAdmin' ? 'u-admin' : 'u-res-1' }),
    }),
    { name: 'union-session' },
  ),
);

export const useIsAdmin = () => useSession((s) => s.role === 'UnionAdmin');
