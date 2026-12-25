import { Link } from 'react-router-dom';
import { num } from '../lib/dates';
import { useVotes, waitingVotes } from '../services/votes';
import { useSession } from '../store/session';

/** On the home pages: a meeting under way or a vote waiting for this person's answer. */
export function OpenVotes() {
  const data = useVotes(useSession((s) => s.buildingId));
  if (!data) return null;
  const waiting = waitingVotes(data);
  const live = data.assemblies.find((a) => a.status === 'open');
  if (!waiting.length && !live) return null;
  return (
    <ul className="todo no-print">
      {live && (
        <li>
          <Link to={`/votes?a=${live.id}`}>
            <b>!</b>
            <span>الجمعية العمومية شغالة دلوقتي</span>
          </Link>
        </li>
      )}
      {waiting.length > 0 && (
        <li>
          <Link to={waiting.length === 1 ? `/votes?v=${waiting[0].id}` : '/votes'}>
            <b>{num(waiting.length)}</b>
            <span>{waiting.length === 1 ? `مستنيين صوتك: ${waiting[0].title}` : 'تصويت مستني رأيك'}</span>
          </Link>
        </li>
      )}
    </ul>
  );
}
