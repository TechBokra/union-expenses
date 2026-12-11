import { Link } from 'react-router-dom';
import { upgradeUrl } from '../services/plans';
import { PublicFooter, PublicHeader } from './Landing';

const PLANS = [
  {
    key: 'free',
    name: 'المجانية',
    price: 'مجاناً',
    who: 'لاتحاد شاغلين عمارة واحدة',
    items: ['عمارة واحدة بكل المميزات', 'عدد غير محدود من السكان والوحدات', 'إيصالات QR وتقارير PDF', 'تقرير الجمعية العمومية السنوي'],
  },
  {
    key: 'pro',
    name: 'المميزة',
    price: 'حسب عدد العمارات',
    who: 'لمدير بيدير أكتر من عمارة',
    items: ['حتى 5 عمارات من حساب واحد', 'لوحة واحدة تلخّص كل العمارات', 'كل مميزات المجانية', 'دعم على واتساب'],
    featured: true,
  },
  {
    key: 'company',
    name: 'الشركات',
    price: 'سعر خاص',
    who: 'لشركات إدارة العقارات والكمبوندات',
    items: ['عدد العمارات حسب الاتفاق', 'لوحة الشركة لكل العمارات', 'مساعدة في نقل البيانات القديمة', 'أولوية في الدعم'],
  },
];

export function Pricing() {
  return (
    <div className="pub">
      <PublicHeader />
      <section className="pub-section">
        <h1 style={{ textAlign: 'center' }}>الباقات</h1>
        <p style={{ textAlign: 'center' }} className="muted">
          ابدأ مجاناً بعمارة واحدة. لما تحتاج تدير أكتر من عمارة، كلّمنا على واتساب ونفعّل لك الباقة في نفس اليوم.
        </p>
        <div className="pub-grid" style={{ marginTop: '1.5rem' }}>
          {PLANS.map((p) => (
            <div key={p.key} className="pub-card" style={p.featured ? { borderColor: 'var(--accent)', borderWidth: 2 } : undefined}>
              <h3>{p.name}</h3>
              <strong style={{ fontSize: '1.3rem' }}>{p.price}</strong>
              <p>{p.who}</p>
              <ul style={{ margin: 0, paddingInlineStart: '1.2rem', lineHeight: 1.9 }}>
                {p.items.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
              {p.key === 'free' ? (
                <Link to="/admin" className="btn-primary" style={{ marginTop: 'auto' }}>
                  سجّل عمارتك
                </Link>
              ) : (
                <a href={upgradeUrl(`باقة ${p.name}`)} target="_blank" rel="noreferrer" className="btn-primary" style={{ marginTop: 'auto' }}>
                  اطلب الباقة على واتساب
                </a>
              )}
            </div>
          ))}
        </div>
        <p className="muted small" style={{ textAlign: 'center', marginTop: '1.5rem' }}>
          الدفع حالياً بالتحويل (إنستاباي أو فودافون كاش أو بنكي)، وبعدها بنفعّل الباقة على حسابك.
        </p>
      </section>
      <PublicFooter />
    </div>
  );
}
