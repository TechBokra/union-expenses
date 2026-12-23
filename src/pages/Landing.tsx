import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { num } from '../lib/dates';
import heroResidentialImg from '../assets/images/hero_residential_building_1796933957565.jpg';

const SECTION_OF: Record<string, string> = { '/features': 'features', '/how-it-works': 'how', '/about': 'about' };
const CURRENT_YEAR = new Date().getFullYear();

const FEATURES = [
  { title: 'كل واحد عارف عليه كام', text: 'كل ساكن بيشوف اشتراكه والمتأخر عليه وإيصالاته من موبايله، من غير ما يسأل حد.' },
  { title: 'الدفع بإنستاباي وصورة', text: 'الساكن بيحوّل ويبعت صورة التحويل، والإدارة توافق عليها فيطلع إيصال مرقّم برمز QR.' },
  { title: 'الساكن غير صاحب الشقة', text: 'مصروفات التشغيل على الساكن، وصيانة المبنى على المالك، وكل حساب لوحده.' },
  { title: 'تذكير على واتساب', text: 'رسالة جاهزة لكل وحدة متأخرة فيها المبلغ ورابط كشف الحساب.' },
  { title: 'بلاغات الصيانة', text: 'السكان بيبلغوا عن العطل بصورة، والإدارة بتتابع لحد ما يتصلح وتسجل تكلفته.' },
  { title: 'تقارير وقرارات موثقة', text: 'تقرير شهري وحساب ختامي ومحاضر وتصويت، ومراجعين حسابات يطّلعوا على كل حاجة.' },
];

const STEPS = [
  'الإدارة تسجل العمارة وتكتب اشتراك كل شقة أو محل، وتقدر تجيبهم من ملف Excel.',
  'كل ساكن يوصله كود دعوة خاص بيه، فيدخل ويشوف حساب وحدته.',
  'الساكن يدفع ويبعت الصورة، والإدارة توافق، والرصيد والتقارير يتحدّثوا لوحدهم.',
];

/** Made-up building for the picture in the header; labelled as an example. */
const SAMPLE = ['paid', 'paid', 'unpaid', 'paid', 'paid', 'partial', 'paid', 'unpaid'] as const;

export function PublicHeader() {
  return (
    <header className="pub-head">
      <Link to="/" className="pub-brand">
        اتحاد الشاغلين
      </Link>
      <nav aria-label="التنقل العام">
        <Link to="/search">ابحث عن عمارتك</Link>
        <Link to="/features">المميزات</Link>
        <Link to="/how-it-works">بتشتغل إزاي؟</Link>
        <Link to="/pricing">الباقات</Link>
        <Link to="/policy">سياسة الاستخدام</Link>
        <Link to="/about">عن تيك بكرة</Link>
      </nav>
      <Link to="/login" className="pub-cta-link">
        دخول السكان
      </Link>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="pub-foot">
      <div>
        <strong>اتحاد الشاغلين</strong> · مجاني لعمارة واحدة من TechBokra
      </div>
      <div className="pub-foot-links">
        <Link to="/pricing">الباقات</Link>
        <Link to="/policy">سياسة الاستخدام</Link>
        <Link to="/login">دخول السكان</Link>
        <Link to="/admin">دخول الإدارة</Link>
      </div>
      <small>
        © {CURRENT_YEAR} <a href="https://www.tech-bokra.com/" target="_blank" rel="noreferrer">تيك بكرة TechBokra</a>
      </small>
    </footer>
  );
}

export function Landing() {
  const { pathname } = useLocation();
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
          <h1>حساب عمارتك واضح لكل السكان</h1>
          <p>مين دفع ومين لسه، والفلوس راحت فين. من الموبايل، ومجاني لعمارة واحدة.</p>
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
        </div>
        <div className="pub-hero-media">
          <img src={heroResidentialImg} alt="عمارة سكنية" referrerPolicy="no-referrer" />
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

      <section id="features" className="pub-section">
        <h2>إيه اللي هيتغير في عمارتك</h2>
        <div className="pub-grid">
          {FEATURES.map((f) => (
            <div key={f.title} className="pub-card">
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="how" className="pub-section alt">
        <h2>بتشتغل إزاي؟</h2>
        <ol className="pub-steps">
          {STEPS.map((s, i) => (
            <li key={i}>
              <span>{num(i + 1)}</span>
              <p>{s}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="about" className="pub-section">
        <h2>عن تيك بكرة (TechBokra)</h2>
        <div className="about">
          <img
            src="https://www.tech-bokra.com/logo.svg"
            alt="TechBokra"
            className="about-logo"
            referrerPolicy="no-referrer"
            onError={(e) => (e.currentTarget.style.display = 'none')}
          />
          <div>
            <p className="pub-lead start">
              تيك بكرة شركة مصرية تقدم حلولاً تقنية متكاملة للشركات والمؤسسات: البرمجيات وتطبيقات الويب والموبايل والذكاء
              الاصطناعي، وأنظمة الأمن المادي وكاميرات المراقبة والتحكم في الدخول، والبنية التحتية والشبكات وأنظمة التيار
              الخفيف. من التخطيط والتصميم وحتى التنفيذ والدعم المستمر.
            </p>
            <p className="pub-lead start">
              «اتحاد الشاغلين» من تيك بكرة، مجاني لعمارة واحدة، لمساعدة اتحادات الشاغلين على إدارة موارد العمارة بشفافية. اقرأ{' '}
              <Link to="/policy">سياسة الاستخدام والخصوصية</Link>.
            </p>
          </div>
        </div>
        <div className="contact-grid">
          <a href="https://wa.me/201111606577" target="_blank" rel="noreferrer" className="contact">
            <span>واتساب</span>
            <b dir="ltr">+20 111 160 6577</b>
          </a>
          <a href="tel:+201111606577" className="contact">
            <span>تليفون</span>
            <b dir="ltr">+20 111 160 6577</b>
          </a>
          <a href="mailto:office@tech-bokra.com" className="contact">
            <span>البريد الإلكتروني</span>
            <b dir="ltr">office@tech-bokra.com</b>
          </a>
          <a href="https://www.tech-bokra.com/" target="_blank" rel="noreferrer" className="contact">
            <span>الموقع الرسمي</span>
            <b dir="ltr">tech-bokra.com</b>
          </a>
        </div>
        <p className="pub-lead small">مكرم عبيد، مدينة نصر، القاهرة · الأحد إلى الخميس من 9 صباحاً حتى 6 مساءً</p>
      </section>
      <PublicFooter />
    </div>
  );
}
