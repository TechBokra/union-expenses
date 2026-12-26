import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { num } from '../lib/dates';
import { InstallButton } from '../components/InstallButton';
import { ThemeButton } from '../components/Theme';
import { CityMap } from '../components/CityMap';
import { CITY } from '../services/city';
import { useCityPhotos } from '../services/cityPhotos';
import { useContent } from '../services/siteContent';

const SECTION_OF: Record<string, string> = { '/features': 'features', '/how-it-works': 'how', '/about': 'about' };
const CURRENT_YEAR = new Date().getFullYear();

/** Made-up building for the picture in the header; labelled as an example. */
const SAMPLE = ['paid', 'paid', 'unpaid', 'paid', 'paid', 'partial', 'paid', 'unpaid'] as const;

export function PublicHeader() {
  return (
    <header className="pub-head">
      <Link to="/" className="pub-brand">
        اتحاد الشاغلين
      </Link>
      <nav aria-label="التنقل العام">
        <a href="/demo">جرّب الأداة</a>
        <Link to="/search">ابحث عن عمارتك</Link>
        <Link to="/city">أحياء المدينة</Link>
        <Link to="/law">القانون</Link>
        <Link to="/features">المميزات</Link>
        <Link to="/how-it-works">بتشتغل إزاي؟</Link>
        <Link to="/policy">سياسة الاستخدام</Link>
        <Link to="/about">عن الأداة</Link>
      </nav>
      <ThemeButton />
      <Link to="/login" className="pub-cta-link">
        دخول السكان
      </Link>
    </header>
  );
}

function Credit() {
  const { creditName, creditUrl } = useContent('contact');
  if (!creditName) return null;
  return (
    <>
      تطوير{' '}
      {creditUrl ? (
        <a href={creditUrl} target="_blank" rel="noreferrer">
          {creditName}
        </a>
      ) : (
        creditName
      )}
    </>
  );
}

export function PublicFooter() {
  const { tagline, creditName } = useContent('contact');
  return (
    <footer className="pub-foot">
      <div>
        <strong>اتحاد الشاغلين</strong>
        {tagline && ` · ${tagline}`}
      </div>
      <div className="pub-foot-links">
        <a href="/demo">جرّب الأداة</a>
        <Link to="/city">أحياء المدينة</Link>
        <Link to="/law">قانون الاتحاد</Link>
        <Link to="/policy">سياسة الاستخدام</Link>
        <Link to="/login">دخول السكان</Link>
        <Link to="/admin">دخول الإدارة</Link>
        <InstallButton />
      </div>
      <small>
        © {CURRENT_YEAR}
        {creditName && ' · '}
        <Credit />
      </small>
    </footer>
  );
}

export function Landing() {
  const { pathname } = useLocation();
  const text = useContent('home');
  const contact = useContent('contact');
  const photos = useCityPhotos();
  const hero = photos?.find((p) => p.slot === 'hero' && !p.hidden);
  const gallery = photos?.filter((p) => p.slot !== 'hero' && !p.hidden && p.url) ?? [];
  useEffect(() => {
    const id = SECTION_OF[pathname];
    if (id) document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    else window.scrollTo({ top: 0 });
  }, [pathname]);
  return (
    <div className="pub">
      <PublicHeader />
      <section className="pub-hero">
        <div className="pub-hero-copy">
          <h1>{text.heroTitle}</h1>
          <p className="keep-lines">{text.heroText}</p>
          <div className="doors">
            <Link to="/login">
              <strong>أنا ساكن أو مالك</strong>
              <span>أشوف عليّا كام وأدفع</span>
            </Link>
            <Link to="/admin">
              <strong>أنا من الإدارة</strong>
              <span>أدير العمارة أو أسجل واحدة</span>
            </Link>
          </div>
          {/* A plain link on purpose: the demo is a separate copy that starts with a fresh page. */}
          <a href="/demo" className="try-demo">
            <strong>جرّب الأداة دلوقتي</strong>
            <span>من غير تسجيل، ببيانات تجريبية</span>
          </a>
        </div>
        <div className="pub-hero-media">
          {hero && <img src={hero.url} alt={hero.caption || CITY} />}
          <div className="pub-sample">
            <p>مثال: الشباك المنوّر دفع</p>
            <div className="windows" aria-hidden>
              {SAMPLE.map((st, i) => (
                <div key={i} className={`window ${st}`}>
                  <b>{i + 1}</b>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="pub-section city-teaser">
        <Link to="/city" className="teaser-map" aria-label="خريطة أحياء المدينة" tabIndex={-1}>
          <CityMap flat />
        </Link>
        <div>
          <h2>{text.cityTitle}</h2>
          <p className="keep-lines">{text.cityText}</p>
          <div className="actions">
            <Link to="/city" className="btn-primary">أحياء المدينة</Link>
            <Link to="/search" className="btn-ghost">ابحث بالاسم</Link>
          </div>
          {gallery.length > 0 && (
            <div className="city-gallery">
              {gallery.map((p) => (
                <figure key={p.slot}>
                  <img src={p.url} alt={p.caption || CITY} loading="lazy" />
                  {p.caption && <figcaption>{p.caption}</figcaption>}
                </figure>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="pub-section alt law-teaser">
        <h2>اعرف قانون اتحاد الشاغلين</h2>
        <p className="pub-lead">شرح بسيط لحقوقك وواجباتك، ومعاه النص الرسمي لكل مادة.</p>
        <div className="actions">
          <Link to="/law?t=register" className="btn-ghost">نأسس اتحاد إزاي؟</Link>
          <Link to="/law?t=late" className="btn-ghost">لو حد مادفعش</Link>
          <Link to="/law?t=voting" className="btn-ghost">التصويت على القرارات</Link>
          <Link to="/law" className="btn-primary">كل المواضيع</Link>
        </div>
      </section>

      {text.features.length > 0 && (
        <section id="features" className="pub-section">
          <h2>{text.featuresTitle}</h2>
          <div className="pub-grid">
            {text.features.map((f, i) => (
              <div key={i} className="pub-card">
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {text.steps.length > 0 && (
        <section id="how" className="pub-section alt">
          <h2>{text.stepsTitle}</h2>
          <ol className="pub-steps">
            {text.steps.map((s, i) => (
              <li key={i}>
                <span>{num(i + 1)}</span>
                <p>{s}</p>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section id="about" className="pub-section">
        <h2>{text.aboutTitle}</h2>
        <p className="pub-lead keep-lines">{text.about}</p>
        <p className="pub-lead">
          اقرأ <Link to="/policy">سياسة الاستخدام والخصوصية</Link>.
        </p>
        {(contact.whatsapp || contact.email) && (
          <p className="pub-lead">
            عندك مشكلة أو اقتراح؟{' '}
            {contact.whatsapp && (
              <a href={`https://wa.me/${contact.whatsapp}`} target="_blank" rel="noreferrer">
                كلّمنا على واتساب
              </a>
            )}
            {contact.whatsapp && contact.email && ' أو ابعت على '}
            {contact.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
          </p>
        )}
        {contact.creditName && (
          <p className="pub-lead">
            <Credit />
          </p>
        )}
      </section>
      <PublicFooter />
    </div>
  );
}
