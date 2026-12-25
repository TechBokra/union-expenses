import buildingPhoto from '../assets/images/building_facade_default_1796933964826.jpg';
import type { AppNotification } from '../hooks';
import { fmtMonth } from '../lib/dates';
import type { UnitMeta } from '../services/arrears';
import type { CompoundExpense, CompoundService } from '../services/compounds';
import { fundPosition, spendingByItem } from '../services/fund';
import { splitShares, type SplitMode } from '../services/split';
import type { BuildingOpsData } from '../services/unionOps';
import type {
  Announcement,
  Attachment,
  Building,
  CategoryKey,
  ExpenseCategory,
  JobUpdate,
  MaintenanceTicket,
  OccupantType,
  PaymentMethod,
  PaymentRequest,
  RecurringExpense,
  ServiceContact,
  Transaction,
  TxMeta,
  Unit,
  VaultTransfer,
  VaultType,
} from '../types';
import { LIFT_DECISION, seedVotes } from './seedVotes';
import type { DemoVotes } from './votes';
import { DEMO_A, DEMO_ADMIN, DEMO_ADMIN_2, DEMO_B, DEMO_CLEANER, DEMO_CONTRACTOR, DEMO_NAME_A, DEMO_NAME_B, RESIDENT_UNIT_A, RESIDENT_UNIT_B } from './roles';

/**
 * Made-up data for the public demo: every person, building and amount is invented, and phone numbers can't be called.
 * Everything is dated from the visitor's own day and worked out from the same records, so all screens agree.
 */
interface DemoCharge {
  id: string;
  expense_id: string;
  building_id: string;
  amount: number;
  paid_at: string | null;
  transaction_id: string | null;
}
export interface DemoData {
  month: string;
  startMonth: string;
  buildings: Building[];
  categories: ExpenseCategory[];
  units: Unit[];
  transactions: Transaction[];
  attachments: Attachment[];
  announcements: Announcement[];
  occupants: { building_id: string; unit: string; type: OccupantType; name: string }[];
  notifications: (AppNotification & { building_id: string; group_id?: string; provider_id?: string })[];
  jobUpdates: JobUpdate[];
  /** Codes made for service providers in the demo. They open nothing. */
  providerCodes: { code: string; providerId: string }[];
  /** When each person last opened the notifications, by building and user. */
  seen: Record<string, string>;
  votes: DemoVotes;
  compound: {
    name: string;
    area: string;
    address: string;
    contact: string;
    default_split: SplitMode;
    services: CompoundService[];
    expenses: CompoundExpense[];
    charges: DemoCharge[];
  };
}

export const DEMO_COMPOUND = 'demo-compound';
const CAT: Record<CategoryKey, string> = { internal_residents: 'cat-internal', building_obligations: 'cat-building' };
/** Looks like a phone number and can't be dialled. */
const NO_PHONE = '010XXXXXXXX';
const MONTHS_BACK = 12;
/** The paper that most made-up decisions point to. */
const MINUTES = 'محضر الجمعية العمومية السنوية';
/** What the building's assembly agreed on for each size of unit, in pounds a month. */
const residentFee = (area: number) => (area < 100 ? 480 : area < 150 ? 1150 : area < 170 ? 1200 : 1450);
const ownerFee = (area: number) => (area < 100 ? 120 : area < 150 ? 280 : area < 170 ? 300 : 350);

const NAMES = [
  'سمير لطفي', 'نادية فؤاد', 'حسام رأفت', 'رانيا شكري', 'وليد زكي', 'هبة صبري', 'منى عادل', 'تامر جلال', 'هالة منير', 'شريف نبيل', 'دينا رمزي', 'عماد حلمي',
  'سلوى كامل', 'باسم فريد', 'ريهام عزت', 'ياسر توفيق', 'غادة ماهر', 'مجدي وهبة', 'إنجي صلاح', 'أشرف بديع', 'لمياء حازم', 'فادي عوني', 'نهى طلعت', 'كريم رشاد',
];
const TENANTS = ['محمود عاطف', 'سارة وجدي', 'عمرو نصر', 'آية حمدي', 'مصطفى علاء'];

interface OneOff {
  /** Months before this one. */
  ago: number;
  day: number;
  text: string;
  item: string;
  amount: number;
  supplier: string;
  fund?: CategoryKey;
  vault?: VaultType;
  unpaid?: boolean;
}
interface Spec {
  id: string;
  name: string;
  areas: number[];
  shops: number;
  opening: { residency: number; building: number; vault: Record<VaultType, number> };
  guard: number;
  cleaning: number;
  elevator: number;
  /** Stairs electricity for each calendar month. */
  electricity: number[];
  water: number;
  /** Units that owe money: how many of the latest months each share is unpaid. */
  late: Record<string, { residency: number; owner: number }>;
  /** Paid half of this month's fee so far. */
  half: string[];
  rented: string[];
  vacant: string[];
  openingDebt: Record<string, number>;
  oneOffs: OneOff[];
  /** A claim on the owners of every unit that isn't left out of the lift. */
  special?: { ago: number; title: string; each: number; unpaid: string[] };
  /** Ground-floor units, which the assembly left out of the lift's costs. */
  noLift: string[];
  /** Units with a place in the garage. */
  garage: string[];
  rent: number;
}

const A: Spec = {
  id: DEMO_A,
  name: DEMO_NAME_A,
  areas: [60, 60, ...Array.from({ length: 22 }, (_, i) => [150, 180, 120, 135][i % 4])],
  shops: 2,
  opening: { residency: 14000, building: 22000, vault: { cash_drawer: 6000, bank_instapay: 18000, emergency_reserve: 12000 } },
  guard: 8000,
  cleaning: 3000,
  elevator: 2400,
  electricity: [1450, 1400, 1450, 1500, 1700, 1950, 2150, 2200, 1950, 1700, 1500, 1450],
  water: 850,
  late: {
    [RESIDENT_UNIT_A]: { residency: 2, owner: 2 },
    12: { residency: 4, owner: 4 },
    10: { residency: 1, owner: 0 },
    16: { residency: 1, owner: 1 },
    19: { residency: 0, owner: 3 },
    21: { residency: 1, owner: 1 },
  },
  half: ['5'],
  rented: ['1', '2', '14', '19', '23'],
  vacant: ['22'],
  openingDebt: { 12: 800 },
  oneOffs: [
    { ago: 11, day: 14, text: 'تسليك صرف البدروم', item: 'plumbing', amount: 1400, supplier: 'فني السباكة', vault: 'cash_drawer' },
    { ago: 10, day: 9, text: 'تغيير لمبات السلم بلمبات ليد', item: 'electric_works', amount: 1850, supplier: 'فني الكهرباء', vault: 'cash_drawer' },
    { ago: 9, day: 20, text: 'إصلاح باب الأسانسير', item: 'elevator_repair', amount: 3200, supplier: 'شركة صيانة المصاعد' },
    { ago: 7, day: 12, text: 'إصلاح تسريب ماسورة المنور', item: 'plumbing', amount: 2600, supplier: 'فني السباكة' },
    { ago: 6, day: 18, text: 'دهان مدخل العمارة', item: 'painting', amount: 9500, supplier: 'مقاول الدهانات' },
    { ago: 5, day: 7, text: 'طباعة أوراق الجمعية العمومية', item: 'admin', amount: 450, supplier: 'مكتبة', fund: 'internal_residents', vault: 'cash_drawer' },
    { ago: 4, day: 22, text: 'تغيير حبال الأسانسير', item: 'elevator_repair', amount: 24200, supplier: 'شركة صيانة المصاعد' },
    { ago: 3, day: 11, text: 'إصلاح لوحة كهرباء السلم', item: 'electric_works', amount: 2100, supplier: 'فني الكهرباء' },
    { ago: 2, day: 16, text: 'تركيب كاميرات للمدخل والجراج', item: 'improvements', amount: 7800, supplier: 'فني الكاميرات' },
    { ago: 1, day: 13, text: 'تغيير محبس خط المياه الرئيسي', item: 'plumbing', amount: 1750, supplier: 'فني السباكة' },
    { ago: 0, day: 8, text: 'تغيير زراير كابينة الأسانسير', item: 'elevator_repair', amount: 1650, supplier: 'شركة صيانة المصاعد', unpaid: true },
  ],
  special: { ago: 4, title: 'تغيير حبال الأسانسير', each: 1100, unpaid: ['4', '12'] },
  noLift: ['1', '2'],
  garage: ['4', '7', '9', '11', '13', '18', '20', '24'],
  rent: 1500,
};

const B: Spec = {
  id: DEMO_B,
  name: DEMO_NAME_B,
  areas: Array.from({ length: 20 }, (_, i) => [135, 160, 145, 150][i % 4]),
  shops: 0,
  opening: { residency: 9000, building: 11000, vault: { cash_drawer: 5000, bank_instapay: 9000, emergency_reserve: 6000 } },
  guard: 8000,
  cleaning: 2500,
  elevator: 1300,
  electricity: [1100, 1050, 1100, 1150, 1300, 1450, 1600, 1650, 1450, 1300, 1150, 1100],
  water: 650,
  late: { 8: { residency: 1, owner: 1 }, 14: { residency: 2, owner: 2 }, 17: { residency: 1, owner: 1 } },
  half: [],
  rented: ['5', '11'],
  vacant: ['20'],
  openingDebt: {},
  oneOffs: [
    { ago: 10, day: 15, text: 'إصلاح عطل الأسانسير', item: 'elevator_repair', amount: 2700, supplier: 'شركة صيانة المصاعد' },
    { ago: 6, day: 10, text: 'عزل السطح', item: 'structure', amount: 14500, supplier: 'مقاول العزل' },
    { ago: 3, day: 19, text: 'تغيير ماسورة صرف', item: 'plumbing', amount: 2200, supplier: 'فني السباكة' },
    { ago: 0, day: 6, text: 'إصلاح موتور المياه', item: 'pumps', amount: 1900, supplier: 'فني المواتير', unpaid: true },
  ],
  noLift: [],
  garage: [],
  rent: 0,
};

const COMPOUND_BUILDINGS = [
  { id: DEMO_A, name: DEMO_NAME_A, unitCount: 24 },
  { id: DEMO_B, name: DEMO_NAME_B, unitCount: 20 },
  { id: 'demo-c', name: 'عمارة الفل (تجريبي)', unitCount: 22 },
  { id: 'demo-d', name: 'عمارة الريحان (تجريبي)', unitCount: 18 },
];
const SERVICES: CompoundService[] = [
  { id: 'demo-s1', name: 'أمن وحراسة', provider: 'شركة الأمن', phone: NO_PHONE, monthly_cost: 24500, notes: '٣ ورديات على البوابتين، ٢٤ ساعة', active: true },
  { id: 'demo-s2', name: 'جناين ومساحات خضراء', provider: 'مسؤول الجناين', phone: NO_PHONE, monthly_cost: 6200, notes: 'ري وقص مرتين في الأسبوع', active: true },
  { id: 'demo-s3', name: 'نظافة الشوارع والممرات', provider: 'شركة النظافة', phone: NO_PHONE, monthly_cost: 5000, notes: 'كل يوم ما عدا الجمعة', active: true },
  { id: 'demo-s4', name: 'بوابات وكاميرات', provider: 'فني البوابات', phone: NO_PHONE, monthly_cost: 2100, notes: 'صيانة شهرية', active: true },
];

const pad = (n: number) => String(n).padStart(2, '0');
const upTo = (n: number, step: number) => Math.ceil(n / step) * step;

export function buildDemo(today: string) {
  const [y, m, d] = today.split('-').map(Number);
  const month = today.slice(0, 7);
  /** The month that was so many months ago. */
  const monthAgo = (ago: number) => {
    const n = y * 12 + m - 1 - ago;
    return `${Math.floor(n / 12)}-${pad((n % 12) + 1)}`;
  };
  /** A day in a past month, or in this one but never after today. */
  const day = (ago: number, dd: number) => `${monthAgo(ago)}-${pad(ago ? dd : Math.min(dd, d))}`;
  const daysAgo = (n: number) => new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
  const shiftDay = (date: string, n: number) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);
  const at = (date: string, minute = 0) => `${date}T${pad(6 + Math.floor(minute / 60))}:${pad(minute % 60)}:00.000Z`;
  const startMonth = monthAgo(MONTHS_BACK);

  /* ---------- The compound ---------- */
  const expenses: CompoundExpense[] = [];
  const charges: DemoCharge[] = [];
  const addCompound = (ago: number, dd: number, description: string, amount: number, split: SplitMode, service_id: string | null = null) => {
    const e: CompoundExpense = { id: `demo-ce${expenses.length + 1}`, service_id, description, date: day(ago, dd), amount, split };
    expenses.push(e);
    const shares = splitShares(amount, COMPOUND_BUILDINGS.map((b) => b.unitCount), split);
    COMPOUND_BUILDINGS.forEach((b, i) => {
      const paid = ago === 0 ? b.id === 'demo-c' : !(ago === 1 && b.id === 'demo-d');
      charges.push({ id: `${e.id}-${b.id}`, expense_id: e.id, building_id: b.id, amount: shares[i], paid_at: paid ? at(day(ago, dd + 3)) : null, transaction_id: null });
    });
  };
  const monthly = SERVICES.reduce((s, x) => s + x.monthly_cost, 0);
  for (let ago = MONTHS_BACK; ago >= 0; ago--) {
    addCompound(ago, 3, `خدمات الكمبوند عن ${fmtMonth(monthAgo(ago))}`, monthly, 'units');
    if (ago === 3) addCompound(ago, 15, 'دهان البوابة الرئيسية', 12600, 'units');
    if (ago === 1) addCompound(ago, 17, 'تغيير كاميرا البوابة', 4000, 'equal', 'demo-s4');
  }

  const built = [A, B].map((s) => buildBuilding(s));

  function buildBuilding(s: Spec) {
    const transactions: Transaction[] = [];
    const txMeta: Record<string, TxMeta> = {};
    type Draft = Omit<TxMeta, 'txId' | 'receiptNumber'> & Pick<Transaction, 'date' | 'type' | 'description' | 'amount'> & {
      fund: CategoryKey;
      unitNumber?: string;
      unpaid?: boolean;
      by?: string;
      /** Runs with the finished record, to link other records to it. */
      then?: (t: Transaction, meta: TxMeta) => void;
    };
    const drafts: Draft[] = [];

    /* Units and who lives in them */
    const unitNo = (i: number) => String(i + 1);
    const units: Unit[] = s.areas.map((areaM2, i) => ({ id: `${s.id}-u${i + 1}`, buildingId: s.id, unitNumber: unitNo(i), areaM2, monthlyFee: residentFee(areaM2) }));
    const liftUnits = units.filter((u) => !s.noLift.includes(u.unitNumber));
    const names = s.id === DEMO_A ? NAMES : [...NAMES].reverse();
    const ownerOf = (u: string) => (s.id === DEMO_B && u === RESIDENT_UNIT_B ? NAMES[Number(RESIDENT_UNIT_A) - 1] : names[Number(u) - 1]);
    const tenantOf = (u: string) => (s.rented.includes(u) ? TENANTS[s.rented.indexOf(u)] : '');
    const unitMeta: Record<string, UnitMeta> = Object.fromEntries(
      units.map((u, i) => [
        u.unitNumber,
        {
          ownerFee: ownerFee(u.areaM2),
          occupancy: s.rented.includes(u.unitNumber) ? 'rented' : s.vacant.includes(u.unitNumber) ? 'vacant' : 'owner_occupied',
          unitType: i < s.shops ? 'shop' : 'apartment',
          residencyOpeningArrears: s.openingDebt[u.unitNumber] ?? 0,
          ownerOpeningArrears: 0,
          ownerName: ownerOf(u.unitNumber),
          tenantName: tenantOf(u.unitNumber),
        } satisfies UnitMeta,
      ]),
    );
    const occupants = units
      .filter((u) => !s.vacant.includes(u.unitNumber))
      .map((u) => ({
        building_id: s.id,
        unit: u.unitNumber,
        type: (tenantOf(u.unitNumber) ? 'tenant' : 'owner') as OccupantType,
        name: tenantOf(u.unitNumber) || ownerOf(u.unitNumber),
      }));

    /* What the units paid */
    const methodOf = (i: number): PaymentMethod => (i % 3 === 0 ? 'cash' : i % 5 === 0 ? 'wallet' : 'instapay');
    const paymentRequests: PaymentRequest[] = [];
    for (let ago = MONTHS_BACK; ago >= 0; ago--) {
      const label = fmtMonth(monthAgo(ago));
      units.forEach((u, i) => {
        const n = u.unitNumber;
        const late = s.late[n] ?? { residency: 0, owner: 0 };
        const half = ago === 0 && s.half.includes(n);
        const method = methodOf(i);
        const pay = {
          type: 'income' as const,
          date: day(ago, 1 + ((i * 7 + ago * 3) % 12)),
          unitNumber: n,
          paymentMethod: method,
          vault: (method === 'cash' ? 'cash_drawer' : 'bank_instapay') as VaultType,
          referenceCode: method === 'cash' ? undefined : `TEST-${ago}${pad(i)}`,
          paidByName: tenantOf(n) || ownerOf(n),
        };
        if (ago >= late.residency) {
          drafts.push({
            ...pay,
            fund: 'internal_residents',
            description: `اشتراك وحدة ${n} عن ${label}`,
            amount: half ? u.monthlyFee / 2 : u.monthlyFee,
            // One of the resident's own transfers that went through, so the whole trip can be seen.
            then:
              s.id === DEMO_A && n === RESIDENT_UNIT_A && ago === 2
                ? (t, meta) =>
                    paymentRequests.push({
                      ...request(n, 'internal_residents', t.amount, t.date, method, monthAgo(2)),
                      status: 'approved',
                      transactionId: t.id,
                      receiptNumber: meta.receiptNumber,
                      reviewedAt: t.createdAt,
                    })
                : undefined,
          });
        }
        if (ago >= late.owner && !half) {
          drafts.push({
            ...pay,
            fund: 'building_obligations',
            description: `مساهمة المالك لوحدة ${n} عن ${label}`,
            amount: ownerFee(u.areaM2),
            paidByName: ownerOf(n),
          });
        }
        if (s.special?.ago === ago && !s.special.unpaid.includes(n) && !s.noLift.includes(n)) {
          drafts.push({ ...pay, date: day(ago, 14 + (i % 6)), fund: 'building_obligations', description: `نصيب وحدة ${n} في ${s.special.title}`, amount: s.special.each, paidByName: ownerOf(n) });
        }
      });
      if (s.rent) {
        drafts.push({ type: 'income', date: day(ago, 5), fund: 'internal_residents', description: `إيجار مكان إعلان على السور عن ${label}`, amount: s.rent, paymentMethod: 'bank_transfer', vault: 'bank_instapay' });
      }
    }
    function request(unit: string, fundKey: CategoryKey, amount: number, date: string, paymentMethod: PaymentMethod, forMonth: string): PaymentRequest {
      return {
        id: `${s.id}-r${paymentRequests.length + 1}`,
        buildingId: s.id,
        unitNumber: unit,
        fundKey,
        amount,
        paymentMethod,
        vault: 'bank_instapay',
        referenceCode: `TEST-R${unit}`,
        month: forMonth,
        notes: '',
        submittedBy: tenantOf(unit) || ownerOf(unit),
        status: 'pending',
        createdAt: at(date),
      };
    }
    const feeOf = (unit: string) => units[Number(unit) - 1].monthlyFee;

    /* Who serves the building */
    const contact = (n: number, c: Omit<ServiceContact, 'id' | 'buildingId' | 'phone'>): ServiceContact => ({ ...c, id: `${s.id}-c${n}`, buildingId: s.id, phone: NO_PHONE });
    const serviceContacts = [
      contact(1, { name: 'شركة صيانة المصاعد', kind: 'maintenance', specialty: 'أسانسير', notes: 'طوارئ ٢٤ ساعة حسب العقد', isEmergency: true, userId: DEMO_CONTRACTOR }),
      contact(5, { name: 'حارس العمارة', kind: 'security', specialty: 'حراسة' }),
      contact(6, { name: 'عامل النظافة', kind: 'cleaning', specialty: 'نضافة السلم والمدخل', userId: s.id === DEMO_A ? DEMO_CLEANER : undefined }),
      contact(2, { name: 'فني السباكة', kind: 'maintenance', specialty: 'سباكة وصرف', notes: 'من ٩ الصبح لـ ٩ بالليل' }),
      contact(3, { name: 'فني الكهرباء', kind: 'maintenance', specialty: 'كهرباء وإنارة' }),
      contact(4, { name: 'فني المواتير', kind: 'maintenance', specialty: 'خزانات ومواتير' }),
    ];
    const providerOf = (supplier?: string) => serviceContacts.find((c) => c.name === supplier)?.id;

    /* What the building spent */
    const recurring = (n: number, r: Pick<RecurringExpense, 'name' | 'item' | 'categoryKey' | 'amount' | 'everyMonths' | 'supplier'>): RecurringExpense => ({
      ...r,
      providerId: providerOf(r.supplier),
      id: `${s.id}-rec${n}`,
      buildingId: s.id,
      startMonth,
      active: true,
      createdAt: at(day(MONTHS_BACK, 1)),
    });
    const guard = recurring(1, { name: 'أجر الحارس', item: 'guard', categoryKey: 'internal_residents', amount: s.guard, everyMonths: 1, supplier: 'حارس العمارة' });
    const recurringExpenses = [
      guard,
      recurring(2, { name: 'نظافة السلم والمدخل', item: 'cleaning', categoryKey: 'internal_residents', amount: s.cleaning, everyMonths: 1, supplier: 'عامل النظافة' }),
      recurring(3, { name: 'عقد صيانة الأسانسير', item: 'elevator', categoryKey: 'building_obligations', amount: s.elevator, everyMonths: 1, supplier: 'شركة صيانة المصاعد' }),
      recurring(4, { name: 'غسيل الخزانات وصيانة المواتير', item: 'pumps', categoryKey: 'building_obligations', amount: 900, everyMonths: 3, supplier: 'فني المواتير' }),
      recurring(5, { name: 'مراجعة طفايات الحريق', item: 'safety', categoryKey: 'building_obligations', amount: 1800, everyMonths: 12, supplier: 'فني الطفايات' }),
    ];
    const cashItems = new Set(['guard', 'cleaning', 'pumps']);
    for (let ago = MONTHS_BACK; ago >= 0; ago--) {
      const label = fmtMonth(monthAgo(ago));
      for (const [i, r] of recurringExpenses.entries()) {
        // This month's guard pay is left waiting, so the "due now" list has something in it.
        if ((MONTHS_BACK - ago) % r.everyMonths || (r === guard && ago === 0)) continue;
        const cash = cashItems.has(r.item);
        drafts.push({
          type: 'expense',
          date: day(ago, r === guard ? 28 : 4 + i * 2),
          fund: r.categoryKey,
          description: `${r.name} عن ${label}`,
          amount: r.amount,
          item: r.item,
          supplier: r.supplier,
          recurringId: r.id,
          recurringMonth: monthAgo(ago),
          paymentMethod: cash ? 'cash' : 'bank_transfer',
          vault: cash ? 'cash_drawer' : 'bank_instapay',
        });
      }
      const bill = { type: 'expense' as const, fund: 'internal_residents' as const, paymentMethod: 'bank_transfer' as const, vault: 'bank_instapay' as const };
      drafts.push({ ...bill, date: day(ago, 15), description: `فاتورة كهرباء السلم عن ${label}`, amount: s.electricity[Number(monthAgo(ago).slice(5)) - 1], item: 'electricity', supplier: 'شركة الكهرباء' });
      drafts.push({ ...bill, date: day(ago, 18), description: `فاتورة المياه عن ${label}`, amount: s.water + (ago % 3) * 40, item: 'water', supplier: 'شركة المياه', unpaid: ago === 0 });
    }
    for (const c of charges.filter((x) => x.building_id === s.id && x.paid_at)) {
      const e = expenses.find((x) => x.id === c.expense_id)!;
      drafts.push({
        type: 'expense',
        date: c.paid_at!.slice(0, 10),
        fund: e.description.startsWith('خدمات') ? 'internal_residents' : 'building_obligations',
        description: `نصيب العمارة من الكمبوند: ${e.description}`,
        amount: c.amount,
        item: 'compound',
        supplier: 'إدارة الكمبوند',
        paymentMethod: 'bank_transfer',
        vault: 'bank_instapay',
        then: (t) => (c.transaction_id = t.id),
      });
    }
    const jobs = new Map<string, Transaction>();
    for (const o of s.oneOffs) {
      const vault = o.vault ?? 'bank_instapay';
      drafts.push({
        type: 'expense',
        date: day(o.ago, o.day),
        fund: o.fund ?? 'building_obligations',
        description: o.text,
        amount: o.amount,
        item: o.item,
        supplier: o.supplier,
        paymentMethod: vault === 'cash_drawer' ? 'cash' : 'bank_transfer',
        vault,
        unpaid: o.unpaid,
        by: o.ago % 2 ? DEMO_ADMIN_2 : DEMO_ADMIN,
        then: (t) => jobs.set(o.text, t),
      });
    }

    /* In the order they happened, money in before money out, so receipts are numbered by date */
    drafts.sort((a, b) => a.date.localeCompare(b.date) || b.type.localeCompare(a.type));
    let receiptSeq = 0;
    drafts.forEach((x, i) => {
      const { fund, unpaid, by, then, date, type, description, amount, unitNumber, ...meta } = x;
      const t: Transaction = {
        id: `${s.id}-t${pad(i + 1)}`,
        buildingId: s.id,
        categoryId: CAT[fund],
        type,
        date,
        description,
        amount,
        status: unpaid ? 'Unpaid' : 'Paid',
        unitNumber,
        providerId: type === 'expense' ? providerOf(meta.supplier) : undefined,
        createdBy: by ?? DEMO_ADMIN,
        createdAt: at(date, i % 600),
      };
      transactions.push(t);
      txMeta[t.id] = { ...meta, txId: t.id, ...(type === 'income' ? { receiptNumber: `REC-${date.slice(0, 4)}-${String(++receiptSeq).padStart(4, '0')}` } : {}) };
      then?.(t, txMeta[t.id]);
    });

    /* Money moved between places every month: some to the cash box for wages, some to the reserve */
    const vaultTransfers: VaultTransfer[] = [];
    for (let ago = MONTHS_BACK; ago >= 1; ago--) {
      const move = (n: number, toVault: VaultType, amount: number, note: string) =>
        vaultTransfers.push({ id: `${s.id}-v${ago}-${n}`, buildingId: s.id, fromVault: 'bank_instapay', toVault, amount, note, date: day(ago, 24), createdByName: 'أحمد سامي', createdAt: at(day(ago, 24), n) });
      move(1, 'cash_drawer', 3500, 'سحب كاش لأجور آخر الشهر');
      move(2, 'emergency_reserve', 1000, 'تجنيب احتياطي الطوارئ');
    }
    const financeConfig = {
      residencyOpeningBalance: s.opening.residency,
      buildingOpeningBalance: s.opening.building,
      vaultOpening: s.opening.vault,
      instapayHandle: 'تجربة - ماتحوّلش فلوس',
      vodafoneCashNumber: NO_PHONE,
      bankAccountInfo: 'حساب تجريبي مش حقيقي',
    };
    const cashNow = fundPosition(transactions, txMeta, financeConfig, vaultTransfers).places[0].balance;

    /* This year's plan. The elevator repairs line is set close to its limit on purpose. */
    const thisYear = transactions.filter((t) => t.date.startsWith(`${y}-`));
    const used = Object.fromEntries(spendingByItem(thisYear.map((t) => ({ ...t, status: 'Paid' })), txMeta).map((x) => [x.item, x.amount]));
    const yearly: Record<string, number> = {
      guard: s.guard * 12,
      cleaning: s.cleaning * 12,
      elevator: s.elevator * 12,
      electricity: s.electricity.reduce((a, b) => a + b, 0),
      water: (s.water + 40) * 12,
      pumps: 3600,
      safety: 1800,
      compound: Math.round((monthly * s.areas.length * 12) / COMPOUND_BUILDINGS.reduce((a, b) => a + b.unitCount, 0)),
      plumbing: 4000,
      electric_works: 3500,
      elevator_repair: 3000,
    };
    const lines: Record<string, number> = {};
    for (const item of new Set([...Object.keys(yearly), ...Object.keys(used)])) {
      lines[item] = upTo(Math.max(yearly[item] ?? 0, used[item] ?? 0) * 1.12, 100);
    }
    if (s.id === DEMO_A) lines.elevator_repair = upTo(used.elevator_repair / 0.96, 50);
    const specialThisYear = s.special && monthAgo(s.special.ago).startsWith(String(y));
    const assembly = day(5, 10);

    const by = { buildingId: s.id };
    const ticket = (n: number, t: Pick<MaintenanceTicket, 'category' | 'title' | 'description'> & Partial<MaintenanceTicket>, date: string): MaintenanceTicket => ({
      id: `${s.id}-m${n}`,
      ...by,
      priority: 'normal',
      status: 'new',
      reportedBy: t.unitNumber ? ownerOf(t.unitNumber) : 'أحمد سامي',
      createdAt: at(date),
      updatedAt: at(date),
      ...t,
      providerId: providerOf(t.contractorName),
    });
    /** Allowed by this year's budget, or by last year's assembly until there is one. */
    const allowed: Partial<MaintenanceTicket> = {
      isJob: true,
      ...(assembly.startsWith(String(y)) ? { approval: 'budget' } : { approval: 'decision', approvalNote: `محضر الجمعية العمومية السنوية، ${assembly}` }),
    };
    /** A ticket that was fixed, with the expense it ended in. */
    const fixed = (n: number, job: string, t: Pick<MaintenanceTicket, 'category' | 'title' | 'description'> & Partial<MaintenanceTicket>) => {
      const tx = jobs.get(job)!;
      return { ...ticket(n, { ...allowed, ...t, contractorName: txMeta[tx.id].supplier, estimatedCost: tx.amount, expenseTxId: tx.id, status: 'resolved' }, `${tx.date.slice(0, 8)}${pad(Number(tx.date.slice(8)) - 3)}`), updatedAt: tx.createdAt };
    };
    /** Still open, though its bill may already be recorded: it was reported before that. */
    const buttons = jobs.get('تغيير زراير كابينة الأسانسير');
    const maintenanceTickets =
      s.id === DEMO_A
        ? [
            ticket(1, { category: 'plumbing', priority: 'urgent', title: 'تسريب مياه في منور الدور الرابع', description: 'المياه نازلة على حيطة المنور من إمبارح بالليل.', unitNumber: '18' }, daysAgo(1)),
            ticket(2, { category: 'electricity', title: 'لمبة السلم محروقة في الدور التالت', description: 'السلم ضلمة بين التاني والتالت.', unitNumber: RESIDENT_UNIT_A }, daysAgo(3)),
            ticket(3, { category: 'elevator', title: 'زراير كابينة الأسانسير بتعلّق', description: 'زرار الدور الخامس مش بيستجيب من أول مرة.', unitNumber: '20', ...allowed, status: 'in_progress', contractorName: 'شركة صيانة المصاعد', estimatedCost: 1650 }, buttons ? shiftDay(buttons.date, -2) : daysAgo(6)),
            ticket(8, { ...allowed, approval: 'urgent', approvalNote: undefined, category: 'elevator', priority: 'urgent', title: 'الأسانسير بيقف بين الأدوار', description: 'وقف مرتين النهارده بين التالت والرابع. اتقفل لحد الفحص.', contractorName: 'شركة صيانة المصاعد', dueDate: shiftDay(today, 1) }, daysAgo(0)),
            ticket(9, { isJob: true, category: 'general', priority: 'low', title: 'دهان درابزين السلم', description: 'اقتراح للصيف، يتعرض على الجمعية الجاية.', estimatedCost: 5500 }, daysAgo(12)),
            ticket(10, { ...allowed, category: 'cleaning', title: 'تنضيف السطح من بواقي الدهان', description: 'علب وكرتون جنب خزان المياه.', contractorName: 'عامل النظافة', dueDate: shiftDay(today, 4) }, daysAgo(2)),
            ticket(11, { ...allowed, category: 'cleaning', title: 'تنضيف البدروم', description: 'قبل زيارة فني الطفايات.', contractorName: 'عامل النظافة', status: 'review' }, daysAgo(7)),
            fixed(4, 'تغيير محبس خط المياه الرئيسي', { category: 'plumbing', title: 'محبس المياه الرئيسي مش بيقفل', description: 'محتاج تغيير قبل ما يسرّب.', unitNumber: '1' }),
            fixed(5, 'إصلاح لوحة كهرباء السلم', { category: 'electricity', title: 'المفتاح العمومي للسلم بيفصل', description: 'بيفصل كل يوم المغرب.', unitNumber: '9' }),
            fixed(6, 'تغيير حبال الأسانسير', { approval: 'decision', voteId: 'demo-v5', approvalNote: LIFT_DECISION, category: 'elevator', priority: 'urgent', title: 'حبال الأسانسير محتاجة تغيير', description: 'ظهرت في الفحص الدوري، والأسانسير وقف لحد التغيير.' }),
            fixed(7, 'إصلاح تسريب ماسورة المنور', { approval: 'urgent', approvalNote: undefined, category: 'plumbing', priority: 'urgent', title: 'ماسورة المنور بتسرّب', description: 'رطوبة على حيطة الشقة من ناحية المنور.', unitNumber: '11' }),
          ]
        : [
            ticket(1, { category: 'plumbing', title: 'موتور المياه صوته عالي', description: 'اتصلح ومستني دفع الفاتورة.', ...allowed, status: 'in_progress', contractorName: 'فني المواتير', estimatedCost: 1900 }, daysAgo(5)),
            ticket(3, { ...allowed, category: 'elevator', title: 'تغيير لمبة كابينة الأسانسير', description: 'اللمبة بترعش.', contractorName: 'شركة صيانة المصاعد', dueDate: shiftDay(today, 6) }, daysAgo(1)),
            fixed(2, 'تغيير ماسورة صرف', { category: 'plumbing', title: 'ريحة صرف في المدخل', description: 'ماسورة مكسورة تحت السلم.', unitNumber: '2' }),
          ];

    const update = (n: number, ticketNo: number, date: string, u: Partial<JobUpdate>): JobUpdate => {
      const t = maintenanceTickets.find((x) => x.id === `${s.id}-m${ticketNo}`)!;
      return { id: `${s.id}-j${n}`, ticketId: t.id, providerId: t.providerId, authorName: t.contractorName ?? '', byAdmin: false, note: '', createdAt: at(date, 60 + n), ...u };
    };
    const jobUpdates =
      s.id === DEMO_A
        ? [
            update(1, 3, daysAgo(0), { status: 'in_progress', note: 'فكّينا اللوحة، والزراير محتاجة تتغير كلها.', amount: 1650 }),
            update(2, 3, daysAgo(0), { byAdmin: true, authorName: 'أحمد سامي', note: 'تمام، موافقين على السعر.' }),
            update(3, 11, daysAgo(5), { status: 'in_progress' }),
            update(4, 11, daysAgo(1), { status: 'review', note: 'البدروم اتنضف، والكراتين نزلت.' }),
          ]
        : [];

    const announcements: Announcement[] =
      s.id === DEMO_A
        ? [
            { id: `${s.id}-a1`, ...by, date: daysAgo(2), title: 'قطع المياه يوم الجمعة من ١٠ الصبح لـ ٢ الضهر', body: 'هنغسل الخزانات. ياريت كل شقة تخزّن احتياجها من قبلها بيوم.' },
            { id: `${s.id}-a4`, ...by, date: daysAgo(5), title: 'غسيل الجراج يوم السبت', body: 'ياريت كل واحد يطلّع عربيته من الجراج قبل ٩ الصبح.', groupId: `${s.id}-g1` },
            { id: `${s.id}-a2`, ...by, date: daysAgo(9), title: 'التصويت على لمبات السلم مفتوح', body: 'ادخل على «المحاضر والتصويت» وقول رأيك. صوت واحد لكل وحدة.' },
            { id: `${s.id}-a3`, ...by, date: day(1, 12), title: 'حساب الشهر اللي فات اتقفل', body: 'التقرير موجود في صفحة التقارير، وكل فاتورة متسجلة ببندها.' },
          ]
        : [{ id: `${s.id}-a1`, ...by, date: daysAgo(4), title: 'صيانة موتور المياه خلصت', body: 'لو ضغط المياه لسه ضعيف عندك، ابعت بلاغ من صفحة الصيانة.' }];

    const log = (n: number, date: string, actorName: string, action: string, target: string, details: string) => ({ id: `${s.id}-l${n}`, ...by, actorName, actorRole: 'مدير الاتحاد', action, target, details, createdAt: at(date, 600 - n) });
    const ops: BuildingOpsData = {
      financeConfig,
      txMeta,
      receiptSeq,
      paymentRequests,
      specialAssessments: s.special
        ? [
            {
              id: `${s.id}-sa1`,
              ...by,
              title: s.special.title,
              date: day(s.special.ago, 12),
              totalAmount: s.special.each * liftUnits.length,
              splitMode: 'equal',
              targetScope: 'all',
              item: 'elevator_repair',
              perUnit: Object.fromEntries(liftUnits.map((u) => [u.unitNumber, s.special!.each])),
              createdBy: 'أحمد سامي',
              createdAt: at(day(s.special.ago, 12)),
            },
          ]
        : [],
      unitGroups: s.garage.length ? [{ id: `${s.id}-g1`, ...by, name: 'مشتركين الجراج', unitNumbers: s.garage }] : [],
      itemExemptions: s.noLift.length
        ? [{ id: `${s.id}-x1`, ...by, items: ['elevator', 'elevator_repair'], unitNumbers: s.noLift, reason: 'محلات الدور الأرضي مش بتستخدم الأسانسير', inForce: true, decidedOn: assembly, ...(s.id === DEMO_A ? { voteId: 'demo-v5', decisionNote: LIFT_DECISION } : { decisionNote: MINUTES }) }]
        : [],
      feeHistory: [],
      feeDecisions: [],
      finalAccounts: startMonth < assembly.slice(0, 4) ? [{ id: `${s.id}-fa1`, year: Number(assembly.slice(0, 4)) - 1, decidedOn: assembly, decisionNote: MINUTES }] : [],
      // Made up, like the rest. The term ends in about two months, so its warning can be seen.
      registry: { regNumber: 'رقم تجريبي ١٢٣', regDate: day(33, 12), regOffice: 'الوحدة المحلية (تجريبي)', boardElectedOn: day(34, 10), boardNote: 'محضر الجمعية العمومية التأسيسية' },
      maintenanceTickets,
      serviceContacts,
      boardMembers: [
        { id: `${s.id}-b1`, ...by, name: 'أحمد سامي', title: 'president', sinceDate: `${startMonth}-01` },
        { id: `${s.id}-b5`, ...by, name: ownerOf('2'), title: 'vice_president', unitNumber: '2', sinceDate: `${startMonth}-01` },
        { id: `${s.id}-b2`, ...by, name: ownerOf('4'), title: 'treasurer', unitNumber: '4', sinceDate: `${startMonth}-01` },
        { id: `${s.id}-b3`, ...by, name: ownerOf('13'), title: 'board_member', unitNumber: '13', sinceDate: `${startMonth}-01` },
        { id: `${s.id}-b4`, ...by, name: ownerOf('9'), title: 'auditor', unitNumber: '9', sinceDate: `${startMonth}-01` },
      ],
      meetingDecisions:
        s.id === DEMO_A
          ? [
              {
                id: `${s.id}-d1`,
                ...by,
                title: 'لمبات السلم بحساس حركة',
                meetingDate: daysAgo(9),
                attendeesSummary: 'مجلس الإدارة',
                decisionsText: 'التكلفة التقديرية ٦٬٥٠٠ ج.م من صندوق أصحاب الشقق، والهدف تقليل فاتورة كهرباء السلم.',
                votes: {},
                createdBy: 'أحمد سامي',
                createdAt: at(daysAgo(9)),
              },
              {
                id: `${s.id}-d2`,
                ...by,
                title: 'محضر الجمعية العمومية السنوية',
                meetingDate: assembly,
                attendeesSummary: 'حضور ١٧ وحدة من ٢٤',
                decisionsText: '١. اعتماد حساب السنة.\n٢. تغيير حبال الأسانسير وتوزيع تكلفتها بالتساوي على الشقق، من غير محلات الدور الأرضي.\n٣. تجنيب ١٬٠٠٠ ج.م كل شهر لاحتياطي الطوارئ.',
                votes: {},
                createdBy: 'أحمد سامي',
                createdAt: at(assembly),
                sentOn: shiftDay(assembly, 6),
                sentNote: 'اتسلّم باليد',
              },
            ]
          : [],
      announcementComments:
        s.id === DEMO_A
          ? [
              { id: `${s.id}-n1`, ...by, announcementId: `${s.id}-a1`, authorName: ownerOf('11'), unitNumber: '11', body: 'هل المحلات كمان هتتقطع عنها المياه؟', createdAt: at(daysAgo(2), 60) },
              { id: `${s.id}-n2`, ...by, announcementId: `${s.id}-a1`, authorName: 'أحمد سامي', body: 'أيوه، العمارة كلها.', createdAt: at(daysAgo(2), 90) },
            ]
          : [],
      auditLogs: [
        log(1, daysAgo(2), 'أحمد سامي', 'نشر إعلان للعمارة', announcements[0].title, ''),
        log(2, daysAgo(6), 'أحمد سامي', 'تحديث بلاغ صيانة', maintenanceTickets.find((t) => t.status === 'in_progress')!.title, 'الحالة: in_progress'),
        log(3, day(1, 24), 'أحمد سامي', 'نقل فلوس بين أماكن الصندوق', 'الحساب البنكي ← الاحتياطي', '1000 ج.م'),
        log(4, day(1, 13), ownerOf('4'), 'تسجيل مصروف', s.oneOffs.at(-2)!.text, `${s.oneOffs.at(-2)!.amount} ج.م`),
        log(5, assembly, 'أحمد سامي', 'نشر محضر اجتماع / قرار جمعية', 'محضر الجمعية العمومية السنوية', assembly),
      ],
      vaultTransfers: vaultTransfers.reverse(),
      cashCounts: [{ id: `${s.id}-cc1`, ...by, vault: 'cash_drawer', recorded: cashNow, actual: cashNow, note: 'جرد مع أمين الصندوق', createdByName: 'أحمد سامي', createdAt: at(today) }],
      budgets: [{ id: `${s.id}-bud`, ...by, year: y, lines, otherIncome: s.rent * 12 + (specialThisYear ? s.special!.each * liftUnits.length : 0), changedAt: at(assembly), ...(assembly.startsWith(String(y)) ? { approvedOn: assembly, approvalNote: MINUTES } : {}) }],
      recurringExpenses,
      approvals: Object.fromEntries(
        [...jobs.values()].filter((t) => t.status === 'Paid' && t.createdBy === DEMO_ADMIN).map((t) => [t.id, { approvedName: ownerOf('4'), approvedAt: t.createdAt }]),
      ),
      unitMeta,
      unitPhones: {},
      billingStart: startMonth,
    };
    if (s.id === DEMO_A) {
      paymentRequests.unshift(
        request('16', 'internal_residents', feeOf('16'), daysAgo(1), 'instapay', month),
        { ...request('10', 'internal_residents', feeOf('10'), daysAgo(0), 'wallet', month), id: `${s.id}-r9` },
        { ...request('21', 'internal_residents', feeOf('21') - 100, daysAgo(4), 'instapay', month), id: `${s.id}-r8`, status: 'rejected', rejectionReason: 'المبلغ أقل من الاشتراك', reviewedAt: at(daysAgo(3)) },
      );
    }

    const notify = (n: number, date: string, unit_number: string | null, title: string, body: string) => ({ id: `${s.id}-p${n}`, building_id: s.id, unit_number, title, body, created_at: at(date, 30) });
    const notifications = [
      notify(1, daysAgo(0), null, 'نصيب جديد من الكمبوند', `وصل نصيب العمارة من خدمات الكمبوند عن ${fmtMonth(month)}.`),
      ...(s.id === DEMO_A
        ? [
            notify(2, daysAgo(1), RESIDENT_UNIT_A, 'تذكير بسداد المستحقات', `على وحدتك رقم ${RESIDENT_UNIT_A} اشتراك شهرين. تقدر تدفع وتبعت صورة التحويل من صفحة «وحدتي».`),
            notify(3, daysAgo(3), '21', 'لم يتم اعتماد التحويل', 'المبلغ أقل من الاشتراك. ابعت صورة تحويل جديدة بالمبلغ كله.'),
          ]
        : []),
      ...maintenanceTickets
        .filter((t) => t.status === 'new' && t.providerId)
        .map((t, i) => ({ ...notify(10 + i, t.createdAt.slice(0, 10), null, t.priority === 'urgent' ? 'شغل عاجل ليك' : 'شغل جديد ليك', t.title), provider_id: t.providerId, link: '/' })),
      notify(4, announcements[0].date, null, `إعلان: ${announcements[0].title}`, announcements[0].body),
    ];
    return { spec: s, transactions, units, occupants, announcements, ops, notifications, jobUpdates };
  }

  const data: DemoData = {
    month,
    startMonth,
    buildings: COMPOUND_BUILDINGS.map((b) => ({
      id: b.id,
      name: b.name,
      address: 'عنوان تجريبي، هليوبوليس الجديدة',
      unitCount: b.unitCount,
      adminContact: 'أحمد سامي (اسم تجريبي)',
      area: '',
      searchable: true,
      compoundId: DEMO_COMPOUND,
      photoPath: buildingPhoto,
    })),
    categories: [
      { id: CAT.internal_residents, key: 'internal_residents', name: 'مصروفات داخلية للسكان' },
      { id: CAT.building_obligations, key: 'building_obligations', name: 'مصروفات عامة والتزامات المبنى' },
    ],
    units: built.flatMap((b) => b.units),
    transactions: built.flatMap((b) => b.transactions),
    attachments: [],
    announcements: built.flatMap((b) => b.announcements),
    occupants: built.flatMap((b) => b.occupants),
    notifications: built.flatMap((b) => b.notifications),
    seen: {},
    votes: seedVotes(built[0].units, built[0].ops.unitMeta, day(5, 10)),
    jobUpdates: built.flatMap((b) => b.jobUpdates),
    providerCodes: [],
    compound: { name: 'كمبوند الياسمين (تجريبي)', area: '', address: 'هليوبوليس الجديدة', contact: '', default_split: 'units', services: SERVICES.map((x) => ({ ...x })), expenses: expenses.reverse(), charges },
  };
  return {
    data,
    ops: Object.fromEntries(built.map((b) => [b.spec.id, b.ops])) as Record<string, BuildingOpsData>,
  };
}
