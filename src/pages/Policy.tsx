import { Link } from 'react-router-dom';
import { useContent } from '../services/siteContent';
import { PublicFooter, PublicHeader } from './Landing';

export function Policy() {
  const { sections } = useContent('policy');
  return (
    <div className="pub">
      <PublicHeader />
      <section className="pub-section policy">
        <h1>سياسة الاستخدام والخصوصية</h1>
        {sections.map(({ title, items }, i) => (
          <div key={i}>
            <h2>{title}</h2>
            <ul>
              {items.map((t, j) => (
                <li key={j}>{t}</li>
              ))}
            </ul>
          </div>
        ))}
        <p>
          <Link to="/delete-account">إزاي تحذف حسابك</Link>
        </p>
      </section>
      <PublicFooter />
    </div>
  );
}
