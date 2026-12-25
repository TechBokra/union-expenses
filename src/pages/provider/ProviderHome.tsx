import { useState } from 'react';
import { JobUpdates } from '../../components/JobUpdates';
import { JobUpdateSheet, type UpdateSheetProps } from '../../components/JobUpdateSheet';
import { useSomeRows } from '../../components/MoreRows';
import { fmtDay, num } from '../../lib/dates';
import { PRIORITIES, type ProviderJob } from '../../services/jobs';
import { MAINT_PRIORITY_LABEL } from '../../types';
import { Due, StatusTag } from '../jobs/parts';
import { BuildingPills, useMyWork } from './parts';

/** First screen of a maintenance company, a cleaner or a guard: what to do now, with one big button for each step. */
export function ProviderHome() {
  const { all, here } = useMyWork();
  const [sheet, setSheet] = useState<Omit<UpdateSheetProps, 'onClose'> | null>(null);
  const [sent, setSent] = useState('');
  const doneRows = useSomeRows(here?.jobs.filter((j) => j.status === 'resolved') ?? []);
  if (!all) return <p className="center">جارٍ التحميل...</p>;

  const rank = (j: ProviderJob) => PRIORITIES.findIndex((p) => p.key === j.priority);
  const jobs = here?.jobs ?? [];
  const todo = jobs
    .filter((j) => j.status === 'new' || j.status === 'in_progress')
    .sort((a, b) => rank(a) - rank(b) || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.createdAt.localeCompare(b.createdAt));
  const waiting = jobs.filter((j) => j.status === 'review');
  const done = jobs.filter((j) => j.status === 'resolved');
  const daily = here?.kind === 'cleaning' || here?.kind === 'security';

  const open = (j: ProviderJob, s: Omit<UpdateSheetProps, 'onClose' | 'job' | 'price'>) => {
    setSent('');
    setSheet({ ...s, job: { id: j.id, buildingId: here!.buildingId, title: j.title }, price: daily ? 'folded' : 'shown' });
  };

  const card = (j: ProviderJob) => (
    <article key={j.id} className={`panel provider-job ${j.priority}`}>
      <div className="section-head" style={{ margin: 0 }}>
        <h3>{j.title}</h3>
        <span className={j.priority === 'urgent' ? 'bad-text' : 'muted'}>{MAINT_PRIORITY_LABEL[j.priority]}</span>
      </div>
      <p className="muted">
        {j.unitNumber ? `وحدة ${j.unitNumber}` : 'مكان مشترك في العمارة'}
        {j.dueDate && <> · <Due job={j} /></>} · <StatusTag job={j} />
      </p>
      {j.description && <p style={{ whiteSpace: 'pre-line' }}>{j.description}</p>}
      {j.photoUrl && (
        <a href={j.photoUrl} target="_blank" rel="noreferrer" className="proof-thumb">
          <img src={j.photoUrl} alt={j.title} />
        </a>
      )}
      <JobUpdates list={j.updates} />
      <div className="actions stretch">
        {j.status === 'new' && (
          <button type="button" className="primary large" onClick={() => open(j, { status: 'in_progress', title: 'بدأت الشغل', hint: 'تقدر تبعت على طول من غير صورة ولا كتابة.', button: 'بدأت' })}>
            بدأت الشغل
          </button>
        )}
        {j.status === 'in_progress' && (
          <button type="button" className="primary large" onClick={() => open(j, { status: 'review', title: 'خلصت الشغل', hint: 'صوّر الشغل بعد ما خلص، والإدارة هتراجعه.', button: 'خلصت' })}>
            خلصت الشغل
          </button>
        )}
        <button type="button" className="large" onClick={() => open(j, { title: 'رسالة للإدارة', button: 'ابعت' })}>
          {daily ? 'ملاحظة أو صورة' : 'سعر أو ملاحظة أو صورة'}
        </button>
      </div>
    </article>
  );

  return (
    <section className="provider">
      <header className="page-head">
        <div>
          <h1>شغلي</h1>
          <p className="page-head-sub">{todo.length ? `${num(todo.length)} شغل مطلوب منك` : 'مفيش شغل مطلوب منك دلوقتي'}</p>
        </div>
      </header>
      <BuildingPills all={all} />
      {sent && <p className="ok" role="status">{sent}</p>}
      {todo.map(card)}
      {!todo.length && (
        <div className="empty-state">
          <p>أول ما الإدارة تديك شغل هيظهر هنا، وهيوصلك إشعار.</p>
        </div>
      )}
      {waiting.length > 0 && (
        <>
          <div className="section-head">
            <h3>خلصته ومستني مراجعة الإدارة</h3>
          </div>
          {waiting.map(card)}
        </>
      )}
      {done.length > 0 && (
        <details className="more panel job-more">
          <summary>شغل خلص واتقفل ({num(done.length)})</summary>
          <ul className="rows flat">
            {doneRows.shown.map((j) => (
              <li key={j.id}>
                <div>
                  <strong>{j.title}</strong>
                  <small>{fmtDay(j.updatedAt)}</small>
                </div>
                <StatusTag job={j} />
              </li>
            ))}
          </ul>
          {doneRows.more}
        </details>
      )}
      {sheet && <JobUpdateSheet {...sheet} onSent={() => setSent('وصل للإدارة.')} onClose={() => setSheet(null)} />}
    </section>
  );
}
