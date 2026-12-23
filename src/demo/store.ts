import buildingPhoto from '../assets/images/building_facade_default_1796933964826.jpg';
import { localDate } from '../lib/today';
import { saveUnitMetaMap, setBillingStartMonth } from '../services/arrears';
import { updateBuildingOps } from '../services/unionOps';
import { appStorage } from './mode';
import { buildDemo, type DemoData } from './seed';

const KEY = 'demo-data-v1';
let data: DemoData | null = null;

function read(): DemoData | null {
  try {
    return JSON.parse(appStorage().getItem(KEY) ?? 'null') as DemoData | null;
  } catch {
    return null;
  }
}

function persist() {
  try {
    // Uploaded files stay in memory only: they can be too big for the tab's storage, and their links end with the page.
    const buildings = data?.buildings.map((b) => (b.photoPath?.startsWith('blob:') ? { ...b, photoPath: buildingPhoto } : b));
    appStorage().setItem(KEY, JSON.stringify({ ...data, buildings, attachments: [] }));
  } catch {
    /* storage full or blocked: the demo still works until the page is reloaded */
  }
}

/** Fills the tab with fresh demo data. */
export function resetDemo() {
  const { data: fresh, ops, unitMeta } = buildDemo(localDate());
  data = fresh;
  persist();
  for (const b of fresh.buildings) {
    if (!ops[b.id]) continue;
    updateBuildingOps(b.id, () => ops[b.id]);
    saveUnitMetaMap(b.id, unitMeta[b.id]);
    setBillingStartMonth(b.id, fresh.startMonth);
  }
}

/** Runs before the app is drawn. Data from an earlier month is made again, so "this month" is never empty. */
export function startDemo() {
  data = read();
  if (data?.month !== localDate().slice(0, 7)) resetDemo();
}

export function demoData(): DemoData {
  if (!data) startDemo();
  return data!;
}

/** Changes the demo data and keeps the change for this tab. */
export function changeDemo<T>(change: (d: DemoData) => T): T {
  const result = change(demoData());
  persist();
  return result;
}

export function addDemoNotifications(rows: { buildingId: string; unitNumber?: string; title: string; body: string }[]) {
  const created_at = new Date().toISOString();
  changeDemo((d) => {
    d.notifications.unshift(
      ...rows.map((r) => ({ id: crypto.randomUUID(), building_id: r.buildingId, unit_number: r.unitNumber || null, title: r.title, body: r.body, created_at })),
    );
  });
}
