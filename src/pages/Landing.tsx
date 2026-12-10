import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';

const SECTION_OF: Record<string, string> = { '/features': 'features', '/how-it-works': 'how', '/about': 'about' };

const FEATURES = [
  { icon: '🧾', title: 'كل مصروف بفاتورته', text: 'سجّل المصروفات والإيرادات مع صورة الفاتورة، وكل ساكن يشوف فلوس العمارة راحت فين.' },
  { icon: '🏢', title: 'اشتراك كل شقة حسب مساحتها', text: 'حدد الاشتراك الشهري لكل شقة، وتابع مين دفع ومين لسه وكام الباقي.' },
  { icon: '📊', title: 'تقارير جاهزة', text: 'تقرير شهري برسم بياني، تنزله PDF أو Excel (CSV) أو تبعته على واتساب في ثانية.' },
  { icon: '🔔', title: 'إعلانات وإشعارات', text: 'إعلانات الاتحاد والمصروفات الجديدة بتوصل للسكان جوه التطبيق.' },
  { icon: '🔐', title: 'كل عمارة في أمان', text: 'كل ساكن بيدخل بكود دعوة شخصي من الإدارة، ومحدش يشوف بيانات عمارة مش بتاعته.' },
  { icon: '👥', title: 'إدارة وسكان ومقاولين', text: 'مديرين اثنين لكل عمارة، والسكان (مقيم أو صاحب العقار أو مستأجر) والمقاولين كل واحد يشوف اللي يخصه.' },
];

const STEPS = [
  'مدير الاتحاد يسجّل العمارة من صفحة دخول الإدارة ويرفع صورتها ويحدد اشتراك كل شقة.',
  'الإدارة تطلع كود دعوة لكل ساكن وتبعته له على واتساب. الكود يُستخدم مرة واحدة بس.',
  'الساكن يفتح صفحة دخول السكان ويكتب الكود ويعمل حسابه، ويلاقي شقته ومدفوعاته وحسابات العمارة.',
];

export function PublicHeader() {
  return (
    <header className="pub-head">
      <Link to="/" className="pub-brand">
        <img src="/logo.svg" alt="" />
        <span>اتحاد الشاغلين</span>
      </Link>
      <nav>
        <Link to="/features">المميزات</Link>
        <Link to="/how-it-works">إزاي بيشتغل</Link>
        <Link to="/policy">سياسة الاستخدام</Link>
        <Link to="/about">عن تيك بكرة</Link>
        <Link to="/login" className="btn-primary">
          دخول السكان
        </Link>
      </nav>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="pub-foot">
      <div>
        <strong>اتحاد الشاغلين</strong> · إصدار مجاني من TechBokra
      </div>
      <div className="pub-foot-links">
        <Link to="/policy">سياسة الاستخدام</Link>
        <Link to="/login">دخول السكان</Link>
        <Link to="/admin">دخول الإدارة</Link>
      </div>
      <small>
        © {new Date().getFullYear()} <a href="https://www.tech-bokra.com/" target="_blank" rel="noreferrer">تيك بكرة TechBokra</a>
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
        <div>
          <span className="pill">مجاني لاتحادات الشاغلين</span>
          <h1>حسابات عمارتك واضحة لكل السكان</h1>
          <p>
            أداة بسيطة بالعربي لاتحاد الشاغلين: تسجّل المصروفات والاشتراكات بالفواتير، وتطلع تقارير شهرية، وتبلّغ السكان بكل جديد. من
            غير ورق ومن غير خناقات على الحسابات.
          </p>
          <div className="pub-cta">
            <Link to="/login" className="btn-primary big">
              دخول السكان
            </Link>
            <Link to="/how-it-works" className="btn-ghost big">
              بيشتغل إزاي؟
            </Link>
          </div>
        </div>
        <img src="/hero.svg" alt="عمارة سكنية وحساباتها" />
      </section>

      <section id="features" className="pub-section">
        <h2>كل اللي العمارة محتاجاه في مكان واحد</h2>
        <div className="pub-grid">
          {FEATURES.map((f) => (
            <div key={f.title} className="pub-card">
              <div className="pub-icon">{f.icon}</div>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="how" className="pub-section alt">
        <h2>بيشتغل إزاي؟</h2>
        <ol className="pub-steps">
          {STEPS.map((s, i) => (
            <li key={i}>
              <span>{i + 1}</span>
              <p>{s}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="about" className="pub-section">
        <h2>عن تيك بكرة (TechBokra)</h2>
        <div className="about">
          <img src="https://www.tech-bokra.com/logo.svg" alt="TechBokra" className="about-logo" onError={(e) => (e.currentTarget.style.display = 'none')} />
          <div>
            <p className="pub-lead start">
              تيك بكرة شركة مصرية بتقدم حلول تقنية متكاملة للشركات والمؤسسات: البرمجيات وتطبيقات الويب والموبايل والذكاء الاصطناعي، وأنظمة
              الأمن المادي وكاميرات المراقبة والتحكم في الدخول، والبنية التحتية والشبكات وأنظمة التيار الخفيف. من التخطيط والتصميم لحد
              التنفيذ والدعم المستمر.
            </p>
            <p className="pub-lead start">
              «اتحاد الشاغلين» إصدار مجاني من تيك بكرة عشان يساعد اتحادات الشاغلين يديروا فلوس العمارة بشفافية. اقرأ{' '}
              <Link to="/policy">سياسة الاستخدام والخصوصية</Link>.
            </p>
          </div>
        </div>
        <div className="contact-grid">
          <a href="https://wa.me/201111606577" target="_blank" rel="noreferrer" className="contact">
            <span>💬</span>واتساب<b dir="ltr">+20 111 160 6577</b>
          </a>
          <a href="tel:+201111606577" className="contact">
            <span>📞</span>تليفون<b dir="ltr">+20 111 160 6577</b>
          </a>
          <a href="mailto:office@tech-bokra.com" className="contact">
            <span>✉️</span>البريد<b dir="ltr">office@tech-bokra.com</b>
          </a>
          <a href="https://www.tech-bokra.com/" target="_blank" rel="noreferrer" className="contact">
            <span>🌐</span>الموقع<b dir="ltr">tech-bokra.com</b>
          </a>
        </div>
        <p className="pub-lead small">مكرم عبيد، مدينة نصر، القاهرة · الأحد إلى الخميس من 9 الصبح لـ 6 المسا</p>
      </section>
      <PublicFooter />
    </div>
  );
}
