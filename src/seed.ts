import { db } from './db';
import { saveUnitMetaMap } from './services/arrears';

export const SEED_BUILDING_ID = 'b-1';
export const CAT_INTERNAL = 'cat-internal';
export const CAT_BUILDING = 'cat-building';

const today = new Date();
const ym = (offset: number) => {
  const d = new Date(today.getFullYear(), today.getMonth() - offset, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** Writes demo data the first time the app opens (empty database). */
export async function seedIfEmpty() {
  if ((await db.buildings.count()) > 0) return;
  const now = new Date().toISOString();
  await db.transaction('rw', [db.buildings, db.categories, db.users, db.transactions, db.announcements, db.units], async () => {
    await db.buildings.add({
      id: SEED_BUILDING_ID,
      name: 'عمارة النموذج',
      address: 'عنوان تجريبي، القاهرة',
      unitCount: 12,
      adminContact: 'رئيس الاتحاد - 01000000000',
    });
    await db.categories.bulkAdd([
      { id: CAT_INTERNAL, key: 'internal_residents', name: 'مصروفات داخلية للسكان' },
      { id: CAT_BUILDING, key: 'building_obligations', name: 'مصروفات عامة والتزامات المبنى' },
    ]);
    await db.users.bulkAdd([
      { id: 'u-admin', name: 'مدير الاتحاد', role: 'UnionAdmin', buildingId: SEED_BUILDING_ID },
      { id: 'u-res-1', name: 'ساكن شقة 1', role: 'Resident', buildingId: SEED_BUILDING_ID },
      { id: 'u-res-2', name: 'ساكن شقة 2', role: 'Resident', buildingId: SEED_BUILDING_ID },
    ]);
    const base = { buildingId: SEED_BUILDING_ID, createdBy: 'u-admin', createdAt: now };
    await db.transactions.bulkAdd([
      { ...base, id: crypto.randomUUID(), categoryId: CAT_BUILDING, type: 'expense', date: `${ym(0)}-03`, description: 'كهرباء السلم', amount: 450, status: 'Paid' },
      { ...base, id: crypto.randomUUID(), categoryId: CAT_BUILDING, type: 'expense', date: `${ym(0)}-05`, description: 'صيانة المصعد', amount: 1200, status: 'Unpaid' },
      { ...base, id: crypto.randomUUID(), categoryId: CAT_INTERNAL, type: 'expense', date: `${ym(1)}-28`, description: 'أجر البواب', amount: 2500, status: 'Paid' },
      { ...base, id: crypto.randomUUID(), categoryId: CAT_INTERNAL, type: 'income', date: `${ym(0)}-01`, description: 'اشتراك شقة 1', amount: 300, status: 'Paid', unitNumber: '1' },
      { ...base, id: crypto.randomUUID(), categoryId: CAT_BUILDING, type: 'income', date: `${ym(0)}-01`, description: 'مساهمة صيانة شقة 1', amount: 150, status: 'Paid', unitNumber: '1' },
      { ...base, id: crypto.randomUUID(), categoryId: CAT_INTERNAL, type: 'income', date: `${ym(0)}-02`, description: 'اشتراك شقة 2', amount: 300, status: 'Paid', unitNumber: '2' },
    ]);
    // demo areas: 100–150 m², residency fee 3 EGP/m², owner building fund 1.5 EGP/m²
    const unitsList = Array.from({ length: 12 }, (_, i) => {
      const areaM2 = [100, 120, 150][i % 3];
      return { id: crypto.randomUUID(), buildingId: SEED_BUILDING_ID, unitNumber: String(i + 1), areaM2, monthlyFee: areaM2 * 3 };
    });
    await db.units.bulkAdd(unitsList);
    saveUnitMetaMap(
      SEED_BUILDING_ID,
      Object.fromEntries(
        unitsList.map((u, i) => [
          u.unitNumber,
          {
            ownerFee: u.areaM2 * 1.5,
            occupancy: i % 4 === 2 ? 'rented' : i === 11 ? 'vacant' : 'owner_occupied',
          },
        ]),
      ),
    );
    await db.announcements.add({
      id: crypto.randomUUID(),
      buildingId: SEED_BUILDING_ID,
      title: 'مرحباً بكم في أداة مصروفات الاتحاد',
      body: 'هذه بيانات تجريبية. يمكن لمدير الاتحاد حذفها من الإعدادات.',
      date: now.slice(0, 10),
    });
  });
}

export async function resetData() {
  await db.delete();
  await db.open();
  await seedIfEmpty();
}
