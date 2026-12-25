import { check } from '../data/fetchAll';
import { supabase } from '../data/supabase';
import { useSession } from '../store/session';
import type { UnionRegistry } from '../types';
import { changeWithLog, reloadOps, requireOps, type BuildingOpsData } from './unionOps';

/**
 * What stands behind money and the board: a vote that passed in the general assembly, or a decision on paper (its date and the minutes).
 * The database checks every one (decision_ref in 0031_decisions_council.sql); the demo has its own copy in demo/decisions.ts.
 */
export interface DecisionRef {
  voteId?: string;
  on?: string;
  note?: string;
}
/** A decision after the check: the date and words of a vote come from the vote itself. */
export interface Decided {
  voteId?: string;
  on: string;
  note?: string;
}
/** Checks a decision in the demo. `board`: electing the board has votes of its own. */
type Decide = (ref: DecisionRef, board?: boolean) => Decided;

/** Saves on the server and reads the records back, or changes the demo's. */
async function record(
  buildingId: string,
  save: () => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  demo: { action: string; target: string; change: (cur: BuildingOpsData, decide: Decide) => BuildingOpsData },
) {
  await requireOps(buildingId);
  if (supabase) {
    check((await save()) as Parameters<typeof check>[0]);
    return reloadOps(buildingId);
  }
  const { demoDecision } = await import('../demo/decisions');
  const actorName = useSession.getState().name || 'مدير الاتحاد';
  changeWithLog(buildingId, { actorName, actorRole: 'مدير الاتحاد', action: demo.action, target: demo.target, details: '' }, (cur) =>
    demo.change(cur, (ref, board = false) => demoDecision(buildingId, ref, board)),
  );
}

const columns = (r: DecisionRef) => ({ vote_id: r.voteId ?? null, decided_on: r.on ?? null, decision_note: r.note ?? null });

export const approveBudget = (buildingId: string, budget: { id: string; year: number }, r: DecisionRef) =>
  record(buildingId, () => supabase!.from('budgets').update({ vote_id: r.voteId ?? null, approved_on: r.on ?? null, approval_note: r.note ?? null }).eq('id', budget.id), {
    action: 'اعتماد الميزانية',
    target: `سنة ${budget.year}`,
    change: (cur, decide) => {
      const d = decide(r);
      return { ...cur, budgets: cur.budgets.map((b) => (b.id === budget.id ? { ...b, voteId: d.voteId, approvedOn: d.on, approvalNote: d.note } : b)) };
    },
  });

/** From now on the exemption applies. */
export const decideExemption = (buildingId: string, id: string, r: DecisionRef) =>
  record(buildingId, () => supabase!.from('item_exemptions').update(columns(r)).eq('id', id), {
    action: 'قرار استثناء من بند',
    target: '',
    change: (cur, decide) => {
      const d = decide(r);
      return { ...cur, itemExemptions: cur.itemExemptions.map((x) => (x.id === id ? { ...x, voteId: d.voteId, decidedOn: d.on, decisionNote: d.note, inForce: true } : x)) };
    },
  });

/** The decision behind every change of fees that has none yet. */
export const decideFees = (buildingId: string, r: DecisionRef) =>
  record(buildingId, () => supabase!.rpc('record_fee_decision', { p_building: buildingId, p_id: null, p_vote: r.voteId ?? null, p_on: r.on ?? null, p_note: r.note ?? null }), {
    action: 'قرار الاشتراك',
    target: '',
    change: (cur, decide) => {
      const d = decide(r);
      return { ...cur, feeDecisions: cur.feeDecisions.map((f) => (f.decidedOn ? f : { ...f, voteId: d.voteId, decidedOn: d.on, decisionNote: d.note })) };
    },
  });

export const saveRegistration = (buildingId: string, r: Pick<UnionRegistry, 'regNumber' | 'regDate' | 'regOffice'>) =>
  record(
    buildingId,
    () => supabase!.from('union_registry').upsert({ building_id: buildingId, reg_number: r.regNumber || null, reg_date: r.regDate || null, reg_office: r.regOffice || null }),
    { action: 'بيانات قيد الاتحاد والمجلس', target: r.regNumber ?? '', change: (cur) => ({ ...cur, registry: { ...cur.registry, ...r } }) },
  );

/** The board's three years start from this day. */
export const recordElection = (buildingId: string, r: DecisionRef) =>
  record(
    buildingId,
    () => supabase!.from('union_registry').upsert({ building_id: buildingId, board_vote_id: r.voteId ?? null, board_elected_on: r.on ?? null, board_note: r.note ?? null }),
    {
      action: 'بيانات قيد الاتحاد والمجلس',
      target: 'انتخاب المجلس',
      change: (cur, decide) => {
        const d = decide(r, true);
        return { ...cur, registry: { ...cur.registry, boardVoteId: d.voteId, boardElectedOn: d.on, boardNote: d.note } };
      },
    },
  );

export const recordFinalAccount = (buildingId: string, year: number, r: DecisionRef) =>
  record(buildingId, () => supabase!.from('final_accounts').upsert({ building_id: buildingId, year, ...columns(r) }, { onConflict: 'building_id,year' }), {
    action: 'تصديق الحساب الختامي',
    target: String(year),
    change: (cur, decide) => {
      const d = decide(r);
      if (d.on < `${year + 1}-01-01`) throw new Error('الحساب الختامي بيتعرض بعد ما السنة تخلص');
      return {
        ...cur,
        finalAccounts: [{ id: crypto.randomUUID(), year, voteId: d.voteId, decidedOn: d.on, decisionNote: d.note }, ...cur.finalAccounts.filter((a) => a.year !== year)].sort((a, b) => b.year - a.year),
      };
    },
  });

/** Minutes written by hand. Meetings held in the app use the set_minutes_sent call (services/votes). `on` null takes the mark away. */
export const markMinutesSent = (buildingId: string, minutes: { id: string; title: string }, on: string | null, note: string) =>
  record(buildingId, () => supabase!.from('meeting_decisions').update({ sent_on: on, sent_note: (on && note.trim()) || null }).eq('id', minutes.id), {
    action: on ? 'إرسال المحضر للوحدة المحلية' : 'إلغاء علامة إرسال المحضر',
    target: minutes.title,
    change: (cur) => ({ ...cur, meetingDecisions: cur.meetingDecisions.map((m) => (m.id === minutes.id ? { ...m, sentOn: on ?? undefined, sentNote: (on && note.trim()) || undefined } : m)) }),
  });
