import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminOnly } from '../components/Can';
import { DecisionsTab } from './DecisionsTab';
import { api, invalidate, mutate } from '../data';
import { supabase } from '../data/supabase';
import { BuildingSiteWork } from '../components/SiteWork';
import { GroupTag, UnitTarget } from '../components/UnitTarget';
import { useAnnouncements, useNotifications, useUnits } from '../hooks';
import { postAnnouncement } from '../services/announcements';
import { addAnnouncementComment, useBuildingOps } from '../services/unionOps';
import { useIsAdmin, useMyUnits, useSession } from '../store/session';
import { errorText } from '../lib/errors';

const TABS = ['announcements', 'decisions', 'alerts'] as const;

export function Notifications() {
  const { buildingId, name: userName, role } = useSession();
  const isAdmin = useIsAdmin();
  const isContractor = role === 'Contractor';
  const { unit: myUnit } = useMyUnits();

  const { list, seenAt } = useNotifications();
  const announcements = useAnnouncements();
  const ops = useBuildingOps(buildingId);

  // In the address, so a notification can open the right tab.
  const [params, setParams] = useSearchParams();
  const tab = isContractor ? 'alerts' : (TABS.find((t) => t === params.get('tab')) ?? 'announcements');
  const setTab = (t: (typeof TABS)[number]) => setParams({ tab: t }, { replace: true });
  const [annForm, setAnnForm] = useState({ title: '', body: '', groupId: '' });
  const units = useUnits();
  const [annErr, setAnnErr] = useState('');
  const [commentText, setCommentText] = useState<Record<string, string>>({});

  // When the page opened, the last time the user had seen notifications: newer ones stay marked unread.
  const [firstSeen, setFirstSeen] = useState<string | null>(null);
  if (firstSeen === null && seenAt) setFirstSeen(seenAt);

  useEffect(() => {
    if (supabase) supabase.rpc('mark_notifications_seen', { p_building: buildingId }).then(() => setTimeout(invalidate, 300));
    else import('../demo/queries').then((d) => d.markNotificationsSeen(buildingId)).then(() => setTimeout(invalidate, 300));
  }, [buildingId]);

  async function submitAnnouncement(e: FormEvent) {
    e.preventDefault();
    if (!annForm.title.trim()) return;
    setAnnErr('');
    try {
      await postAnnouncement(buildingId, annForm.title, annForm.body, annForm.groupId);
    } catch (x) {
      return setAnnErr(errorText(x, 'تعذّر النشر'));
    }
    setAnnForm({ title: '', body: '', groupId: '' });
  }

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>{isContractor ? 'الإشعارات' : 'الإعلانات والقرارات'}</h1>
          {!isContractor && <p className="page-head-sub">إعلانات العمارة بنقاش منظّم، محاضر الاجتماعات، والتنبيهات</p>}
        </div>
        {!isContractor && (
          <div className="tabs" role="tablist">
            <button type="button" className={tab === 'announcements' ? 'active' : ''} onClick={() => setTab('announcements')}>
              الإعلانات والنقاش ({announcements.length})
            </button>
            <button type="button" className={tab === 'decisions' ? 'active' : ''} onClick={() => setTab('decisions')}>
              المحاضر والقرارات ({ops.meetingDecisions.length})
            </button>
            <button type="button" className={tab === 'alerts' ? 'active' : ''} onClick={() => setTab('alerts')}>
              الإشعارات الفورية ({list.length})
            </button>
          </div>
        )}
      </header>

      {tab === 'announcements' && (
        <>
          <AdminOnly>
            <form className="panel inline" onSubmit={submitAnnouncement}>
              <h3 style={{ marginTop: 0 }}>نشر إعلان رسمي للعمارة</h3>
              <div className="stack">
                <input
                  required
                  placeholder="عنوان الإعلان"
                  value={annForm.title}
                  onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })}
                />
                <textarea
                  placeholder="التفاصيل للسكان والملاك..."
                  value={annForm.body}
                  onChange={(e) => setAnnForm({ ...annForm, body: e.target.value })}
                />
                <UnitTarget units={units} groups={ops.unitGroups} value={annForm.groupId} onChange={(groupId) => setAnnForm({ ...annForm, groupId })} />
                {annErr && <p className="error" role="alert">{annErr}</p>}
                <div className="actions">
                  <button type="submit" className="primary">
                    نشر الإعلان
                  </button>
                </div>
              </div>
            </form>
          </AdminOnly>

          {announcements.map((a) => {
            const comments = ops.announcementComments.filter((c) => c.announcementId === a.id);
            return (
              <article key={a.id} className="announcement">
                <div className="section-head" style={{ margin: '0 0 0.25rem' }}>
                  <div>
                    <strong>{a.title}</strong>
                    <span className="muted small"> · {a.date}</span>
                    <GroupTag groups={ops.unitGroups} id={a.groupId} />
                  </div>
                  <AdminOnly>
                    <button
                      type="button"
                      className="link danger"
                      onClick={() => mutate(() => api.deleteAnnouncement(a.id))}
                    >
                      حذف
                    </button>
                  </AdminOnly>
                </div>
                <p>{a.body}</p>

                <div className="comments-box">
                  {comments.map((c) => (
                    <div key={c.id} className="comment-item">
                      <span className="small">
                        <strong>{c.authorName}</strong>
                        {c.byAdmin && <span className="tag">الإدارة</span>}
                        {c.unitNumber && <span className="muted"> (وحدة {c.unitNumber})</span>}: {c.body}
                      </span>
                      <span className="muted" style={{ fontSize: '0.75rem' }}>
                        {new Date(c.createdAt).toLocaleDateString('ar-EG')}
                      </span>
                    </div>
                  ))}
                  {!isContractor && (
                    <div className="actions" style={{ marginTop: '0.5rem' }}>
                      <input
                        placeholder="أضف استفساراً أو تعليقاً منظماً..."
                        value={commentText[a.id] ?? ''}
                        onChange={(e) => setCommentText((p) => ({ ...p, [a.id]: e.target.value }))}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const txt = (commentText[a.id] ?? '').trim();
                          if (!txt) return;
                          addAnnouncementComment(buildingId, {
                            announcementId: a.id,
                            authorName: userName || (isAdmin ? 'مدير الاتحاد' : 'عضو'),
                            unitNumber: myUnit,
                            body: txt,
                          });
                          setCommentText((p) => ({ ...p, [a.id]: '' }));
                        }}
                      >
                        تعليق
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}

          {!announcements.length && (
            <div className="empty-state">
              <p>لا توجد إعلانات منشورة حالياً.</p>
            </div>
          )}
        </>
      )}

      {tab === 'decisions' && <DecisionsTab />}

      {tab === 'alerts' && (
        <>
          {!isContractor && <BuildingSiteWork />}
          {list.map((n) => (
            <article key={n.id} className={`notif ${firstSeen && n.created_at > firstSeen ? 'unread' : ''}`}>
              <strong>{n.title}</strong>
              <span className="muted small num"> · {new Date(n.created_at).toLocaleString('ar-EG')}</span>
              {n.body && <p>{n.body}</p>}
              {n.link && !['/notifications', '/notifications?tab=alerts'].includes(n.link) && <Link to={n.link}>افتح</Link>}
            </article>
          ))}
          {!list.length && (
            <div className="empty-state">
              <p>لا توجد إشعارات مسجّلة حتى الآن.</p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
