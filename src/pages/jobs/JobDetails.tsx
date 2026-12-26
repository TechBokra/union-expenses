import { useState } from 'react';
import { JobUpdates } from '../../components/JobUpdates';
import { JobUpdateSheet, type UpdateSheetProps } from '../../components/JobUpdateSheet';
import { useSave } from '../../components/MoneyFields';
import { Sheet } from '../../components/Sheet';
import { fmtDay } from '../../lib/dates';
import { localDate } from '../../lib/today';
import { money } from '../../services/export';
import { approvalProblem, isForAssembly, useJobUpdates } from '../../services/jobs';
import { deleteMaintenanceTicket, useBuildingOps } from '../../services/unionOps';
import { useCanInspectAll, useIsAdmin } from '../../store/session';
import { MAINT_CATEGORY_LABEL, MAINT_PRIORITY_LABEL, type MaintenanceTicket } from '../../types';
import { ApprovalText, StatusTag } from './parts';
import { AssemblySheet, JobCostSheet, JobSheet, saveTicket } from './sheets';
import { ask } from '../../services/ask';

type Step = 'edit' | 'cost' | 'assembly' | Omit<UpdateSheetProps, 'job' | 'onClose' | 'onSent'>;

/** Everything about one job or report. Admins run it from here; residents read the main facts only. */
export function JobDetails({ job, onClose }: { job: MaintenanceTicket; onClose: () => void }) {
  const isAdmin = useIsAdmin();
  const canInspect = useCanInspectAll();
  const ops = useBuildingOps(job.buildingId);
  const updates = useJobUpdates(job.id, canInspect);
  const provider = ops.serviceContacts.find((c) => c.id === job.providerId);
  const hasAccount = !!provider?.userId && !provider.endedOn;
  const [step, setStep] = useState<Step | null>(null);
  const { busy, err, save } = useSave(() => {});
  const problem = approvalProblem(job, ops.budgets, Number(localDate().slice(0, 4)), true);

  if (step === 'edit') return <JobSheet initial={job} onClose={() => setStep(null)} />;
  if (step === 'cost') return <JobCostSheet job={job} onClose={() => setStep(null)} />;
  if (step === 'assembly') return <AssemblySheet job={job} onClose={() => setStep(null)} />;
  if (step) return <JobUpdateSheet {...step} job={job} onClose={() => setStep(null)} />;

  const facts: [string, React.ReactNode][] = [
    ['الحالة', <StatusTag key="s" job={job} />],
    ['درجة الاستعجال', MAINT_PRIORITY_LABEL[job.priority]],
  ];
  if (job.isJob) facts.push(['الموافقة', <ApprovalText key="a" job={job} />]);
  if (job.contractorName) facts.push(['مين بيعمله', job.contractorName]);
  if (job.dueDate) facts.push(['مطلوب قبل', fmtDay(job.dueDate)]);
  facts.push(['المكان', job.unitNumber ? `وحدة ${job.unitNumber}` : 'مشترك في العمارة'], ['النوع', MAINT_CATEGORY_LABEL[job.category]]);
  if (job.estimatedCost) facts.push(['التكلفة', money(job.estimatedCost)]);
  facts.push([job.isJob ? 'اتسجل' : 'اتبلّغ', `${fmtDay(job.createdAt)} · ${job.reportedBy}`]);

  return (
    <Sheet title={job.title} onClose={onClose}>
      <div className="stack">
        {job.description && <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{job.description}</p>}
        {job.photoDataUrl && (
          <a href={job.photoDataUrl} target="_blank" rel="noreferrer" className="proof-thumb">
            <img src={job.photoDataUrl} alt={job.title} />
          </a>
        )}
        <dl className="figures job-facts">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <JobUpdates list={updates} />

        {isAdmin && (
          <>
            {!job.isJob && job.status !== 'resolved' && (
              <button type="button" className="primary large" onClick={() => setStep('edit')}>
                اقبله كشغل مطلوب
              </button>
            )}
            {job.isJob && job.status === 'new' && (
              problem ? (
                <button type="button" className="primary large" onClick={() => setStep('edit')}>
                  سجّل الموافقة عشان يبدأ
                </button>
              ) : (
                <button type="button" className={hasAccount ? 'large' : 'primary large'} disabled={busy} onClick={() => save(() => saveTicket(job, { status: 'in_progress' }))}>
                  الشغل بدأ
                </button>
              )
            )}
            {job.status === 'review' && (
              <div className="actions stretch">
                <button type="button" className="primary large" onClick={() => setStep({ status: 'resolved', title: 'استلام الشغل', button: 'تمام، اقفل الشغل' })}>
                  الشغل تمام
                </button>
                <button type="button" className="large" onClick={() => setStep({ status: 'in_progress', title: 'محتاج يتكمل', hint: 'اكتب إيه اللي ناقص.', button: 'رجّعه لمقدم الخدمة' })}>
                  محتاج يتكمل
                </button>
              </div>
            )}
            <div className="actions">
              {job.isJob && !job.expenseTxId && (job.status !== 'new' || !problem) && (
                <button type="button" onClick={() => setStep('cost')}>
                  سجّل التكلفة
                </button>
              )}
              {job.status !== 'resolved' && job.isJob && (
                <>
                  <button type="button" onClick={() => setStep('edit')}>
                    تعديل
                  </button>
                  <button type="button" onClick={() => setStep({ title: 'ملاحظة على الشغل', hint: hasAccount ? `هتوصل لـ ${provider.name}.` : 'للإدارة والمراجعين بس.', button: 'احفظ الملاحظة' })}>
                    ملاحظة أو صورة
                  </button>
                </>
              )}
              {job.status !== 'resolved' && job.status !== 'review' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => ask(`نقفل «${job.title}» من غير تكلفة؟`, () => save(() => saveTicket(job, { status: 'resolved' })))}
                >
                  اقفله من غير تكلفة
                </button>
              )}
              {job.status === 'resolved' && isForAssembly(job) && (
                <button type="button" onClick={() => setStep('assembly')}>
                  اتعرض على الجمعية
                </button>
              )}
              {job.status === 'new' && !job.expenseTxId && (
                <button
                  type="button"
                  className="link danger"
                  onClick={() => ask(`حذف «${job.title}» نهائي؟`, () => deleteMaintenanceTicket(job.buildingId, job.id))}
                >
                  حذف
                </button>
              )}
            </div>
            {err && <p className="error" role="alert">{err}</p>}
          </>
        )}
      </div>
    </Sheet>
  );
}
