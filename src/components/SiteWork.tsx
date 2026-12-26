import { useSharedQuery } from '../data';
import { supabase } from '../data/supabase';
import { fmtDay, num } from '../lib/dates';
import { siteWorkIn, siteWorkOnMe, STAFF_ACTION_LABEL, type SiteWork } from '../services/platform';
import { useSession } from '../store/session';
import { useSomeRows } from './MoreRows';

export function SiteWorkList({ rows }: { rows: Pick<SiteWork, 'id' | 'created_at' | 'action' | 'target' | 'details'>[] }) {
  const { shown, more } = useSomeRows(rows);
  return (
    <>
      <ul className="place-list">
        {shown.map((w) => (
          <li key={w.id}>
            <div>
              <strong>{[w.action, w.target].filter(Boolean).join(': ')}</strong>
              {w.details && <small>{w.details}</small>}
              <small>إدارة الموقع · {fmtDay(w.created_at)}</small>
            </div>
          </li>
        ))}
      </ul>
      {more}
    </>
  );
}

/** What the site administration did in this building, for everyone in it. Nothing is shown when it did nothing. */
export function BuildingSiteWork() {
  const buildingId = useSession((s) => s.buildingId);
  // The demo's building was never helped by anyone.
  const rows = useSharedQuery(['site-work', buildingId], async () => (supabase && buildingId ? siteWorkIn(buildingId) : []), [] as SiteWork[]);
  if (!rows.length) return null;
  return (
    <details className="more panel">
      <summary>شغل إدارة الموقع ({num(rows.length)})</summary>
      <p className="muted small">خطوات نفذتها إدارة الموقع بنفسها لمساعدة العمارة، من غير ما تشوف حساباتها.</p>
      <SiteWorkList rows={rows} />
    </details>
  );
}

/** What the site administration did to the signed-in person's own account. */
export function MySiteWork({ userId }: { userId: string }) {
  const rows = useSharedQuery(['site-work-me', userId], siteWorkOnMe, []);
  if (!rows.length) return null;
  return (
    <details className="more">
      <summary>اللي إدارة الموقع عملته على حسابك ({num(rows.length)})</summary>
      <SiteWorkList rows={rows.map((r) => ({ id: String(r.id), created_at: r.created_at, action: STAFF_ACTION_LABEL[r.action], target: '', details: r.detail }))} />
    </details>
  );
}
