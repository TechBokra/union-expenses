import { supabase } from '../data/supabase';
import { useContent } from '../services/siteContent';

/** What a suspended or cancelled account sees instead of the app. */
export function AccountBlocked() {
  const { whatsapp } = useContent('contact');
  return (
    <div className="auth">
      <div className="panel stack">
        <img src="/logo.svg" alt="" className="auth-logo" />
        <h1>الحساب ده متوقف</h1>
        <p>الحساب اتوقف أو اتلغى من إدارة الموقع، فمش هينفع تفتح بيانات العمارة منه. لو ده غلط أو عايز تشغله تاني كلّمنا.</p>
        {whatsapp && (
          <a className="btn-primary" href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer">
            كلّمنا على واتساب
          </a>
        )}
        <button type="button" className="link" onClick={() => supabase!.auth.signOut()}>
          تسجيل الخروج
        </button>
      </div>
    </div>
  );
}
