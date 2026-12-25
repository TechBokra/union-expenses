import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminOnly } from '../components/Can';
import { api, invalidate, mutate } from '../data';
import { supabase } from '../data/supabase';
import { GroupTag, UnitTarget } from '../components/UnitTarget';
import { useAnnouncements, useBuilding, useNotifications, useUnits } from '../hooks';
import { postAnnouncement } from '../services/announcements';
import {
  addAnnouncementComment,
  addMeetingDecision,
  castDecisionVote,
  deleteMeetingDecision,
  useBuildingOps,
} from '../services/unionOps';
import { useIsAdmin, useMyUnits, useSession } from '../store/session';
import { localDate } from '../lib/today';
import { errorText } from '../lib/errors';

const TABS = ['announcements', 'decisions', 'alerts'] as const;

export function Notifications() {
  const { buildingId, name: userName, userId, role } = useSession();
  const isAdmin = useIsAdmin();
  const isContractor = role === 'Contractor';
  const { unit: myUnit, units: myUnits } = useMyUnits();
  // One vote per unit: someone with three units votes once for each.
  const voterKeys = myUnits.length ? myUnits.map((u) => `وحدة ${u.unitNumber}`) : [userId || 'member'];

  const { list, seenAt } = useNotifications();
  const announcements = useAnnouncements();
  const ops = useBuildingOps(buildingId);
  const unitCount = useBuilding()?.unitCount ?? 0;

  // In the address, so a notification can open the right tab.
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t === params.get('tab')) ?? 'announcements';
  const setTab = (t: (typeof TABS)[number]) => setParams({ tab: t }, { replace: true });
  const [annForm, setAnnForm] = useState({ title: '', body: '', groupId: '' });
  const units = useUnits();
  const [annErr, setAnnErr] = useState('');
  const [commentText, setCommentText] = useState<Record<string, string>>({});
  const [decisionForm, setDecisionForm] = useState(() => ({
    title: '',
    meetingDate: localDate(),
    attendeesSummary: '',
    decisionsText: '',
    pollQuestion: '',
  }));
  const [showDecisionForm, setShowDecisionForm] = useState(false);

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

  function submitDecision(e: FormEvent) {
    e.preventDefault();
    if (!decisionForm.title.trim()) return;
    addMeetingDecision(
      buildingId,
      {
        title: decisionForm.title.trim(),
        meetingDate: decisionForm.meetingDate,
        attendeesSummary: decisionForm.attendeesSummary.trim() || 'أعضاء الاتحاد',
        decisionsText: decisionForm.decisionsText.trim(),
        pollQuestion: decisionForm.pollQuestion.trim() || undefined,
        createdBy: userName || 'رئيس الاتحاد',
      },
      { name: userName || 'مدير الاتحاد', role: 'مدير الاتحاد' },
    );
    setDecisionForm({
      title: '',
      meetingDate: localDate(),
      attendeesSummary: '',
      decisionsText: '',
      pollQuestion: '',
    });
    setShowDecisionForm(false);
  }

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>الإعلانات والقرارات</h1>
          <p className="page-head-sub">إعلانات العمارة بنقاش منظّم، محاضر الجمعية العمومية والتصويت، والتنبيهات</p>
        </div>
        <div className="tabs" role="tablist">
          <button type="button" className={tab === 'announcements' ? 'active' : ''} onClick={() => setTab('announcements')}>
            الإعلانات والنقاش ({announcements.length})
          </button>
          <button type="button" className={tab === 'decisions' ? 'active' : ''} onClick={() => setTab('decisions')}>
            المحاضر والتصويت ({ops.meetingDecisions.length})
          </button>
          <button type="button" className={tab === 'alerts' ? 'active' : ''} onClick={() => setTab('alerts')}>
            الإشعارات الفورية ({list.length})
          </button>
        </div>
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

      {tab === 'decisions' && (
        <>
          <AdminOnly>
            <div className="actions" style={{ marginBottom: '1rem' }}>
              <button type="button" className="primary" onClick={() => setShowDecisionForm((v) => !v)}>
                {showDecisionForm ? 'إخفاء النموذج' : '+ توثيق محضر اجتماع / طرح تصويت'}
              </button>
            </div>
            {showDecisionForm && (
              <form className="panel inline" onSubmit={submitDecision}>
                <h3 style={{ marginTop: 0 }}>محضر اجتماع الجمعية العمومية / قرار جديد</h3>
                <div className="grid2">
                  <label>
                    عنوان المحضر / القرار
                    <input
                      required
                      placeholder="مثال: اجتماع مناقشة صيانة المصعد"
                      value={decisionForm.title}
                      onChange={(e) => setDecisionForm({ ...decisionForm, title: e.target.value })}
                    />
                  </label>
                  <label>
                    تاريخ الاجتماع
                    <input
                      type="date"
                      value={decisionForm.meetingDate}
                      onChange={(e) => setDecisionForm({ ...decisionForm, meetingDate: e.target.value })}
                    />
                  </label>
                  <label className="span2">
                    ملخص الحضور
                    <input
                      placeholder="مثال: حضور 8 من 12 وحدة"
                      value={decisionForm.attendeesSummary}
                      onChange={(e) => setDecisionForm({ ...decisionForm, attendeesSummary: e.target.value })}
                    />
                  </label>
                  <label className="span2">
                    نصوص القرارات والتوصيات
                    <textarea
                      placeholder="اكتب بنود القرارات المتفق عليها..."
                      value={decisionForm.decisionsText}
                      onChange={(e) => setDecisionForm({ ...decisionForm, decisionsText: e.target.value })}
                    />
                  </label>
                  <label className="span2">
                    بند تصويت إلكتروني للأعضاء (اختياري)
                    <input
                      placeholder="مثال: هل توافق على تجديد بوابة الجراج؟"
                      value={decisionForm.pollQuestion}
                      onChange={(e) => setDecisionForm({ ...decisionForm, pollQuestion: e.target.value })}
                    />
                  </label>
                </div>
                <div className="actions">
                  <button type="submit" className="primary">
                    حفظ ونشر المحضر
                  </button>
                </div>
              </form>
            )}
          </AdminOnly>

          {ops.meetingDecisions.length ? (
            <div className="stack">
              {ops.meetingDecisions.map((d) => {
                const voteValues = Object.values(d.votes);
                const yesCount = voteValues.filter((v) => v === 'yes').length;
                const noCount = voteValues.filter((v) => v === 'no').length;
                const absCount = voteValues.filter((v) => v === 'abstain').length;

                return (
                  <article key={d.id} className="panel">
                    <div className="section-head" style={{ margin: '0 0 0.4rem' }}>
                      <div>
                        <h3 style={{ margin: 0 }}>{d.title}</h3>
                        <p className="small muted" style={{ margin: '0.15rem 0 0' }}>
                          بتاريخ <span className="num">{d.meetingDate}</span> · {d.attendeesSummary} · بواسطة {d.createdBy}
                        </p>
                      </div>
                      <AdminOnly>
                        <button
                          type="button"
                          className="link danger"
                          onClick={() => confirm(`حذف محضر «${d.title}»؟`) && deleteMeetingDecision(buildingId, d.id)}
                        >
                          حذف
                        </button>
                      </AdminOnly>
                    </div>
                    {d.decisionsText && (
                      <p style={{ whiteSpace: 'pre-line', margin: '0.5rem 0', color: 'var(--ink)' }}>{d.decisionsText}</p>
                    )}

                    {d.pollQuestion && (
                      <div className="poll-box">
                        <strong>تصويت الأعضاء: {d.pollQuestion}</strong>
                        <PollResults yes={yesCount} no={noCount} abstain={absCount} unitCount={unitCount} />
                        {!isContractor && voterKeys.map((voterKey) => {
                          const myVote = d.votes[voterKey];
                          return (
                          <div key={voterKey}>
                          {(myVote || voterKeys.length > 1) && (
                            <p className="small" style={{ margin: '0.5rem 0 0.4rem' }}>
                              {voterKeys.length > 1 ? `صوت ${voterKey}` : 'صوتك'}:{' '}
                              <strong>{myVote === 'yes' ? 'موافق' : myVote === 'no' ? 'غير موافق' : myVote ? 'ممتنع' : 'لسه'}</strong>
                              {myVote && ' (تقدر تغيّره في أي وقت)'}
                            </p>
                          )}
                          <div className="actions">
                            {(
                              [
                                ['yes', 'موافق'],
                                ['no', 'غير موافق'],
                                ['abstain', 'ممتنع'],
                              ] as const
                            ).map(([choice, label]) => (
                              <button
                                key={choice}
                                type="button"
                                className={myVote === choice ? 'primary' : ''}
                                onClick={() => castDecisionVote(buildingId, d.id, voterKey, choice)}
                              >
                                {label} {myVote === choice ? '✓' : ''}
                              </button>
                            ))}
                          </div>
                          </div>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="empty-state">
              <p>لم تُسجَّل محاضر اجتماعات أو قرارات بعد.</p>
            </div>
          )}
        </>
      )}

      {tab === 'alerts' && (
        <>
          {list.map((n) => (
            <article key={n.id} className={`notif ${firstSeen && n.created_at > firstSeen ? 'unread' : ''}`}>
              <strong>{n.title}</strong>
              <span className="muted small num"> · {new Date(n.created_at).toLocaleString('ar-EG')}</span>
              {n.body && <p>{n.body}</p>}
              {n.link && n.link !== '/notifications' && <Link to={n.link}>افتح</Link>}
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

/** Yes / no / abstain bars, how many units voted, and the current outcome. One vote per unit. */
function PollResults({ yes, no, abstain, unitCount }: { yes: number; no: number; abstain: number; unitCount: number }) {
  const total = yes + no + abstain;
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const outcome =
    total === 0 ? 'لم يصوّت أحد بعد' : yes > no ? 'النتيجة الحالية: أغلبية موافقة' : no > yes ? 'النتيجة الحالية: أغلبية رافضة' : 'النتيجة الحالية: تعادل';
  const rows: [string, number, string][] = [
    ['موافق', yes, 'var(--good, #16a34a)'],
    ['غير موافق', no, 'var(--bad, #dc2626)'],
    ['ممتنع', abstain, '#94a3b8'],
  ];
  return (
    <div style={{ margin: '0.4rem 0 0.7rem' }}>
      {rows.map(([label, n, color]) => (
        <div key={label} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', margin: '0.2rem 0' }}>
          <span style={{ width: '5.5rem' }} className="small">
            {label}
          </span>
          <div style={{ flex: 1, background: '#e6eeec', borderRadius: 6, height: 10, overflow: 'hidden' }}>
            <div style={{ width: `${pct(n)}%`, background: color, height: '100%' }} />
          </div>
          <span className="small num" style={{ width: '4.5rem', textAlign: 'end' }}>
            {n} ({pct(n)}%)
          </span>
        </div>
      ))}
      <p className="small muted num" style={{ margin: '0.35rem 0 0' }}>
        صوّتت {total}
        {unitCount ? ` من ${unitCount} وحدة (مشاركة ${Math.round((total / unitCount) * 100)}%)` : ' وحدة'} · صوت واحد لكل وحدة · <strong>{outcome}</strong>
      </p>
    </div>
  );
}
