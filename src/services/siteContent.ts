import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { supabase } from '../data/supabase';
import type { UnitType } from '../types';
import { normArea, type District, type Housing } from './city';
import { SITE_DEFAULTS, type CityContent, type SiteContent } from './siteDefaults';

export type ContentKey = keyof SiteContent;

/* ---------- Reading saved content: anything missing or malformed falls back to the default ---------- */
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A text that must not be empty. */
const must = (v: unknown, fallback: string) => (typeof v === 'string' && v.trim() ? v.trim() : fallback);
/** A text that may be cleared on purpose. */
const may = (v: unknown, fallback: string) => (typeof v === 'string' ? v.trim() : fallback);
const texts = (v: unknown, fallback: string[]) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim()) : fallback;
const HOUSING: unknown[] = ['villas', 'buildings', 'mixed'] satisfies Housing[];

export const cleaners: { [K in ContentKey]: (v: unknown) => SiteContent[K] } = {
  home(v) {
    const d = SITE_DEFAULTS.home;
    if (!isObj(v)) return d;
    return {
      heroTitle: must(v.heroTitle, d.heroTitle),
      heroText: may(v.heroText, d.heroText),
      cityTitle: must(v.cityTitle, d.cityTitle),
      cityText: may(v.cityText, d.cityText),
      featuresTitle: must(v.featuresTitle, d.featuresTitle),
      features: Array.isArray(v.features)
        ? v.features.filter(isObj).map((f) => ({ title: may(f.title, ''), text: may(f.text, '') })).filter((f) => f.title)
        : d.features,
      stepsTitle: must(v.stepsTitle, d.stepsTitle),
      steps: texts(v.steps, d.steps),
      aboutTitle: must(v.aboutTitle, d.aboutTitle),
      about: may(v.about, d.about),
    };
  },
  policy(v) {
    if (!isObj(v) || !Array.isArray(v.sections)) return SITE_DEFAULTS.policy;
    const sections = v.sections
      .filter(isObj)
      .map((s) => ({ title: may(s.title, ''), items: texts(s.items, []) }))
      .filter((s) => s.title);
    // The policy page must never be blank.
    return sections.length ? { sections } : SITE_DEFAULTS.policy;
  },
  contact(v) {
    const d = SITE_DEFAULTS.contact;
    if (!isObj(v)) return d;
    const url = may(v.creditUrl, d.creditUrl);
    return {
      whatsapp: may(v.whatsapp, d.whatsapp).replace(/\D/g, ''),
      email: may(v.email, d.email),
      tagline: may(v.tagline, d.tagline),
      creditName: may(v.creditName, d.creditName),
      creditUrl: /^https:\/\//i.test(url) ? url : '',
    };
  },
  city(v) {
    const d = SITE_DEFAULTS.city;
    if (!isObj(v)) return d;
    return { districts: Array.isArray(v.districts) ? cleanDistricts(v.districts) : d.districts, compounds: texts(v.compounds, d.compounds) };
  },
  fees(v) {
    const one = (type: UnitType) => {
      const saved = isObj(v) && isObj(v[type]) ? v[type] : {};
      const sum = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0);
      return { residency: sum(saved.residency), owner: sum(saved.owner) };
    };
    return { apartment: one('apartment'), shop: one('shop'), office: one('office') };
  },
};

/** Saved names on top of our outlines. Built-in neighborhoods always stay (hidden at most), added ones follow by number. */
function cleanDistricts(saved: unknown[]): District[] {
  const byN = new Map<number, District>();
  for (const x of saved) {
    if (!isObj(x) || typeof x.n !== 'number' || !Number.isInteger(x.n) || x.n < 1 || byN.has(x.n)) continue;
    const base = SITE_DEFAULTS.city.districts.find((b) => b.n === x.n);
    const name = must(x.name, base?.name ?? '');
    if (!name) continue;
    byN.set(x.n, { n: x.n, name, housing: HOUSING.includes(x.housing) ? (x.housing as Housing) : undefined, shape: base?.shape, hidden: x.hidden === true });
  }
  for (const b of SITE_DEFAULTS.city.districts) if (!byN.has(b.n)) byN.set(b.n, b);
  return [...byN.values()].sort((a, b) => a.n - b.n);
}

/** What stops the city part from being saved, or an empty string. */
export function cityProblem(c: CityContent): string {
  const names = new Set<string>();
  const numbers = new Set<number>();
  for (const d of c.districts) {
    if (!Number.isInteger(d.n) || d.n < 1 || d.n > 999) return 'اكتب رقم صحيح لكل حي.';
    if (!normArea(d.name)) return `اكتب اسم الحي رقم ${d.n}.`;
    if (numbers.has(d.n)) return `رقم الحي ${d.n} متكرر.`;
    if (names.has(normArea(d.name))) return `اسم «${d.name}» متكرر.`;
    numbers.add(d.n);
    names.add(normArea(d.name));
  }
  return '';
}

/** Buildings store their neighborhood by name, so the server has to know which names changed. */
export function districtRenames(before: District[], after: District[]) {
  return after.flatMap((d) => {
    if (d.isNew) return []; // may reuse the number of a removed one
    const old = before.find((b) => b.n === d.n);
    return old && old.name.trim() !== d.name.trim() ? [{ from: old.name.trim(), to: d.name.trim() }] : [];
  });
}

/* ---------- Loading and saving ---------- */
type Rows = { key: string; value: unknown }[];
export function mergeContent(rows: Rows): SiteContent {
  const get = (k: ContentKey) => rows.find((r) => r.key === k)?.value;
  return { home: cleaners.home(get('home')), policy: cleaners.policy(get('policy')), contact: cleaners.contact(get('contact')), city: cleaners.city(get('city')), fees: cleaners.fees(get('fees')) };
}

// The last copy seen on this device, so a returning visitor doesn't watch the original text change.
const CACHE_KEY = 'site-content-v1';
function cached(): SiteContent {
  try {
    const rows = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '[]');
    return mergeContent(Array.isArray(rows) ? rows.filter(isObj) as Rows : []);
  } catch {
    return SITE_DEFAULTS;
  }
}
function keep(rows: Rows) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(rows));
  } catch {
    /* private mode or full storage: only the cache is lost */
  }
}
const useStore = create<SiteContent>(() => (supabase ? cached() : SITE_DEFAULTS));

/** Fresh copy from the server; also refreshes every open page. Throws when it can't be read. */
export async function fetchContent(): Promise<SiteContent> {
  if (!supabase) return SITE_DEFAULTS;
  const { data, error } = await supabase.from('site_content').select('key, value');
  if (error) throw new Error(error.message);
  const content = mergeContent((data ?? []) as Rows);
  useStore.setState(content);
  keep((data ?? []) as Rows);
  return content;
}

/** Mount once. When the server can't be reached the pages keep the cached or original text. */
export function ContentSync() {
  useEffect(() => {
    fetchContent().catch(() => {});
  }, []);
  return null;
}

export const useContent = <K extends ContentKey>(key: K) => useStore((s) => s[key]);
/** Neighborhoods and compounds as visitors see them (without the hidden ones). */
export function useCity(): CityContent {
  const city = useContent('city');
  return useMemo(() => ({ ...city, districts: city.districts.filter((d) => !d.hidden) }), [city]);
}

/** Staff: saves one part, or brings the original back with null. `before` is what the editor started from. */
export async function saveContent<K extends ContentKey>(key: K, value: SiteContent[K] | null, before: SiteContent[K]): Promise<SiteContent[K]> {
  let sent: unknown = value;
  let renames: { from: string; to: string }[] = [];
  if (key === 'city') {
    const next = (value ?? SITE_DEFAULTS.city) as CityContent;
    renames = districtRenames((before as CityContent).districts, next.districts);
    // Outlines belong to the app, not to the saved copy.
    if (value) sent = { ...next, districts: next.districts.map(({ n, name, housing, hidden }) => ({ n, name: name.trim(), housing, hidden })) };
  }
  const { error } = await supabase!.rpc('save_site_content', { p_key: key, p_value: sent, p_renames: renames });
  if (error) throw new Error(error.message);
  // Built here, not read back: a failed read after a good save would look like a failed save,
  // and saving again would repeat the renames.
  const now = cleaners[key](sent) as SiteContent[K];
  useStore.setState({ [key]: now } as Partial<SiteContent>);
  keep((Object.entries(useStore.getState()) as [ContentKey, unknown][]).map(([k, v]) => ({ key: k, value: v })));
  return now;
}
