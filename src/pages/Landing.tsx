import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import heroResidentialImg from '../assets/images/hero_residential_building_1796933957565.jpg';

const SECTION_OF: Record<string, string> = { '/features': 'features', '/how-it-works': 'how', '/about': 'about' };
const CURRENT_YEAR = new Date().getFullYear();

const FEATURES = [
  { num: '01', title: 'كل مصروف بفاتورته', text: 'سجّل المصروفات والإيرادات مع صورة الفاتورة أو ملف PDF، ليطّلع كل ساكن على أين تُصرف أموال العمارة بوضوح.', featured: true },
  { num: '02', title: 'اشتراك الشقق والمتأخرات التراكمية', text: 'حدّد اشتراك كل شقة حسب مساحتها، وتابع السداد الشهري والمتأخرات التراكمية عبر الشهور مع تذكير واتساب مباشر.' },
  { num: '03', title: 'تقارير مالية جاهزة', text: 'تقرير شهري برسم بياني واضح قابل للتصدير بصيغة PDF أو Excel (CSV) أو المشاركة عبر رابط مباشر.' },
  { num: '04', title: 'إعلانات وإشعارات داخلية', text: 'إعلانات اتحاد الشاغلين وتنبيهات المصروفات الجديدة تصل لجميع الأعضاء فور نشرها.' },
  { num: '05', title: 'خصوصية وأمان لكل عمارة', text: 'الدخول يتم بكود دعوة شخصي يُستخدم مرة واحدة من الإدارة، مع عزل تام لبيانات كل عمارة.' },
  { num: '06', title: 'أدوار واضحة للإدارة والسكان والمقاولين', text: 'صلاحيات دقيقة لمديري الاتحاد، والسكان (مقيم أو مالك أو مستأجر)، والمقاولين لمتابعة أعمالهم فقط.' },
];

const STEPS = [
  'يسجّل مدير الاتحاد بيانات العمارة، ويرفع صورتها، ويحدد اشتراك كل شقة وفق مساحتها أو قيمتها الثابتة.',
  'تصدر الإدارة كود دعوة شخصياً لكل ساكن يُرسل عبر واتساب ويُستخدم مرة واحدة فقط لتفعيل الحساب.',
  'يدخل الساكن ليجد موقف شقته الشهري والتراكمي، وسجل مدفوعاته، وكافة مصروفات وفواتير العمارة.',
];

export function PublicHeader() {
  return (
    <header className="pub-head">
      <Link to="/" className="pub-brand">
        اتحاد الشاغلين
      </Link>
      <nav aria-label="التنقل العام">
        <Link to="/features">المميزات</Link>
        <Link to="/how-it-works">آلية العمل</Link>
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
        <strong>اتحاد الشاغلين</strong> · إصدار مجاني من TechBokra
      </div>
      <div className="pub-foot-links">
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
          <span className="pub-kicker">إصدار مجاني لاتحادات الشاغلين</span>
          <h1>حسابات عمارتك واضحة لكل السكان</h1>
          <p>
            أداة عربية منضبطة لإدارة مصروفات واشتراكات اتحاد الشاغلين: تسجّل الفواتير، وتحسب المتأخرات التراكمية لكل شقة،
            وتُصدر التقارير الشهرية وتنبيهات السداد دون أوراق أو التباس.
          </p>
          <div className="pub-cta">
            <Link to="/login" className="btn-primary big">
              دخول السكان
            </Link>
            <Link to="/how-it-works" className="btn-ghost big">
              كيف يعمل النظام؟
            </Link>
          </div>
        </div>
        <div className="pub-hero-media">
          <img src={heroResidentialImg} alt="عمارة سكنية حديثة" referrerPolicy="no-referrer" />
        </div>
      </section>

      <section id="features" className="pub-section">
        <h2>كل ما تحتاجه إدارة العمارة في مكان واحد</h2>
        <div className="pub-grid">
          {FEATURES.map((f) => (
            <div key={f.title} className={`pub-card ${f.featured ? 'featured' : ''}`}>
              <span className="pub-num">{f.num}</span>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="how" className="pub-section alt">
        <h2>آلية العمل في ثلاث خطوات</h2>
        <ol className="pub-steps">
          {STEPS.map((s, i) => (
            <li key={i}>
              <span>0{i + 1}</span>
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
              «اتحاد الشاغلين» إصدار مجاني من تيك بكرة لمساعدة اتحادات الشاغلين على إدارة موارد العمارة بشفافية. اقرأ{' '}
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
