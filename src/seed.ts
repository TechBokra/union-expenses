import { db } from './db';
import { saveUnitMetaMap } from './services/arrears';
import { seedUnionOpsIfEmpty, setTxMeta } from './services/unionOps';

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
  seedUnionOpsIfEmpty(SEED_BUILDING_ID);
  if ((await db.buildings.count()) > 0) return;
  const now = new Date().toISOString();
  const tx1 = crypto.randomUUID();
  const tx2 = crypto.randomUUID();
  const tx3 = crypto.randomUUID();
  const tx4 = crypto.randomUUID();
  const tx5 = crypto.randomUUID();
  const tx6 = crypto.randomUUID();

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
      { id: 'u-contractor', name: 'شركة النيل للمصاعد', role: 'Contractor', buildingId: SEED_BUILDING_ID },
    ]);
    const base = { buildingId: SEED_BUILDING_ID, createdBy: 'u-admin', createdAt: now };
    await db.transactions.bulkAdd([
      { ...base, id: tx1, categoryId: CAT_BUILDING, type: 'expense', date: `${ym(0)}-03`, description: 'كهرباء السلم', amount: 450, status: 'Paid' },
      { ...base, id: tx2, categoryId: CAT_BUILDING, type: 'expense', date: `${ym(0)}-05`, description: 'صيانة المصعد', amount: 1200, status: 'Unpaid', contractorId: 'u-contractor' },
      { ...base, id: tx3, categoryId: CAT_INTERNAL, type: 'expense', date: `${ym(1)}-28`, description: 'أجر البواب', amount: 2500, status: 'Paid' },
      { ...base, id: tx4, categoryId: CAT_INTERNAL, type: 'income', date: `${ym(0)}-01`, description: 'اشتراك وحدة 1', amount: 300, status: 'Paid', unitNumber: '1' },
      { ...base, id: tx5, categoryId: CAT_BUILDING, type: 'income', date: `${ym(0)}-01`, description: 'مساهمة صيانة وحدة 1', amount: 150, status: 'Paid', unitNumber: '1' },
      { ...base, id: tx6, categoryId: CAT_INTERNAL, type: 'income', date: `${ym(0)}-02`, description: 'اشتراك وحدة 2', amount: 300, status: 'Paid', unitNumber: '2' },
    ]);
    const unitsList = Array.from({ length: 12 }, (_, i) => {
      const areaM2 = [100, 120, 150][i % 3];
      const isShop = i === 10 || i === 11; // last 2 units as commercial shops for demo clarity
      return {
        id: crypto.randomUUID(),
        buildingId: SEED_BUILDING_ID,
        unitNumber: String(i + 1),
        areaM2,
        monthlyFee: isShop ? 150 : areaM2 * 3,
      };
    });
    await db.units.bulkAdd(unitsList);
    saveUnitMetaMap(
      SEED_BUILDING_ID,
      Object.fromEntries(
        unitsList.map((u, i) => {
          const isShop = i === 10 || i === 11;
          return [
            u.unitNumber,
            {
              ownerFee: u.areaM2 * 1.5,
              occupancy: isShop ? 'rented' : i % 4 === 2 ? 'rented' : i === 9 ? 'vacant' : 'owner_occupied',
              unitType: isShop ? 'shop' : 'apartment',
              residencyOpeningArrears: i === 2 ? 300 : 0,
              ownerOpeningArrears: i === 3 ? 450 : 0,
            },
          ];
        }),
      ),
    );
    await db.announcements.add({
      id: crypto.randomUUID(),
      buildingId: SEED_BUILDING_ID,
      title: 'مرحباً بكم في أداة مصروفات الاتحاد',
      body: 'هذه بيانات تجريبية تشمل الشقق والمحلات، الأرصدة الافتتاحية، وإيصالات QR. يمكن تعديلها أو حذفها من الإعدادات.',
      date: now.slice(0, 10),
    });
  });

  const year = new Date().getFullYear();
  setTxMeta(SEED_BUILDING_ID, tx1, { paymentMethod: 'cash', vault: 'cash_drawer' });
  setTxMeta(SEED_BUILDING_ID, tx3, { paymentMethod: 'cash', vault: 'cash_drawer' });
  setTxMeta(SEED_BUILDING_ID, tx4, { paymentMethod: 'instapay', vault: 'bank_instapay', receiptNumber: `REC-${year}-0001`, referenceCode: 'IP-1001' });
  setTxMeta(SEED_BUILDING_ID, tx5, { paymentMethod: 'instapay', vault: 'bank_instapay', receiptNumber: `REC-${year}-0002`, referenceCode: 'IP-1002' });
  setTxMeta(SEED_BUILDING_ID, tx6, { paymentMethod: 'cash', vault: 'cash_drawer', receiptNumber: `REC-${year}-0003` });
}

export async function resetData() {
  await db.delete();
  await db.open();
  await seedIfEmpty();
}
