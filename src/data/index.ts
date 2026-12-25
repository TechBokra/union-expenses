import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type { Api } from './api';
import { supabase } from './supabase';
import { makeSupabaseApi } from './supabaseApi';

/** The demo's code is loaded only when it is used, so the online app stays small. */
const lazyLocalApi = new Proxy({} as Api, {
  get(_t, key: string) {
    if (key === 'mode') return 'local';
    if (key === 'then') return undefined;
    return async (...args: unknown[]) => {
      const { localApi } = await import('./localApi');
      return (localApi as unknown as Record<string, (...a: unknown[]) => unknown>)[key](...args);
    };
  },
});

export const api: Api = supabase ? makeSupabaseApi(supabase) : lazyLocalApi;

/** v goes up after a write (what is on screen is read again); tick when only the building's shared records changed (redraw, no reading). */
const useVersion = create<{ v: number; tick: number }>()(() => ({ v: 0, tick: 0 }));
export const invalidate = () => useVersion.setState((s) => ({ v: s.v + 1 }));
export const redraw = () => useVersion.setState((s) => ({ tick: s.tick + 1 }));

/** While the screen stays open: reads what it shows again every `ms`, and when the user comes back to the tab. */
export function useAutoRefresh(ms: number) {
  useEffect(() => {
    if (!supabase) return;
    const again = () => document.visibilityState === 'visible' && invalidate();
    const timer = window.setInterval(again, ms);
    document.addEventListener('visibilitychange', again);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', again);
    };
  }, [ms]);
}

/** Runs a write, then refreshes every query on screen. */
export async function mutate<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } finally {
    invalidate();
  }
}

/** Runs `fn` on screen open and after every write. For data only one place on the page needs. */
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

/** A page opened this soon after the last read shows what we have without asking the server again. */
const FRESH_MS = 5_000;
interface Entry {
  data?: unknown;
  has: boolean;
  v: number;
  at: number;
  run?: { v: number };
  listeners: Set<() => void>;
}
const shared = new Map<string, Entry>();
const entryOf = (key: string): Entry => {
  let e = shared.get(key);
  if (!e) shared.set(key, (e = { has: false, v: -1, at: 0, listeners: new Set() }));
  return e;
};

/** Reads the key unless a read for the same version is running or has just finished. */
function load(key: string, fn: () => Promise<unknown>, v: number) {
  const e = entryOf(key);
  if (e.run?.v === v || (e.has && e.v === v && Date.now() - e.at < FRESH_MS)) return;
  const run = (e.run = { v });
  fn()
    .then((data) => {
      // A newer read (after a later write), or another account, took over.
      if (e.run !== run) return;
      const same = e.has && JSON.stringify(e.data) === JSON.stringify(data);
      Object.assign(e, { has: true, v, at: Date.now() });
      if (same) return;
      e.data = data;
      e.listeners.forEach((l) => l());
    })
    .catch((err) => console.error(err))
    .finally(() => {
      if (e.run === run) e.run = undefined;
    });
}

/**
 * Like useQuery, but every place asking for the same key shares one read and one answer. The last answer shows at
 * once when a screen is opened again, and is refreshed behind it. The key must hold everything `fn` depends on.
 */
export function useSharedQuery<T>(key: unknown[], fn: () => Promise<T>, initial: T): T {
  const k = JSON.stringify(key);
  const v = useVersion((s) => s.v);
  const [first] = useState(initial);
  const subscribe = useCallback(
    (l: () => void) => {
      const { listeners } = entryOf(k);
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    [k],
  );
  const data = useSyncExternalStore(subscribe, () => entryOf(k).data) as T | undefined;
  useEffect(() => {
    load(k, fn, v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k, v]);
  return data ?? first;
}

/** Whether the key was really read, so an empty answer is told apart from one that never came. */
export const hasAnswer = (key: unknown[]) => !!shared.get(JSON.stringify(key))?.has;

/** Forgets every answer (another account signed in, or the demo changed roles). */
export function clearQueries() {
  for (const e of shared.values()) {
    Object.assign(e, { data: undefined, has: false, v: -1, at: 0, run: undefined });
    e.listeners.forEach((l) => l());
  }
  invalidate();
}

/** Redraws the component when the building's shared records change. For screens that read them while drawing. */
export const useRedraw = () => useVersion((s) => s.tick);
