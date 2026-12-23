import { useEffect, useState } from 'react';
import gate from '../assets/images/city/gate-1.jpg';
import korbenta from '../assets/images/city/korbenta.jpg';
import newKorba from '../assets/images/city/new-korba.jpg';
import tivoli from '../assets/images/city/tivoli.jpg';
import { supabase } from '../data/supabase';

export type PhotoSlot = 'hero' | 'photo1' | 'photo2' | 'photo3' | 'photo4' | 'photo5' | 'photo6';
export interface CityPhoto {
  slot: PhotoSlot;
  /** Empty for an extra place that has no picture yet. */
  url: string;
  caption: string;
  hidden: boolean;
  /** Uploaded file; undefined while the default picture is showing. */
  path?: string;
}
export const PHOTO_SLOT_LABEL: Record<PhotoSlot, string> = {
  hero: 'الصورة الكبيرة أول الصفحة',
  photo1: 'صورة 1',
  photo2: 'صورة 2',
  photo3: 'صورة 3',
  photo4: 'صورة 4',
  photo5: 'صورة 5',
  photo6: 'صورة 6',
};
const DEFAULTS: CityPhoto[] = [
  { slot: 'hero', url: gate, caption: 'بوابة 1، هليوبوليس الجديدة', hidden: false },
  { slot: 'photo1', url: newKorba, caption: 'الكوربة الجديدة', hidden: false },
  { slot: 'photo2', url: tivoli, caption: 'تيفولي', hidden: false },
  { slot: 'photo3', url: korbenta, caption: 'كوربنتا', hidden: false },
  { slot: 'photo4', url: '', caption: '', hidden: false },
  { slot: 'photo5', url: '', caption: '', hidden: false },
  { slot: 'photo6', url: '', caption: '', hidden: false },
];

interface Row {
  slot: PhotoSlot;
  path: string | null;
  caption: string;
  hidden: boolean;
}
/** Saved choices on top of the default pictures. */
export function mergePhotos(rows: Row[], urlOf: (path: string) => string, defaults = DEFAULTS): CityPhoto[] {
  return defaults.map((d) => {
    const r = rows.find((x) => x.slot === d.slot);
    if (!r) return d;
    return { slot: d.slot, url: r.path ? urlOf(r.path) : d.url, caption: r.caption, hidden: r.hidden, path: r.path ?? undefined };
  });
}

const bucket = () => supabase!.storage.from('city');
export async function fetchCityPhotos(): Promise<CityPhoto[]> {
  if (!supabase) return DEFAULTS;
  const { data, error } = await supabase.from('city_photos').select('slot, path, caption, hidden');
  if (error) throw new Error(error.message);
  return mergePhotos((data ?? []) as Row[], (p) => bucket().getPublicUrl(p).data.publicUrl);
}

/** Pictures for the public pages: null while loading, the defaults when the server can't be reached. */
export function useCityPhotos(): CityPhoto[] | null {
  const [photos, setPhotos] = useState<CityPhoto[] | null>(supabase ? null : DEFAULTS);
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    fetchCityPhotos()
      .catch(() => DEFAULTS)
      .then((p) => alive && setPhotos(p));
    return () => {
      alive = false;
    };
  }, []);
  return photos;
}

/** Phone pictures are several MB; the site needs 1600px at most. Re-encoding also drops the location saved in the file. */
async function shrink(file: File): Promise<Blob> {
  const img = await createImageBitmap(file).catch(() => {
    throw new Error('الملف ده مش صورة مدعومة. جرّب JPG أو PNG.');
  });
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * k);
  canvas.height = Math.round(img.height * k);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((done, fail) =>
    canvas.toBlob((b) => (b ? done(b) : fail(new Error('تعذّر تجهيز الصورة'))), 'image/jpeg', 0.82),
  );
}

/** Staff: saves one picture's settings. `file` replaces the picture; `reset` brings the default one back. */
export async function saveCityPhoto(p: CityPhoto, change: { file?: File; reset?: boolean } = {}) {
  let path = change.reset ? undefined : p.path;
  if (change.file) {
    path = `${p.slot}-${crypto.randomUUID()}.jpg`;
    const { error } = await bucket().upload(path, await shrink(change.file), { contentType: 'image/jpeg', cacheControl: '31536000' });
    if (error) throw new Error(error.message);
  }
  const { error } = await supabase!
    .from('city_photos')
    .upsert({ slot: p.slot, path: path ?? null, caption: p.caption.trim(), hidden: p.hidden, updated_at: new Date().toISOString() });
  if (error) {
    if (change.file && path) await bucket().remove([path]);
    throw new Error(error.message);
  }
  if (p.path && p.path !== path) await bucket().remove([p.path]);
}
