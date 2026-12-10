import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Role } from '../types';
import { SEED_BUILDING_ID } from '../seed';

/**
 * Local mode: no login, the role switcher only hides admin buttons (demo).
 * Supabase mode: role and building come from the signed-in user's profile, and RLS enforces them on the server.
 */
interface SessionState {
  userId: string;
  role: Role;
  buildingId: string;
  name: string;
  setRole: (role: Role) => void;
  setProfile: (p: { userId: string; role: Role; buildingId: string; name: string }) => void;
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      userId: 'u-admin',
      role: 'UnionAdmin',
      buildingId: SEED_BUILDING_ID,
      name: '',
      setRole: (role) => set({ role, userId: role === 'UnionAdmin' ? 'u-admin' : 'u-res-1' }),
      setProfile: (p) => set(p),
    }),
    { name: 'union-session' },
  ),
);

export const useIsAdmin = () => useSession((s) => s.role === 'UnionAdmin');
