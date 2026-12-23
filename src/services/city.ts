/**
 * New Heliopolis City (هليوبوليس الجديدة): its neighborhoods and well-known compounds.
 * Neighborhood names and positions were read from a plan of the city that the owner supplied (undated).
 * 19, 21 and 22 carry no label on that plan, so they are left out until someone confirms them.
 * These are the defaults: staff can change them from /platform, so screens read them with useCity().
 */
export const CITY = 'هليوبوليس الجديدة';

export type Housing = 'villas' | 'buildings' | 'mixed';
export const HOUSING_LABEL: Record<Housing, string> = { villas: 'فيلات', buildings: 'عمارات', mixed: 'عمارات وفيلات' };

export interface District {
  n: number;
  name: string;
  /** What the plan says is built there; missing where the plan doesn't say. */
  housing?: Housing;
  /** Simplified outline for our own sketch map (not to scale); missing for neighborhoods staff added later. */
  shape?: string;
  /** Staff hid it from the city page and the lists. */
  hidden?: boolean;
  /** Only in the staff editor: added and not saved yet. */
  isNew?: boolean;
}

export const DISTRICTS: District[] = [
  { n: 1, name: 'الحي الأول', housing: 'mixed', shape: '319,598 356,582 380,636 344,653 314,653' },
  { n: 2, name: 'الحي الثاني', housing: 'buildings', shape: '314,657 344,657 382,642 409,700 409,716 388,714 314,680' },
  { n: 3, name: 'الحي الثالث', housing: 'villas', shape: '413,744 439,740 439,829 413,829' },
  { n: 4, name: 'الحي الرابع', housing: 'villas', shape: '253,594 300,594 301,688 268,709 253,688' },
  { n: 5, name: 'الحي الخامس', housing: 'villas', shape: '261,479 299,471 299,588 253,588' },
  { n: 6, name: 'الحي السادس', housing: 'buildings', shape: '316,475 334,467 371,547 360,575 316,579' },
  { n: 7, name: 'الحي السابع', housing: 'villas', shape: '261,718 303,693 341,716 326,746 335,768 300,785 261,787' },
  { n: 8, name: 'الحي الثامن', housing: 'buildings', shape: '345,717 394,735 394,751 376,752 339,766 331,746' },
  { n: 9, name: 'الحي التاسع', housing: 'mixed', shape: '361,586 396,568 426,568 427,632 392,644' },
  { n: 10, name: 'الحي العاشر', housing: 'villas', shape: '360,506 392,493 421,491 424,551 378,551' },
  { n: 11, name: 'الحي الحادي عشر', housing: 'mixed', shape: '341,457 390,429 421,433 421,487 392,489 358,502' },
  { n: 12, name: 'الحي الثاني عشر', housing: 'buildings', shape: '291,406 322,386 371,391 372,415 306,439' },
  { n: 13, name: 'الحي الثالث عشر', housing: 'villas', shape: '263,343 304,339 370,347 370,387 320,382 290,402' },
  { n: 14, name: 'الحي الرابع عشر', housing: 'villas', shape: '387,345 442,348 442,389 423,429 387,423' },
  { n: 15, name: 'الحي الخامس عشر', housing: 'villas', shape: '256,279 285,263 367,296 367,325 258,320' },
  { n: 16, name: 'الحي السادس عشر', shape: '206,180 308,197 299,247 275,257 233,247 202,203' },
  { n: 17, name: 'الحي السابع عشر', housing: 'villas', shape: '313,201 340,207 407,267 373,284 303,250' },
  { n: 18, name: 'الحي الثامن عشر', shape: '349,178 442,205 442,259 416,259 343,197' },
  { n: 20, name: 'الحي العشرون', shape: '374,118 445,143 445,190 358,163 345,138' },
  { n: 23, name: 'الحي الثالث والعشرون', shape: '156,71 210,71 206,111 170,106' },
];

/**
 * Compounds that property sites place in the city; each name was seen on at least two sources.
 * This is a directory only: being listed says nothing about using this app.
 */
export const KNOWN_COMPOUNDS = [
  'سوديك إيست',
  'طلالة',
  'إيلايا',
  'لا فيدا',
  'روك وايت',
  'روك جرين',
  'نيو كايرو',
  'كوربة هايتس',
  'الكوربة الجديدة',
  'كوربنتا',
  'تيفولي',
];

/** Same spelling rules as ar_norm() in the database, so older typed names still match. */
export const normArea = (s: string) =>
  s
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/[\u0640\u064B-\u0652]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
export const districtByName = (name: string, list: District[] = DISTRICTS) => list.find((d) => normArea(d.name) === normArea(name));

/** Centre of an outline, for placing its number on the map. */
export function centre(shape: string): [number, number] {
  const p = shape.split(' ').map((s) => s.split(',').map(Number));
  let a = 0;
  let x = 0;
  let y = 0;
  p.forEach(([x1, y1], i) => {
    const [x2, y2] = p[(i + 1) % p.length];
    const c = x1 * y2 - x2 * y1;
    a += c;
    x += (x1 + x2) * c;
    y += (y1 + y2) * c;
  });
  return [x / (3 * a), y / (3 * a)];
}
