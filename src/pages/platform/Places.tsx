import { useEffect, useMemo, useState } from 'react';
import { normArea } from '../../services/city';
import { byArea, setStaffHidden, siteOverview, sitePlaces, type Overview, type Place } from '../../services/platform';
import { useContent } from '../../services/siteContent';

const day = (iso: string) => new Date(iso).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', year: 'numeric' });
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'حصل خطأ، حاول تاني');

/** Site-wide numbers, and how they spread over the neighborhoods. */
export function OverviewTab() {
  const [data, setData] = useState<{ o: Overview; places: Place[] } | null>(null);
  const [err, setErr] = useState('');
  const { districts } = useContent('city');
  useEffect(() => {
    Promise.all([siteOverview(), sitePlaces()]).then(([o, places]) => setData({ o, places }), (e) => setErr(errorText(e)));
  }, []);
  const areas = useMemo(() => (data ? byArea(data.places, districts) : []), [data, districts]);

  if (err) return <p className="error">{err}</p>;
  if (!data) return <p className="center">جارٍ التحميل...</p>;
  const { o } = data;
  return (
    <>
      <div className="cards">
        <div className="card">
          <span>العمارات</span>
          <strong>{o.buildings}</strong>
          <small>{o.new_buildings} جديدة آخر 30 يوم</small>
        </div>
        <div className="card">
          <span>الوحدات</span>
          <strong>{o.units}</strong>
          <small>شقق ومحلات في كل العمارات</small>
        </div>
        <div className="card">
          <span>الكمبوندات</span>
          <strong>{o.compounds}</strong>
        </div>
        <div className="card">
          <span>المستخدمين</span>
          <strong>{o.users}</strong>
          <small>{o.new_users} جديد آخر 30 يوم</small>
        </div>
      </div>
      <div className="panel inline" style={{ marginTop: '1.25rem' }}>
        <h2>حسب الحي</h2>
        {areas.length === 0 ? (
          <p className="muted">لسه مفيش عمارات أو كمبوندات مسجلة.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>الحي</th>
                <th>عمارات</th>
                <th>وحدات</th>
                <th>كمبوندات</th>
              </tr>
            </thead>
            <tbody>
              {areas.map((a) => (
                <tr key={a.name}>
                  <td>{a.name}</td>
                  <td className="num">{a.buildings}</td>
                  <td className="num">{a.units}</td>
                  <td className="num">{a.compounds}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="muted small">الأرقام دي أعداد بس. مدفوعات وحسابات كل عمارة خاصة بأعضائها ومش بتظهر هنا.</p>
    </>
  );
}

/** Every registered building and compound, with the switch that takes one out of the public search. */
export function PlacesTab() {
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [kind, setKind] = useState<Place['kind']>('building');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    sitePlaces().then(setPlaces, (e) => setErr(errorText(e)));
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
            <button type="button" disabled={busy === p.id} onClick={() => toggle(p)}>
              {p.staff_hidden ? 'إظهار في البحث' : 'إخفاء من البحث'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
