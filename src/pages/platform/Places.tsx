import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AreaPicker } from '../../components/AreaPicker';
import { Sheet } from '../../components/Sheet';
import { normArea } from '../../services/city';
import { deletePlace, savePlace, setStaffHidden, sitePlaces, type Place, type PlaceForm } from '../../services/platform';
import { errorText } from '../../lib/errors';
import { ask } from '../../services/ask';

const day = (iso: string) => new Date(iso).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', year: 'numeric' });

/** Every registered building and compound: add, edit, delete, or take out of the public search. */
export function PlacesTab() {
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [kind, setKind] = useState<Place['kind']>('building');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState<Place | 'new' | null>(null);
  const load = () => sitePlaces().then(setPlaces, (e) => setErr(errorText(e)));
  useEffect(() => {
    load();
  }, []);

  async function toggle(p: Place) {
    setBusy(p.id);
    setErr('');
    try {
      await setStaffHidden(p, !p.staff_hidden);
      setPlaces((old) => old!.map((x) => (x.id === p.id ? { ...x, staff_hidden: !p.staff_hidden } : x)));
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy('');
    }
  }
  const isBuilding = kind === 'building';
  const count = (k: Place['kind']) => places?.filter((p) => p.kind === k).length ?? 0;
  const list = places?.filter((p) => p.kind === kind && normArea(`${p.name} ${p.area} ${p.compound_name}`).includes(normArea(q))) ?? [];

  return (
    <div className="panel inline stack">
      <div>
        <h2>العمارات والكمبوندات المسجلة</h2>
        <p className="muted">
          الإخفاء بيشيل {isBuilding ? 'العمارة' : 'اسم الكمبوند'} من البحث وصفحة الأحياء بس. الدخول والحسابات بيفضلوا شغالين عادي للأعضاء.
        </p>
        <button type="button" className="primary" onClick={() => setEditing('new')}>
          {isBuilding ? '+ عمارة جديدة' : '+ كمبوند جديد'}
        </button>
      </div>
      <div className="tabs">
        <button type="button" className={isBuilding ? 'active' : ''} onClick={() => setKind('building')}>
          العمارات ({count('building')})
        </button>
        <button type="button" className={isBuilding ? '' : 'active'} onClick={() => setKind('compound')}>
          الكمبوندات ({count('compound')})
        </button>
      </div>
      <input type="search" aria-label="بحث بالاسم أو الحي" placeholder="بحث بالاسم أو الحي" value={q} onChange={(e) => setQ(e.target.value)} />
      {err && <p className="error" role="alert">{err}</p>}
      {!places && !err && <p className="muted">جارٍ التحميل...</p>}
      {places && list.length === 0 && <p className="muted">{q ? 'مفيش نتيجة بالاسم ده.' : 'لسه مفيش حاجة مسجلة.'}</p>}
      <ul className="place-list">
        {list.map((p) => (
          <li key={p.id}>
            <div>
              <strong>{p.link_code ? <a href={`/b/${p.link_code}`} target="_blank" rel="noreferrer">{p.name}</a> : p.name}</strong>
              <small>{[p.area || 'من غير حي', p.compound_name, `اتسجل ${day(p.created_at)}`].filter(Boolean).join(' · ')}</small>
              <small>{isBuilding ? `الوحدات: ${p.size} · الأعضاء: ${p.members}` : `العمارات: ${p.size} · المديرين: ${p.members}`}</small>
              {p.staff_hidden && <small className="warn-text">مخفي من إدارة الموقع</small>}
              {p.own_hidden && <small className="warn-text">مدير العمارة مخفيها من البحث</small>}
            </div>
            <div className="actions">
              {isBuilding && <Link to={`/platform?tab=places&b=${p.id}`}>مساعدة في الضبط</Link>}
              <button type="button" onClick={() => setEditing(p)}>
                تعديل
              </button>
              <button type="button" disabled={busy === p.id} onClick={() => toggle(p)}>
                {p.staff_hidden ? 'إظهار في البحث' : 'إخفاء من البحث'}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {editing && (
        <PlaceSheet
          kind={kind}
          place={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function PlaceSheet({ kind, place, onClose, onDone }: { kind: Place['kind']; place: Place | null; onClose: () => void; onDone: () => void }) {
  const isBuilding = kind === 'building';
  const noun = isBuilding ? 'العمارة' : 'الكمبوند';
  const [form, setForm] = useState<PlaceForm>({
    name: place?.name ?? '',
    area: place?.own_area ?? '',
    address: place?.address ?? '',
    units: isBuilding && place ? place.size : 12,
    adminEmail: '',
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setErr('');
    try {
      await work();
      onDone();
    } catch (e) {
      setErr(errorText(e));
      setBusy(false);
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(() => savePlace(kind, place?.id ?? null, form));
  };
  const remove = () =>
    ask(`تمسح «${place!.name}» نهائي؟ أعضاءها هيخرجوا منها ومش هينفع ترجعها.`, () => run(() => deletePlace(place!)));

  return (
    <Sheet title={place ? `تعديل ${place.name}` : isBuilding ? 'عمارة جديدة' : 'كمبوند جديد'} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <label>
          الاسم
          <input required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <AreaPicker value={form.area} onChange={(area) => setForm({ ...form, area })} />
        <label>
          العنوان
          <input maxLength={300} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
        </label>
        {isBuilding && (
          <label>
            عدد الوحدات
            <input type="number" required min={1} max={2000} value={form.units} onChange={(e) => setForm({ ...form, units: Number(e.target.value) })} />
          </label>
        )}
        {!place && (
          <label>
            إيميل المدير
            <input type="email" dir="ltr" required value={form.adminEmail} onChange={(e) => setForm({ ...form, adminEmail: e.target.value })} />
            <small className="muted">لازم يكون عنده حساب على الموقع. اسأله الأول إن الحساب ده بتاعه فعلاً، لأن الإيميلات مبتتأكدش عند التسجيل. هو اللي هيدير {noun} ويضيف أعضاءها.</small>
          </label>
        )}
        {err && <p className="error" role="alert">{err}</p>}
        <div className="actions">
          <button className="primary" disabled={busy}>
            {place ? 'حفظ' : 'إضافة'}
          </button>
          {place && !place.has_records && (
            <button type="button" className="danger" disabled={busy} onClick={remove}>
              مسح {noun}
            </button>
          )}
        </div>
        {place?.has_records && <p className="muted small">{noun} ليها فلوس مسجلة، فمينفعش تتمسح عشان السجل مايضيعش. تقدر تخفيها من البحث.</p>}
      </form>
    </Sheet>
  );
}
