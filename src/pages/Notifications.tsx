import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { invalidate } from '../data';
import { supabase } from '../data/supabase';
import { useNotifications } from '../hooks';
import { useSession } from '../store/session';

export function Notifications() {
  const buildingId = useSession((s) => s.buildingId);
  const { list, seenAt } = useNotifications();
  const firstSeen = useRef<string | null>(null);
  if (firstSeen.current === null && seenAt) firstSeen.current = seenAt;

  useEffect(() => {
    // mark as read once opened (keep the highlight for this visit)
    supabase?.rpc('mark_notifications_seen', { p_building: buildingId }).then(() => setTimeout(invalidate, 300));
  }, [buildingId]);

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>الإشعارات</h1>
          <p className="page-head-sub">تنبيهات المصروفات وإعلانات اتحاد الشاغلين</p>
        </div>
      </header>
      {!supabase && (
        <div className="empty-state">
          <p>الإشعارات الفورية متاحة عند ربط النسخة المتصلة بالإنترنت (Supabase). يمكنك متابعة إعلانات العمارة من الصفحة الرئيسية.</p>
          <Link to="/" className="btn-ghost">
            الانتقال للرئيسية
          </Link>
        </div>
      )}
      {list.map((n) => (
        <article key={n.id} className={`notif ${firstSeen.current && n.created_at > firstSeen.current ? 'unread' : ''}`}>
          <strong>{n.title}</strong>
          <span className="muted small num"> · {new Date(n.created_at).toLocaleString('ar-EG')}</span>
          {n.body && <p>{n.body}</p>}
        </article>
      ))}
      {supabase && !list.length && (
        <div className="empty-state">
          <p>لا توجد إشعارات مسجّلة حتى الآن.</p>
        </div>
      )}
    </section>
  );
}
