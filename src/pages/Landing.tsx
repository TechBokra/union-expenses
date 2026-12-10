import { Link } from 'react-router-dom';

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
        <a href="/#features">المميزات</a>
        <a href="/#how">إزاي بيشتغل</a>
        <Link to="/policy">سياسة الاستخدام</Link>
        <a href="/#about">عن الشركة</a>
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
      <small>© {new Date().getFullYear()} TechBokra</small>
    </footer>
  );
}

export function Landing() {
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
            <a href="#how" className="btn-ghost big">
              بيشتغل إزاي؟
            </a>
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
        <h2>عن TechBokra</h2>
        <p className="pub-lead">
          TechBokra بتبني أدوات رقمية بسيطة بتحل مشاكل يومية حقيقية. «اتحاد الشاغلين» إصدار مجاني معمول عشان يساعد اتحادات الشاغلين في
          مصر يديروا فلوس العمارة بشفافية، ويخلّي كل ساكن عارف حقه وواجبه.
        </p>
        <p className="pub-lead">
          اقرأ <Link to="/policy">سياسة الاستخدام والخصوصية</Link> عشان تعرف بنتعامل مع بياناتك إزاي.
        </p>
      </section>
      <PublicFooter />
    </div>
  );
}
