import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAutoRefresh } from '../data';
import { num } from '../lib/dates';
import { attends, fmtWhen, useVotes, type Assembly } from '../services/votes';
import { useIsAdmin, useSession } from '../store/session';
import { AssemblyPaper } from './votes/AssemblyPaper';
import { AssemblySheet } from './votes/AssemblySheet';
import { AssemblyView } from './votes/AssemblyView';
import { PollSheet } from './votes/PollSheet';
import { VoteCard } from './votes/VoteCard';
import { WeightsSheet } from './votes/WeightsSheet';

/** Everything the residents vote on: opinion polls, and the general assembly's decisions. */
export function Votes() {
  const buildingId = useSession((s) => s.buildingId);
  const isAdmin = useIsAdmin();
  const data = useVotes(buildingId);
  // A meeting is live: a decision opened by the admin has to reach the phones already on this page.
  useAutoRefresh(20_000);
  const [params, setParams] = useSearchParams();
  const [sheet, setSheet] = useState<'' | 'poll' | 'assembly' | 'weights'>('');
  const voteId = params.get('v');
  const focused = data?.votes.find((v) => v.id === voteId);
  const assemblyId = params.get('a') ?? focused?.assemblyId;
  const assembly = data?.assemblies.find((a) => a.id === assemblyId);
  const ready = !!data;

  useEffect(() => {
    if (ready && voteId) document.getElementById(`vote-${voteId}`)?.scrollIntoView({ block: 'center' });
  }, [ready, voteId]);

  if (!data) return <p className="center">جارٍ التحميل...</p>;
  if (assembly) {
    const paper = params.get('paper');
    if (paper === 'invite' || paper === 'minutes') return <AssemblyPaper assembly={assembly} items={data.votes.filter((v) => v.assemblyId === assembly.id)} kind={paper} />;
    return (
      <section>
        <AssemblyView key={assembly.id} assembly={assembly} data={data} isAdmin={isAdmin} />
      </section>
    );
  }

  const polls = data.votes.filter((v) => v.kind === 'poll' && v.status !== 'cancelled');
  const open = polls.filter((v) => v.status === 'open');
  const done = polls.filter((v) => v.status === 'closed');
  const coming = data.assemblies.filter((a) => a.status === 'called' || a.status === 'open');
  const past = data.assemblies.filter((a) => a.status === 'ended');
  const nothing = !polls.length && !coming.length && !past.length;

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>التصويت</h1>
          <p className="page-head-sub">رأي السكان وقرارات الجمعية العمومية</p>
        </div>
      </header>

      {isAdmin && (
        <>
          <div className="quick vote-quick">
            <button type="button" className="primary" onClick={() => setSheet('poll')}>
              <strong>اسأل السكان</strong>
              <span>استطلاع سريع من التطبيق</span>
            </button>
            <button type="button" onClick={() => setSheet('assembly')}>
              <strong>ادعي الجمعية العمومية</strong>
              <span>قرار رسمي في اجتماع</span>
            </button>
          </div>
          <p>
            <button type="button" className="link" onClick={() => setSheet('weights')}>
              أوزان التصويت في الجمعية
            </button>
          </p>
        </>
      )}

      {coming.map((a) => (
        <AssemblyRow key={a.id} a={a} />
      ))}
      <div className="stack">
        {open.map((v) => (
          <VoteCard key={v.id} vote={v} data={data} focused={v.id === voteId} />
        ))}
      </div>

      {nothing && (
        <div className="empty-state">
          <p>{isAdmin ? 'لسه مفيش تصويت. ابدأ بسؤال للسكان أو دعوة للجمعية العمومية.' : 'مفيش تصويت دلوقتي. لما الإدارة تفتح واحد هيوصلك إشعار.'}</p>
        </div>
      )}

      {done.length > 0 && (
        <>
          <h2>استطلاعات خلصت</h2>
          <div className="stack">
            {done.map((v) => (
              <VoteCard key={v.id} vote={v} data={data} focused={v.id === voteId} />
            ))}
          </div>
        </>
      )}
      {past.length > 0 && (
        <>
          <h2>اجتماعات سابقة</h2>
          {past.map((a) => (
            <AssemblyRow key={a.id} a={a} />
          ))}
        </>
      )}

      <div className="law-foot">
        <p>
          <strong>الفرق بين الاتنين:</strong> الاستطلاع بيعرّف الإدارة رأي السكان ومش ملزم لحد. القرار الملزم بيصدر من الجمعية العمومية في اجتماع بدعوة ونصاب، والتصويت فيه بنصيب كل وحدة من الأرض.
        </p>
        <p>
          القانون بيتكلم عن حضور الاجتماع بنفسك أو بتوكيل، ومفيهوش نص عن التصويت من بعيد. عشان كده التطبيق بيسجّل أصوات الحاضرين بس، والمحضر المكتوب والموقّع هو الأساس. <Link to="/law?t=voting">نص القانون</Link>
        </p>
      </div>

      {sheet === 'poll' && <PollSheet onClose={() => setSheet('')} onDone={(id) => (setSheet(''), setParams({ v: id }))} />}
      {sheet === 'assembly' && <AssemblySheet onClose={() => setSheet('')} onDone={(id) => (setSheet(''), setParams({ a: id }))} />}
      {sheet === 'weights' && <WeightsSheet onClose={() => setSheet('')} />}
    </section>
  );
}

function AssemblyRow({ a }: { a: Assembly }) {
  const here = a.units.filter((u) => attends(a, u.unit)).length;
  return (
    <Link to={`/votes?a=${a.id}`} className={`assembly-row ${a.status}`}>
      <span>
        <strong>{a.title}</strong>
        <small>
          {fmtWhen(a.meetsAt)} · {a.place}
        </small>
      </span>
      <b>{a.status === 'open' ? 'شغال دلوقتي' : a.status === 'ended' ? `حضور ${num(here)} من ${num(a.units.length)}` : 'التفاصيل والتوكيل'}</b>
    </Link>
  );
}
