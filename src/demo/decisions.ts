import { localDate } from '../lib/today';
import type { Decided, DecisionRef } from '../services/decisions';
import { demoVotes } from './votes';

const stop = (message: string): never => {
  throw new Error(message);
};

/** The demo's stand-in for decision_ref() in 0031_decisions_council.sql. */
export function demoDecision(buildingId: string, r: DecisionRef, board: boolean): Decided {
  const note = r.note?.trim() || undefined;
  if (r.voteId) {
    const v = demoVotes(buildingId).votes.find((x) => x.id === r.voteId) ?? stop('التصويت ده مش بتاع العمارة');
    if (v.kind !== 'decision') stop('استطلاع الرأي مش موافقة. لازم قرار من الجمعية العمومية');
    if (v.board !== board) stop(board ? 'التصويت ده مش على انتخاب المجلس' : 'التصويت ده على المجلس، مش على الموضوع ده');
    if (v.status !== 'closed' || !v.result?.passed) stop('القرار ده لسه ما اتوافقش عليه في الجمعية العمومية');
    return { voteId: v.id, on: localDate(new Date(v.closedAt!)), note: v.title };
  }
  if (!r.on) return stop('اختار التصويت، أو اكتب تاريخ قرار الجمعية ورقم المحضر');
  if (r.on > localDate()) stop('تاريخ قرار الجمعية لسه ماجاش');
  if (!note && !board) stop('اكتب رقم المحضر أو نص القرار');
  return { on: r.on, note };
}
