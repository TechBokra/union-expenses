import { useEffect, useState } from 'react';
import { create } from 'zustand';
import type { Api } from './api';
import { supabase } from './supabase';
import { makeSupabaseApi } from './supabaseApi';

/** Local (demo) mode loads IndexedDB code only when it is used, so the online app stays small. */
const SUPABASE_ONLY = new Set(['buildingPhotoUrl', 'uploadBuildingPhoto']);
const lazyLocalApi = new Proxy({} as Api, {
  get(_t, key: string) {
    if (key === 'mode') return 'local';
    if (SUPABASE_ONLY.has(key) || key === 'then') return undefined;
    return async (...args: unknown[]) => {
      const { localApi } = await import('./localApi');
      return (localApi as unknown as Record<string, (...a: unknown[]) => unknown>)[key](...args);
    };
  },
});

export const api: Api = supabase ? makeSupabaseApi(supabase) : lazyLocalApi;

/** Bumped after every write so all open queries refetch. */
const useVersion = create<{ v: number; bump: () => void }>()((set) => ({ v: 0, bump: () => set((s) => ({ v: s.v + 1 })) }));
export const invalidate = () => useVersion.getState().bump();

/** Runs a write, then refreshes every query on screen. */
export async function mutate<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } finally {
    invalidate();
  }
}

export function useQuery<T>(fn: () => Promise<T>, deps: unknown[], initial: T): T {
  const v = useVersion((s) => s.v);
  const [data, setData] = useState<T>(initial);
  useEffect(() => {
    let alive = true;
    fn()
      .then((d) => alive && setData(d))
      .catch((e) => console.error(e));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, ...deps]);
  return data;
}
