import { Link } from 'react-router-dom';
import { fmtDay } from '../../lib/dates';
import { localDate } from '../../lib/today';
import { MAINT_STATUS_LABEL, type MaintenanceTicket } from '../../types';

export function StatusTag({ job }: { job: Pick<MaintenanceTicket, 'status'> & { isJob?: boolean } }) {
  const tone = job.status === 'resolved' ? 'Paid' : job.status === 'new' ? 'Unpaid' : 'Partial';
  return <span className={`tag ${tone}`}>{job.isJob === false && job.status === 'new' ? 'مستني رد الإدارة' : MAINT_STATUS_LABEL[job.status]}</span>;
}

/** What allowed the work, in words. */
export function ApprovalText({ job }: { job: MaintenanceTicket }) {
  switch (job.approval) {
    case 'budget':
      return <>ضمن الميزانية المعتمدة</>;
    case 'decision':
      return (
        <>
          قرار جمعية عمومية{job.approvalNote && ` (${job.approvalNote})`}
          {job.voteId && (
            <>
              {' '}
              <Link to={`/votes?v=${job.voteId}`}>شوف التصويت</Link>
            </>
          )}
        </>
      );
    case 'urgent':
      return <>شغل عاجل، يتعرض على أول جمعية</>;
    default:
      return <span className="warn-text">لسه مستني الموافقة</span>;
  }
}

/** When it is wanted, in red once the day has passed. */
export function Due({ job }: { job: Pick<MaintenanceTicket, 'dueDate' | 'status'> }) {
  if (!job.dueDate) return null;
  const late = job.status !== 'resolved' && job.status !== 'review' && job.dueDate < localDate();
  return <span className={late ? 'bad-text' : undefined}>{late ? `متأخر، كان مطلوب ${fmtDay(job.dueDate)}` : `مطلوب قبل ${fmtDay(job.dueDate)}`}</span>;
}
