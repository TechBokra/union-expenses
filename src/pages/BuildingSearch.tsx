import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '../data/supabase';
import { searchBuildings, type FoundBuilding } from '../services/compounds';
import { PublicFooter, PublicHeader } from './Landing';

/** Public search: building name and area only. A result opens that building's entry page, nothing more. */
export function BuildingSearch() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [text, setText] = useState(q);
  const [res, setRes] = useState<{ q: string; list: FoundBuilding[]; error?: boolean } | null>(null);

  useEffect(() => {
    if (!supabase || q.trim().length < 2) return;
    let alive = true;
    searchBuildings(q)
      .then((list) => alive && setRes({ q, list }))
      .catch(() => alive && setRes({ q, list: [], error: true }));
    return () => {
      alive = false;
    };
  }, [q]);

  function submit(e: FormEvent) {
    e.preventDefault();
    setParams(text.trim() ? { q: text.trim() } : {});
  }
  const ready = q.trim().length >= 2;
  const shown = ready && res?.q === q ? res : null;

  return (
    <div className="pub">
      <PublicHeader />
      <section className="pub-section" style={{ minHeight: '55vh' }}>
        <h1>ابحث عن عمارتك</h1>
        <p className="muted">اكتب اسم العمارة أو الكمبوند أو المنطقة. البحث بيعرض الاسم والمنطقة بس، والدخول بحسابك أو بكود من إدارة العمارة.</p>
        {supabase ? (
          <form onSubmit={submit} style={{ display: 'flex', gap: '0.5rem', maxWidth: 560, margin: '1rem 0' }} role="search">
            <input
              type="search"
              aria-label="اسم العمارة أو الكمبوند أو المنطقة"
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
        {ready && !shown && supabase && <p className="muted">جارٍ البحث...</p>}
        {shown?.error && <p className="error">تعذّر البحث. اتأكد من الإنترنت وحاول تاني.</p>}
        {shown && !shown.error && !shown.list.length && (
          <div className="empty-state">
            <p>مفيش عمارة مسجلة بالاسم ده. جرّب جزء من الاسم أو المنطقة، أو اسأل إدارة العمارة عن الرابط.</p>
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
                <small className="muted">{[b.compound_name, b.area].filter(Boolean).join(' · ') || 'المنطقة غير محددة'}</small>
                <Link to={`/b/${b.link_code}`} className="btn-primary" style={{ marginTop: '0.5rem', alignSelf: 'flex-start' }}>
                  دخول العمارة
                </Link>
              </div>
            ))}
          </div>
        )}
        {shown && shown.list.length === 20 && <p className="muted small">ظهرت أول 20 نتيجة. اكتب الاسم بتفاصيل أكتر لو مش لاقي عمارتك.</p>}
      </section>
      <PublicFooter />
    </div>
  );
}
