import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '../data/supabase';
import { buildingsInArea, searchBuildings, type FoundBuilding } from '../services/compounds';
import { useCity } from '../services/siteContent';
import { PublicFooter, PublicHeader } from './Landing';

/** Public search by name, or by neighborhood (?district=6). A result opens that building's entry page, nothing more. */
export function BuildingSearch() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const { districts } = useCity();
  const district = q ? undefined : districts.find((d) => d.n === Number(params.get('district')));
  const area = district?.name ?? '';
  const key = area ? `area:${area}` : `q:${q}`;
  const ready = !!area || q.trim().length >= 2;
  const [text, setText] = useState(q);
  const [res, setRes] = useState<{ key: string; list: FoundBuilding[]; error?: boolean } | null>(null);

  useEffect(() => {
    if (!supabase || !ready) return;
    let alive = true;
    (area ? buildingsInArea(area) : searchBuildings(q))
      .then((list) => alive && setRes({ key, list }))
      .catch(() => alive && setRes({ key, list: [], error: true }));
    return () => {
      alive = false;
    };
  }, [q, area, key, ready]);

  function submit(e: FormEvent) {
    e.preventDefault();
    setParams(text.trim() ? { q: text.trim() } : {});
  }
  const shown = ready && res?.key === key ? res : null;

  return (
    <div className="pub">
      <PublicHeader />
      <section className="pub-section" style={{ minHeight: '55vh' }}>
        <h1>{area ? `عمارات ${area}` : 'ابحث عن عمارتك'}</h1>
        <p className="muted">اكتب اسم العمارة أو الكمبوند، أو اختار الحي. البحث بيعرض الاسم والحي بس، والدخول بحسابك أو بكود من إدارة العمارة.</p>
        {supabase ? (
          <form onSubmit={submit} style={{ display: 'flex', gap: '0.5rem', maxWidth: 560, margin: '1rem 0' }} role="search">
            <input
              type="search"
              aria-label="اسم العمارة أو الكمبوند أو الحي"
              placeholder="مثال: برج الياسمين"
              minLength={2}
              maxLength={80}
              required
              value={text}
              onChange={(e) => setText(e.target.value)}
              style={{ flex: 1 }}
            />
            <button className="primary">بحث</button>
          </form>
        ) : (
          <p className="muted">البحث متاح في النسخة المتصلة بالإنترنت.</p>
        )}
        <label className="district-pick">
          أو اختار الحي
          <select
            value={district?.n ?? ''}
            onChange={(e) => {
              setText('');
              setParams(e.target.value ? { district: e.target.value } : {});
            }}
          >
            <option value="">كل الأحياء</option>
            {districts.map((d) => (
              <option key={d.n} value={d.n}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        {ready && !shown && supabase && <p className="muted">جارٍ البحث...</p>}
        {shown?.error && <p className="error">تعذّر البحث. اتأكد من الإنترنت وحاول تاني.</p>}
        {shown && !shown.error && !shown.list.length && (
          <div className="empty-state">
            <p>
              {area
                ? `لسه مفيش عمارات مسجلة في ${area}.`
                : 'مفيش عمارة مسجلة بالاسم ده. جرّب جزء من الاسم أو اختار الحي، أو اسأل إدارة العمارة عن الرابط.'}
            </p>
            <p>
              إنت مدير العمارة؟ <Link to="/admin">سجّلها من هنا</Link>
            </p>
          </div>
        )}
        {shown && shown.list.length > 0 && (
          <div className="portfolio-grid">
            {shown.list.map((b) => (
              <div key={b.link_code} className="portfolio-card">
                <h3>{b.name}</h3>
                <small className="muted">{[b.compound_name, b.area].filter(Boolean).join(' · ') || 'الحي غير محدد'}</small>
                <Link to={`/b/${b.link_code}`} className="btn-primary" style={{ marginTop: '0.5rem', alignSelf: 'flex-start' }}>
                  دخول العمارة
                </Link>
              </div>
            ))}
          </div>
        )}
        {shown && !area && shown.list.length === 20 && <p className="muted small">ظهرت أول 20 نتيجة. اكتب الاسم بتفاصيل أكتر لو مش لاقي عمارتك.</p>}
      </section>
      <PublicFooter />
    </div>
  );
}
