import type { UnitMeta } from '../services/arrears';
import type { VoteChoice, VoteItem } from '../services/votes';
import type { Unit } from '../types';
import { DEMO_A } from './roles';
import { demoRoll, type DemoVotes } from './votes';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Voted on in the app, and what the lift job and the shops' exemption stand on. */
export const LIFT_DECISION = 'تغيير حبال الأسانسير وتوزيع التكلفة على الشقق، من غير محلات الدور الأرضي';

/** An open poll, a finished one, last year's meeting, and a meeting going on right now so every step can be tried. */
export function seedVotes(units: Unit[], meta: Record<string, UnitMeta>, assemblyDay: string): DemoVotes {
  const at = (ms: number) => new Date(Date.now() + ms).toISOString();
  // A share of the land for each unit: a fifth of its area.
  const weights = units.filter((u) => u.buildingId === DEMO_A).map((u) => ({ unit: u.unitNumber, land: u.areaM2 / 5, oldLease: false }));
  const roll = () => demoRoll({ units }, weights, DEMO_A, meta);
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
  const base = { buildingId: DEMO_A, details: '', secret: false, board: false, units: null, late: false };
  const ballots = (yes: number[], no: number[], abstain: number[] = []): VoteItem['ballots'] =>
    ([['yes', yes], ['no', no], ['abstain', abstain]] as [VoteChoice, number[]][]).flatMap(([choice, list]) =>
      list.map((u) => ({ unit: String(u), via: 'app' as const, choice, counted: null })),
    );

  const held = roll();
  const present = new Set(range(1, 17));
  held.units.forEach((u) => (u.attendance = present.has(u.unit) ? 'present' : 'none'));
  const heldBallots = ballots([1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 13, 14, 15, 17], [12, 16], [7]);
  const weigh = (c: VoteChoice) => heldBallots.filter((b) => b.choice === c).reduce((s, b) => s + held.units.find((u) => u.unit === b.unit)!.weight, 0);
  const heldWeight = held.units.filter((u) => u.attendance === 'present').reduce((s, u) => s + u.weight, 0);
  const heldAt = `${assemblyDay}T17:00:00.000Z`;
  const after = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();

  const live = roll();
  for (const u of live.units) if (Number(u.unit) <= 14) u.attendance = 'present';
  Object.assign(live.units.find((u) => u.unit === '18')!, { attendance: 'proxy', proxyUnit: '7', proxyBy: 'member' });
  Object.assign(live.units.find((u) => u.unit === '20')!, { attendance: 'excused' });

  return {
    weights: { [DEMO_A]: weights },
    assemblies: [
      {
        id: 'demo-as2', buildingId: DEMO_A, title: 'جمعية عمومية لأعمال العمارة', place: 'مدخل العمارة', agenda: 'مناقشة عروض الأسعار اللي وصلت للمجلس.',
        invitedOn: at(-21 * DAY).slice(0, 10), meetsAt: at(-HOUR / 2), secondAt: at(HOUR), status: 'open', session: 1, startedAt: at(-HOUR / 3), endedAt: null, notes: '', sentOn: null, sentNote: null, createdAt: at(-21 * DAY), ...live,
      },
      {
        id: 'demo-as1', buildingId: DEMO_A, title: 'الجمعية العمومية السنوية', place: 'مدخل العمارة', agenda: 'حساب السنة وأعمال الأسانسير.',
        invitedOn: after(heldAt, -20 * DAY).slice(0, 10), meetsAt: heldAt, secondAt: after(heldAt, HOUR), status: 'ended', session: 1, startedAt: heldAt, endedAt: after(heldAt, 2 * HOUR),
        notes: 'اتعرض حساب السنة على الحاضرين واترد على أسئلتهم.', sentOn: null, sentNote: null, createdAt: after(heldAt, -20 * DAY), ...held,
      },
    ],
    votes: [
      { ...base, id: 'demo-v1', kind: 'poll', assemblyId: null, title: 'تفضلوا اجتماع العمارة يبقى يوم الجمعة؟', closesAt: at(3 * DAY), openedAt: at(-DAY), closedAt: null, createdAt: at(-DAY), status: 'open', result: null, ballots: ballots([1, 3, 4, 6, 8, 11, 13, 15], [2, 16], [10]) },
      {
        ...base, id: 'demo-v2', kind: 'poll', assemblyId: null, title: 'نركّب لمبات بحساس حركة على السلم كله؟', details: 'التكلفة التقديرية ٦٬٥٠٠ ج.م، والهدف تقليل فاتورة كهرباء السلم.',
        closesAt: at(-4 * DAY), openedAt: at(-9 * DAY), closedAt: at(-4 * DAY), createdAt: at(-9 * DAY), status: 'closed',
        result: { choices: { yes: { n: 14, w: 14 }, no: { n: 3, w: 3 }, abstain: { n: 1, w: 1 } }, members: 24, passed: true },
        ballots: ballots([1, 3, 4, 6, 8, 9, 11, 13, 14, 15, 17, 18, 20, 24], [2, 16, 23], [10]),
      },
      { ...base, id: 'demo-v3', kind: 'decision', assemblyId: 'demo-as2', title: 'دهان مدخل العمارة والسلم بتكلفة ١٨٬٠٠٠ ج.م', closesAt: null, openedAt: at(-HOUR / 6), closedAt: null, createdAt: at(-21 * DAY), status: 'open', result: null, ballots: ballots([1, 3, 4, 6, 9], [2, 11]) },
      { ...base, id: 'demo-v4', kind: 'decision', assemblyId: 'demo-as2', title: 'انتخاب سمير لطفي أمين صندوق', board: true, secret: true, closesAt: null, openedAt: null, closedAt: null, createdAt: at(-21 * DAY + 1000), status: 'draft', result: null, ballots: [] },
      {
        ...base, id: 'demo-v5', kind: 'decision', assemblyId: 'demo-as1', title: LIFT_DECISION, closesAt: null, openedAt: heldAt, closedAt: after(heldAt, HOUR), createdAt: after(heldAt, -20 * DAY), status: 'closed',
        result: {
          choices: { yes: { n: 14, w: weigh('yes') }, no: { n: 2, w: weigh('no') }, abstain: { n: 1, w: weigh('abstain') } },
          members: 24, attending: 17, attendingWeight: heldWeight, entitled: 17, entitledWeight: heldWeight, late: [], basis: 'land', passed: weigh('yes') * 2 > heldWeight, passedByHeads: true,
        },
        ballots: heldBallots.map((b) => ({ ...b, counted: true })),
      },
    ],
  };
}
