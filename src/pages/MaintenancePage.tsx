import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSomeRows } from '../components/MoreRows';
import { fmtDay, num } from '../lib/dates';
import { byDue, isForAssembly, isOpenJob, isWaitingReport, PRIORITIES } from '../services/jobs';
import { useBuildingOps } from '../services/unionOps';
import { useCanInspectAll, useIsAdmin, useSession } from '../store/session';
import { MAINT_PRIORITY_LABEL, type MaintenanceTicket } from '../types';
import { JobDetails } from './jobs/JobDetails';
import { ApprovalText, Due, StatusTag } from './jobs/parts';
import { ProvidersTab } from './jobs/ProvidersTab';
import { JobSheet, ReportSheet } from './jobs/sheets';

/** The work the building needs: residents report, admins decide, providers carry it out. */
export function MaintenancePage() {
  const { buildingId } = useSession();
  const isAdmin = useIsAdmin();
  const canInspect = useCanInspectAll();
  const ops = useBuildingOps(buildingId);
  const [params, setParams] = useSearchParams();
  const tab = params.get('t') === 'providers' ? 'providers' : 'jobs';
  const [adding, setAdding] = useState<'report' | 'job' | null>(null);
  const [openId, setOpenId] = useState('');
  const [sent, setSent] = useState(false);

  const all = ops.maintenanceTickets;
  const waiting = all.filter(isWaitingReport).sort((a, b) => PRIORITIES.findIndex((p) => p.key === a.priority) - PRIORITIES.findIndex((p) => p.key === b.priority) || a.createdAt.localeCompare(b.createdAt));
  const open = all.filter(isOpenJob);
  const review = open.filter((t) => t.status === 'review');
  const done = all.filter((t) => t.status === 'resolved').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const forAssembly = canInspect ? all.filter(isForAssembly) : [];
  const doneRows = useSomeRows(done);
  const opened = all.find((t) => t.id === openId);

  const row = (t: MaintenanceTicket) => (
    <li key={t.id}>
      <button type="button" className="job-row" onClick={() => setOpenId(t.id)}>
        <span>
          <strong>{t.title}</strong>
          <small>
            {t.isJob ? (
              <>
                {t.contractorName || 'لسه محدش استلمه'}
                {t.dueDate && t.status !== 'resolved' && <> · <Due job={t} /></>}
                {!t.approval && t.status === 'new' && <> · <ApprovalText job={t} /></>}
                {t.status === 'resolved' && ` · ${fmtDay(t.updatedAt)}`}
              </>
            ) : (
              <>
                {t.reportedBy}
                {t.unitNumber && ` · وحدة ${t.unitNumber}`} · {fmtDay(t.createdAt)} · {MAINT_PRIORITY_LABEL[t.priority]}
              </>
            )}
          </small>
        </span>
        <StatusTag job={{ ...t, isJob: !!t.isJob }} />
      </button>
    </li>
  );

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>الأعمال المطلوبة والصيانة</h1>
          <p className="page-head-sub">
            {open.length ? `${num(open.length)} شغل مفتوح` : 'مفيش شغل مفتوح'}
            {waiting.length > 0 && ` · ${num(waiting.length)} بلاغ مستني رد`}
          </p>
        </div>
        {tab === 'jobs' && (
          <div className="actions">
            {isAdmin && (
              <button type="button" className="primary" onClick={() => setAdding('job')}>
                + شغل مطلوب
              </button>
            )}
            <button type="button" className={isAdmin ? '' : 'primary'} onClick={() => setAdding('report')}>
              + بلاغ عطل
            </button>
          </div>
        )}
      </header>
      <div className="tabs page-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'jobs'} className={tab === 'jobs' ? 'active' : ''} onClick={() => setParams({}, { replace: true })}>
          الأعمال
        </button>
        <button type="button" role="tab" aria-selected={tab === 'providers'} className={tab === 'providers' ? 'active' : ''} onClick={() => setParams({ t: 'providers' }, { replace: true })}>
          {canInspect ? 'مقدمي الخدمة' : 'أرقام الخدمات'}
        </button>
      </div>

      {tab === 'providers' ? (
        <ProvidersTab />
      ) : (
        <>
          {sent && <p className="ok" role="status">بلاغك وصل للإدارة. هتلاقي حالته هنا.</p>}
          {isAdmin && review.length > 0 && (
            <p className="law-note warn">
              {num(review.length)} شغل خلص ومستني إنك تراجعه: {review.map((t) => t.title).join('، ')}.
            </p>
          )}

          {waiting.length > 0 && (
            <>
              <div className="section-head">
                <h3>بلاغات {isAdmin ? 'مستنية قرارك' : 'مستنية رد الإدارة'}</h3>
              </div>
              <ul className="rows">{waiting.map(row)}</ul>
            </>
          )}

          {PRIORITIES.map((p) => {
            const list = open.filter((t) => t.priority === p.key).sort(byDue);
            return (
              <section key={p.key} aria-label={p.title}>
                <div className={`section-head job-group ${p.key}`}>
                  <h3>
                    {p.title} <span className="num">({num(list.length)})</span>
                  </h3>
                  <span className="muted small">{p.hint}</span>
                </div>
                {list.length ? <ul className="rows">{list.map(row)}</ul> : <p className="muted job-none">مفيش.</p>}
              </section>
            );
          })}

          {forAssembly.length > 0 && (
            <details className="more panel job-more">
              <summary>شغل عاجل يتعرض على أول جمعية عمومية ({num(forAssembly.length)})</summary>
              <p className="muted small">
                الموافقة على أعمال العمارة للجمعية العمومية (<Link to="/law?m=reg-168">لائحة، مادة 168</Link>). ما لقيناش في اللائحة نص صريح يسمح بشغل عاجل من غيرها، فبنجمعه هنا
                عشان يتعرض عليها ويتسجل قرارها.
              </p>
              <ul className="rows flat">{forAssembly.map(row)}</ul>
            </details>
          )}
          {done.length > 0 && (
            <details className="more panel job-more">
              <summary>اللي خلص ({num(done.length)})</summary>
              <ul className="rows flat">{doneRows.shown.map(row)}</ul>
              {doneRows.more}
            </details>
          )}
        </>
      )}

      {adding === 'report' && (
        <ReportSheet
          onClose={() => setAdding(null)}
          onSent={() => {
            setAdding(null);
            setSent(true);
          }}
        />
      )}
      {adding === 'job' && <JobSheet onClose={() => setAdding(null)} />}
      {opened && <JobDetails key={opened.id} job={opened} onClose={() => setOpenId('')} />}
    </section>
  );
}
