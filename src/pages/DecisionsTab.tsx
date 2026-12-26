import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AdminOnly } from '../components/Can';
import { MinutesSent } from '../components/MinutesSent';
import { useBuilding } from '../hooks';
import { localDate } from '../lib/today';
import { markMinutesSent } from '../services/decisions';
import { addMeetingDecision, castDecisionVote, deleteMeetingDecision, useBuildingOps } from '../services/unionOps';
import { useIsAdmin, useMyUnits, useSession } from '../store/session';
import { ask } from '../services/ask';
import { DateInput } from '../components/DateInput';

/** Written minutes. Votes now have their own page (Votes.tsx); polls attached to older minutes still show and work here. */
export function DecisionsTab() {
  const { buildingId, name: userName, userId, role } = useSession();
  const isAdmin = useIsAdmin();
  const isContractor = role === 'Contractor';
  const { units: myUnits } = useMyUnits();
  // One vote per unit: someone with three units votes once for each.
  const voterKeys = myUnits.length ? myUnits.map((u) => `وحدة ${u.unitNumber}`) : [userId || 'member'];
  const ops = useBuildingOps(buildingId);
  const unitCount = useBuilding()?.unitCount ?? 0;
  const [decisionForm, setDecisionForm] = useState(() => ({ title: '', meetingDate: localDate(), attendeesSummary: '', decisionsText: '' }));
  const [showDecisionForm, setShowDecisionForm] = useState(false);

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
        createdBy: userName || 'رئيس الاتحاد',
      },
      { name: userName || 'مدير الاتحاد', role: 'مدير الاتحاد' },
    );
    setDecisionForm({
      title: '',
      meetingDate: localDate(),
      attendeesSummary: '',
      decisionsText: '',
    });
    setShowDecisionForm(false);
  }

  return (
    <>
    <p className="small">
      الاستطلاعات واجتماعات الجمعية العمومية بقى لها صفحة لوحدها: <Link to="/votes">التصويت</Link>.
    </p>
    <AdminOnly>
      <div className="actions" style={{ marginBottom: '1rem' }}>
        <button type="button" className="primary" onClick={() => setShowDecisionForm((v) => !v)}>
          {showDecisionForm ? 'إخفاء النموذج' : '+ توثيق محضر اجتماع'}
        </button>
      </div>
      {showDecisionForm && (
        <form className="panel inline" onSubmit={submitDecision}>
          <h3 style={{ marginTop: 0 }}>محضر اجتماع / قرار جديد</h3>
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
              <DateInput
                value={decisionForm.meetingDate}
                onChange={(v) => setDecisionForm({ ...decisionForm, meetingDate: v })}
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
                    onClick={() => ask(`حذف محضر «${d.title}»؟`, () => deleteMeetingDecision(buildingId, d.id))}
                  >
                    حذف
                  </button>
                </AdminOnly>
              </div>
              {d.decisionsText && (
                <p style={{ whiteSpace: 'pre-line', margin: '0.5rem 0', color: 'var(--ink)' }}>{d.decisionsText}</p>
              )}

              <MinutesSent sentOn={d.sentOn} note={d.sentNote} earliest={d.meetingDate} isAdmin={isAdmin} onSave={(on, note) => markMinutesSent(buildingId, d, on, note)} />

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
  );
}

/** Yes / no / abstain bars, how many units voted, and the current outcome. One vote per unit. */
function PollResults({ yes, no, abstain, unitCount }: { yes: number; no: number; abstain: number; unitCount: number }) {
  const total = yes + no + abstain;
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const outcome =
    total === 0 ? 'لم يصوّت أحد بعد' : yes > no ? 'النتيجة الحالية: أغلبية موافقة' : no > yes ? 'النتيجة الحالية: أغلبية رافضة' : 'النتيجة الحالية: تعادل';
  const rows: [string, number, string][] = [
    ['موافق', yes, 'var(--good)'],
    ['غير موافق', no, 'var(--bad)'],
    ['ممتنع', abstain, 'var(--line-strong)'],
  ];
  return (
    <div style={{ margin: '0.4rem 0 0.7rem' }}>
      {rows.map(([label, n, color]) => (
        <div key={label} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', margin: '0.2rem 0' }}>
          <span style={{ width: '5.5rem' }} className="small">
            {label}
          </span>
          <div style={{ flex: 1, background: 'var(--surface-subtle)', borderRadius: 6, height: 10, overflow: 'hidden' }}>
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
