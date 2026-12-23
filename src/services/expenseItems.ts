import type { CategoryKey, Transaction, TxMeta } from '../types';

export interface ExpenseItem {
  key: string;
  label: string;
  /** Fixed running cost or variable one, as article 171 of the regulations divides them. */
  kind: 'fixed' | 'variable';
  fund: CategoryKey;
  /** Words that point to this item in the description of an expense saved without one. */
  words: RegExp;
}

/** The order matters: the first item whose words match a description wins. */
export const EXPENSE_ITEMS: ExpenseItem[] = [
  { key: 'compound', label: 'نصيب الكمبوند', kind: 'fixed', fund: 'internal_residents', words: /كمبوند/ },
  { key: 'elevator_repair', label: 'أعطال الأسانسير', kind: 'variable', fund: 'building_obligations', words: /(عطل|اعطال|تصليح|اصلاح|قطع غيار).*(مصعد|مصاعد|اسانسير)/ },
  { key: 'elevator', label: 'صيانة الأسانسير الدورية', kind: 'fixed', fund: 'building_obligations', words: /مصعد|مصاعد|اسانسير/ },
  { key: 'guard', label: 'البواب والحراسة', kind: 'fixed', fund: 'internal_residents', words: /بواب|حارس|حراسه|الامن|غفير/ },
  { key: 'cleaning', label: 'النظافة', kind: 'fixed', fund: 'internal_residents', words: /نظاف|زباله|قمامه/ },
  { key: 'pumps', label: 'صيانة الخزانات والمواتير', kind: 'fixed', fund: 'building_obligations', words: /خزان|موتور|مواتير|طلمب/ },
  { key: 'plumbing', label: 'السباكة والصرف', kind: 'variable', fund: 'building_obligations', words: /سباك|صرف صحي|مواسير|ماسوره|تسريب/ },
  { key: 'electric_works', label: 'أعمال كهرباء وتركيبات', kind: 'variable', fund: 'building_obligations', words: /(تركيب|تصليح|اصلاح|اعمال|لوحه|كشاف|لمب).*(كهرب|اناره|كشاف|مدخل)|لمب|كشاف/ },
  { key: 'electricity', label: 'فاتورة الكهرباء', kind: 'fixed', fund: 'internal_residents', words: /كهرب/ },
  { key: 'water', label: 'فاتورة المياه', kind: 'fixed', fund: 'internal_residents', words: /مياه|فاتوره ميه|المايه/ },
  { key: 'garden', label: 'الجنينة والتشجير', kind: 'fixed', fund: 'internal_residents', words: /جنين|جناين|حديق|حدائق|تشجير|زرع/ },
  { key: 'safety', label: 'الأمان والطفايات', kind: 'fixed', fund: 'building_obligations', words: /طفاي|حريق|كاميرا/ },
  { key: 'admin', label: 'مصاريف إدارية', kind: 'fixed', fund: 'internal_residents', words: /اداري|طباعه|رسوم|عموله|محاسب/ },
  { key: 'structure', label: 'ترميم وتدعيم', kind: 'variable', fund: 'building_obligations', words: /ترميم|تدعيم|عزل|واجهه/ },
  { key: 'painting', label: 'بياض ودهانات', kind: 'variable', fund: 'building_obligations', words: /دهان|بياض|نقاش/ },
  { key: 'improvements', label: 'تحسينات في العمارة', kind: 'variable', fund: 'building_obligations', words: /تحسين|تجديد/ },
];
/** Last in every list: whatever fits none of the items above. */
export const OTHER_ITEM: ExpenseItem = { key: 'other', label: 'مصاريف تانية', kind: 'variable', fund: 'building_obligations', words: /(?!)/ };
export const ALL_ITEMS = [...EXPENSE_ITEMS, OTHER_ITEM];

const byKey = new Map(ALL_ITEMS.map((i) => [i.key, i]));
export const itemInfo = (key: string): ExpenseItem => byKey.get(key) ?? OTHER_ITEM;

/** Same letters whichever way they are typed: أ/إ/آ → ا, ة → ه, ى → ي, no diacritics. */
const plain = (s: string) =>
  s.replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

export function guessItem(description: string): string {
  const text = plain(description);
  return EXPENSE_ITEMS.find((i) => i.words.test(text))?.key ?? OTHER_ITEM.key;
}

/** The item chosen for an expense, or the closest one to its description when none was chosen. */
export function itemOf(tx: Pick<Transaction, 'description'>, meta?: Pick<TxMeta, 'item'>): string {
  return meta?.item && byKey.has(meta.item) ? meta.item : guessItem(tx.description);
}
