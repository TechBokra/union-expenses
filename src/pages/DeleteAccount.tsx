import { Link } from 'react-router-dom';
import { useContent } from '../services/siteContent';
import { PublicFooter, PublicHeader } from './Landing';

/** Public page on deleting an account. The app stores ask for a link that opens without signing in. */
export function DeleteAccount() {
  const { whatsapp } = useContent('contact');
  return (
    <div className="pub">
      <PublicHeader />
      <section className="pub-section policy">
        <h1>حذف حسابك من تطبيق اتحاد الشاغلين</h1>
        <h2>إزاي تطلب الحذف</h2>
        <ul>
          <li>
            ادخل على <Link to="/account">صفحة حسابي</Link>، دوس «حذف حسابي»، وابعت الطلب.
          </li>
          <li>إدارة الموقع بتراجع الطلب وتمسح الحساب. تقدر تسحب الطلب طول ما هو لسه متنفذش.</li>
          <li>
            مش قادر تدخل؟{' '}
            {whatsapp ? (
              <a href={`https://wa.me/${whatsapp}?text=${encodeURIComponent('عايز أحذف حسابي من تطبيق اتحاد الشاغلين. إيميلي: ')}`} target="_blank" rel="noreferrer">
                ابعتلنا على واتساب
              </a>
            ) : (
              'كلّم إدارة الموقع'
            )}
            ، وهنتأكد إن الحساب بتاعك الأول.
          </li>
          <li>لو إنت المدير الوحيد لعمارة أو كمبوند، لازم الإدارة تتنقل لحد تاني قبل الحذف.</li>
        </ul>
        <h2>إيه اللي بيتمسح</h2>
        <ul>
          <li>حسابك وإيميلك وكلمة المرور، وعضويتك في كل العمارات والكمبوندات، وملاحظاتك وطلباتك.</li>
          <li>اسمك من على تعليقاتك وبلاغات الصيانة بتاعتك.</li>
        </ul>
        <h2>إيه اللي بيفضل</h2>
        <ul>
          <li>المدفوعات وصور التحويل وسجل الأحداث بتفضل في حسابات العمارة لأنها حق كل السكان، وممكن يفضل اسمك مكتوب فيها.</li>
        </ul>
      </section>
      <PublicFooter />
    </div>
  );
}
