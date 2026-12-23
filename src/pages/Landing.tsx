import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import heroResidentialImg from '../assets/images/hero_residential_building_1796933957565.jpg';

const SECTION_OF: Record<string, string> = { '/features': 'features', '/how-it-works': 'how', '/about': 'about' };
const CURRENT_YEAR = new Date().getFullYear();

const FEATURES = [
  {
    num: '01',
    title: 'فصل حقيقي بين صندوق الإقامة وصندوق الملاك',
    text: 'فصل تلقائي بين مصروفات التشغيل اليومي (على الساكن أو المستأجر) ومصروفات الأصول والترميم (على المالك)، مع تصنيف الشقق والمحلات وحالة الإشغال.',
    featured: true,
  },
  {
    num: '02',
    title: 'مجاني لعمارة واحدة + بدون إجبار على تحميل تطبيق',
    text: 'يعمل فوراً من المتصفح على الجوال والكمبيوتر، مع رابط كشف حساب وسداد سريع للوحدة عبر واتساب دون اشتراكات شهرية أو رسوم SMS.',
  },
  {
    num: '03',
    title: 'إثبات تحويل إنستاباي وإيصالات QR رقمية',
    text: 'يرفق الساكن صورة التحويل لاعتمادها من أمين الصندوق، ويصدر تلقائياً إيصال مرقّم برمز تحقق QR مع تتبع الخزينة النقدية والحساب البنكي.',
  },
  {
    num: '04',
    title: 'أرصدة افتتاحية وكشف حساب تفصيلي لكل وحدة',
    text: 'ابدأ الانتقال من دفاتر الورق أو الإكسل خلال دقائق بإدخال الأرصدة الافتتاحية للخزينة والوحدات، وشارك كشف الحساب PDF أو واتساب.',
  },
  {
    num: '05',
    title: 'بلاغات الصيانة ودليل الصنايعية والطوارئ',
    text: 'يرفع السكان بلاغات الأعطال بالصور لمتابعة الإصلاح وترحيل تكلفتها كمصروف، مع دليل مشترك لفنيي العمارة وأرقام الطوارئ.',
  },
  {
    num: '06',
    title: 'مجلس إدارة، 3 مراجعي حسابات، وسجل أحداث',
    text: 'توثيق محاضر الجمعية العمومية والتصويت الإلكتروني، وتعيين حتى 3 مراجعي حسابات للاطلاع فقط، وسجل أحداث غير قابل للتعديل.',
  },
];

const STEPS = [
  'يؤسس أمين الصندوق بيانات العمارة، ويدخل الأرصدة الافتتاحية، ويحدد اشتراك الإقامة ومساهمة الملاك لكل شقة أو محل تجاري.',
  'تُرسل تذكيرات الواتساب المفصّلة مع رابط كشف الحساب وبيانات إنستاباي، أو يدخل السكان بكود دعوة خاص للوحدة.',
  'يرسل الساكن صورة التحويل أو بلاغ الصيانة، وتصدر الإدارة إيصالات QR الرقمية والتقارير السنوية والحساب الختامي بضغطة زر.',
];

export function PublicHeader() {
  return (
    <header className="pub-head">
      <Link to="/" className="pub-brand">
        اتحاد الشاغلين
      </Link>
      <nav aria-label="التنقل العام">
        <Link to="/search">ابحث عن عمارتك</Link>
        <Link to="/features">المميزات</Link>
        <Link to="/how-it-works">آلية العمل</Link>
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
          <span className="pub-kicker">مجاني لعمارة واحدة · باقات للشركات ومديري أكتر من عمارة</span>
          <h1>حسابات عمارتك واضحة بين الساكن والمالك</h1>
          <p>
            منصة عربية منضبطة لإدارة اتحاد الشاغلين تعمل مباشرة من المتصفح: تفصل صندوق الإقامة عن صندوق الملاك، تصدر إيصالات
            QR وتنبيهات واتساب مجانية، وتقدّم كشوف حساب وتقارير ختامية وسجل أحداث كامل للشفافية.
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
        <h2>لماذا تختار عمارتك منصة اتحاد الشاغلين؟</h2>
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
