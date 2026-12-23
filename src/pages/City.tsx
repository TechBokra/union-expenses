import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CityMap, districtUrl } from '../components/CityMap';
import { supabase } from '../data/supabase';
import { HOUSING_LABEL, normArea } from '../services/city';
import { areaCounts } from '../services/compounds';
import { useCity } from '../services/siteContent';
import { PublicFooter, PublicHeader } from './Landing';

/** The city's neighborhoods and compounds. Both open the building search. */
export function City() {
  const { districts, compounds } = useCity();
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    // The page is still useful without the numbers, so a failed request just leaves them out.
    areaCounts().then((c) => alive && setCounts(c), () => {});
    return () => {
      alive = false;
    };
  }, []);
  return (
    <div className="pub">
      <PublicHeader />
      <section className="pub-section">
        <h1>أحياء هليوبوليس الجديدة</h1>
        <p className="muted">اختار الحي من الخريطة أو القائمة عشان تشوف العمارات المسجلة فيه.</p>
        <div className="city-layout">
          <figure>
            <CityMap />
            <figcaption>
              <span className="map-key villas">فيلات</span>
              <span className="map-key buildings">عمارات</span>
              <span className="map-key mixed">عمارات وفيلات</span>
              <span className="map-key unknown">غير محدد</span>
              <span className="map-key gates">مداخل المدينة</span>
              <small>رسم تقريبي مش بمقياس رسم، ومش خريطة رسمية.</small>
            </figcaption>
          </figure>
          <ul className="district-list">
            {districts.map((d) => (
              <li key={d.n}>
                <Link to={districtUrl(d)}>
                  <strong>{d.name}</strong>
                  <span>{[d.housing && HOUSING_LABEL[d.housing], counts[normArea(d.name)] && `مسجل: ${counts[normArea(d.name)]}`].filter(Boolean).join(' · ')}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
      {compounds.length > 0 && (
        <section className="pub-section alt" id="compounds">
          <h2>كمبوندات المدينة</h2>
          <p className="pub-lead">
            دي أسماء كمبوندات معروفة في المدينة، ووجود الاسم هنا مش معناه إن الكمبوند مسجل على الأداة. اضغط على الاسم عشان تشوف عماراته المسجلة.
          </p>
          <ul className="compound-list">
            {compounds.map((c) => (
              <li key={c}>
                <Link to={`/search?q=${encodeURIComponent(c)}`}>{c}</Link>
              </li>
            ))}
          </ul>
          <p className="pub-lead" style={{ marginTop: '1.5rem' }}>
            بتدير كمبوند في المدينة؟ <Link to="/admin">سجّله من هنا</Link>
          </p>
        </section>
      )}
      <PublicFooter />
    </div>
  );
}
