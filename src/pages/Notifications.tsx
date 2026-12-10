import { useEffect, useRef } from 'react';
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
        <h1>الإشعارات</h1>
      </header>
      {!supabase && <p className="muted">الإشعارات متاحة في النسخة المتصلة بالإنترنت.</p>}
      {list.map((n) => (
        <article key={n.id} className={`notif ${firstSeen.current && n.created_at > firstSeen.current ? 'unread' : ''}`}>
          <strong>{n.title}</strong>
          <small className="muted"> · {new Date(n.created_at).toLocaleString('ar-EG')}</small>
          {n.body && <p>{n.body}</p>}
        </article>
      ))}
      {supabase && !list.length && <p className="muted">لا توجد إشعارات بعد.</p>}
    </section>
  );
}
