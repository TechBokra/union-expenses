import { fmtDay } from '../lib/dates';
import { money } from '../services/export';
import type { JobUpdate } from '../types';

const STEP: Partial<Record<NonNullable<JobUpdate['status']>, string>> = { in_progress: 'بدأ الشغل', review: 'خلص الشغل', resolved: 'قفل الشغل' };
const stepOf = (u: JobUpdate) => (u.status ? (u.byAdmin && u.status === 'in_progress' ? 'رجّع الشغل يتكمل' : STEP[u.status]) : '');

/** What happened on a job, oldest first: who wrote, the step, the price asked for and the picture. */
export function JobUpdates({ list }: { list: JobUpdate[] }) {
  if (!list.length) return null;
  return (
    <ul className="job-updates">
      {list.map((u) => (
        <li key={u.id}>
          <div>
            <small>
              {u.authorName || 'الإدارة'}
              {u.byAdmin && ' (الإدارة)'} · {fmtDay(u.createdAt)}
            </small>
            {stepOf(u) && <strong>{stepOf(u)}</strong>}
            {u.note && <p>{u.note}</p>}
            {!!u.amount && <p className="num">السعر المطلوب: {money(u.amount)}</p>}
          </div>
          {u.photoUrl && (
            <a href={u.photoUrl} target="_blank" rel="noreferrer" className="proof-thumb">
              <img src={u.photoUrl} alt="صورة من الشغل" />
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
