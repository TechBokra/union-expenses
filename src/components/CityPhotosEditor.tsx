import { useEffect, useState } from 'react';
import { fetchCityPhotos, PHOTO_SLOT_LABEL, saveCityPhoto, type CityPhoto } from '../services/cityPhotos';
import { errorText } from '../lib/errors';

/** Staff: change the city pictures on the home page. */
export function CityPhotosEditor() {
  const [photos, setPhotos] = useState<CityPhoto[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    fetchCityPhotos().then(setPhotos, (e: Error) => setMsg({ ok: false, text: e.message }));
  }, []);

  async function save(p: CityPhoto, change?: Parameters<typeof saveCityPhoto>[1]) {
    setBusy(true);
    setMsg(null);
    try {
      await saveCityPhoto(p, change);
      const fresh = await fetchCityPhotos();
      // Keep captions still being typed on the other pictures.
      setPhotos((old) => fresh.map((f) => (f.slot === p.slot ? f : (old?.find((o) => o.slot === f.slot) ?? f))));
      setMsg({ ok: true, text: `تم حفظ ${PHOTO_SLOT_LABEL[p.slot]}.${change?.file ? ' راجع الكلام تحتها لو الصورة لمكان تاني.' : ''}` });
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel inline">
      <h2 style={{ marginTop: 0 }}>صور المدينة</h2>
      <p className="muted">الصور دي بتظهر لكل الناس في الصفحة الرئيسية. استخدم صور من تصويرك أو معاك إذن بيها.</p>
      {msg && <p className={msg.ok ? 'success' : 'error'} role="status">{msg.text}</p>}
      <div className="portfolio-grid">
        {photos?.map((p) => {
          const edit = (c: Partial<CityPhoto>) => setPhotos(photos.map((x) => (x.slot === p.slot ? { ...x, ...c } : x)));
          return (
            <form
              key={p.slot}
              className="portfolio-card"
              onSubmit={(e) => {
                e.preventDefault();
                save(p);
              }}
            >
              <h3>{PHOTO_SLOT_LABEL[p.slot]}</h3>
              {!p.url && <p className="photo-empty">مكان فاضي. اختار صورة لو عايز تزوّد.</p>}
              {p.url && <img src={p.url} alt={p.caption} style={{ width: '100%', aspectRatio: '3 / 2', objectFit: 'cover', borderRadius: 8, opacity: p.hidden ? 0.4 : 1 }} />}
              <label>
                {p.url ? 'تغيير الصورة' : 'إضافة صورة'}
                <input
                  type="file"
                  accept="image/*"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) save({ ...p, hidden: false }, { file });
                  }}
                />
              </label>
              {p.url && (
                <>
                  <label>
                    الكلام تحت الصورة
                    <input maxLength={80} value={p.caption} onChange={(e) => edit({ caption: e.target.value })} />
                  </label>
                  <div className="actions">
                    <button className="primary" disabled={busy}>
                      حفظ الكلام
                    </button>
                    <button type="button" disabled={busy} onClick={() => save({ ...p, hidden: !p.hidden })}>
                      {p.hidden ? 'إظهار' : 'إخفاء'}
                    </button>
                    {p.path && (
                      <button type="button" className="link" disabled={busy} onClick={() => save(p.slot > 'photo3' ? { ...p, caption: '' } : p, { reset: true })}>
                        {p.slot > 'photo3' ? 'شيل الصورة' : 'رجّع الصورة الأصلية'}
                      </button>
                    )}
                  </div>
                </>
              )}
            </form>
          );
        })}
      </div>
    </div>
  );
}
