import { localDate } from '../lib/today';
import { computeUnitArrears } from '../services/arrears';
import { getBuildingOps } from '../services/unionOps';
import {
  attends,
  quorum,
  type Assembly,
  type BuildingVotes,
  type UnitWeight,
  type VoteCalls,
  type VoteChoice,
  type VoteItem,
  type VoteResult,
} from '../services/votes';
import { useSession } from '../store/session';
import type { DemoData } from './seed';
import { changeDemo, demoData } from './store';

/** The demo's stand-in for 0028_votes.sql: the same rules, for one visitor. The real checks are the server's. */
export interface DemoVotes {
  assemblies: (Assembly & { buildingId: string })[];
  votes: (VoteItem & { buildingId: string; tally?: Partial<Record<VoteChoice, { n: number; w: number }>> })[];
  weights: Record<string, UnitWeight[]>;
}
type DemoVote = DemoVotes['votes'][number];

const now = () => new Date().toISOString();
const stop = (message: string): never => {
  throw new Error(message);
};

/** Units that still owe something from before this month. Money paid this month settles older debt first. */
function inArrears(d: DemoData, buildingId: string): string[] {
  const ops = getBuildingOps(buildingId);
  const [y, m] = d.month.split('-').map(Number);
  const last = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  const ownerFund = d.categories.find((c) => c.key === 'building_obligations')?.id;
  const paidSince = (unit: string, owner: boolean) =>
    d.transactions
      .filter((t) => t.buildingId === buildingId && t.unitNumber === unit && t.type === 'income' && t.status === 'Paid' && t.date.slice(0, 7) > last)
      .reduce((sum, t) => sum + ((t.categoryId === ownerFund) === owner ? t.amount : 0), 0);
  return computeUnitArrears({
    units: d.units.filter((u) => u.buildingId === buildingId).map((u) => ({ ...u, ...ops.unitMeta[u.unitNumber] })),
    transactions: d.transactions.filter((t) => t.buildingId === buildingId),
    categories: d.categories,
    specialAssessments: ops.specialAssessments.filter((a) => a.date.slice(0, 7) <= last),
    targetMonth: last,
    startMonth: d.startMonth,
  })
    .rows.filter((r) => r.residencyArrears > paidSince(r.unitNumber, false) || r.ownerArrears > paidSince(r.unitNumber, true))
    .map((r) => r.unitNumber);
}

function count(d: DemoData, v: DemoVote): VoteResult {
  const choices: VoteResult['choices'] = v.secret ? { ...v.tally } : {};
  const add = (c: VoteChoice, w: number) => (choices[c] = { n: (choices[c]?.n ?? 0) + 1, w: (choices[c]?.w ?? 0) + w });
  const n = (c: VoteChoice) => choices[c]?.n ?? 0;
  if (v.kind === 'poll') {
    if (!v.secret) v.ballots.forEach((b) => add(b.choice!, 1));
    const members = v.units?.length ?? d.buildings.find((b) => b.id === v.buildingId)?.unitCount ?? 0;
    return { choices, members, passed: n('yes') > n('no') };
  }
  const a = d.votes.assemblies.find((x) => x.id === v.assemblyId)!;
  const here = a.units.filter((u) => attends(a, u.unit));
  const owing = inArrears(d, v.buildingId);
  const late = here.map((u) => u.unit).filter((u) => owing.includes(u) && !(v.secret && v.ballots.some((b) => b.unit === u)));
  const can = here.filter((u) => !late.includes(u.unit));
  const sum = (list: typeof here) => list.reduce((s, u) => s + u.weight, 0);
  if (!v.secret) for (const b of v.ballots) if (!late.includes(b.unit)) add(b.choice!, a.units.find((u) => u.unit === b.unit)!.weight);
  return {
    choices,
    members: a.units.length,
    attending: here.length,
    attendingWeight: sum(here),
    entitled: can.length,
    entitledWeight: sum(can),
    late,
    basis: a.basis,
    passed: (choices.yes?.w ?? 0) * 2 > sum(can),
    passedByHeads: n('yes') * 2 > can.length,
  };
}

export function demoVotes(buildingId: string): BuildingVotes {
  const d = demoData();
  const s = useSession.getState();
  const me = s.buildings.find((b) => b.id === buildingId);
  const inspector = me?.role === 'UnionAdmin' || !!me?.isAuditor;
  const mine = me?.units?.map((u) => u.unitNumber) ?? [];
  const owing = inArrears(d, buildingId);
  return {
    pollUnits: mine,
    memberUnits: mine,
    owing: inspector ? owing : owing.filter((u) => mine.includes(u)),
    assemblies: d.votes.assemblies.filter((a) => a.buildingId === buildingId).sort((x, y) => y.meetsAt.localeCompare(x.meetsAt)),
    votes: d.votes.votes
      .filter((v) => v.buildingId === buildingId && (!v.units || inspector || v.units.some((u) => mine.includes(u))))
      .map((v) => {
        const over = v.status === 'open' && !!v.closesAt && v.closesAt <= now();
        const closed = over || v.status === 'closed';
        const full = over ? count(d, v) : v.result;
        const result = full && !inspector ? { ...full, late: undefined, lateCount: full.late?.length ?? 0 } : full;
        return {
          ...v,
          tally: undefined,
          status: over ? ('closed' as const) : v.status,
          closedAt: closed ? (v.closedAt ?? v.closesAt) : null,
          result,
          ballots: v.ballots.map((b) => ({
            ...b,
            choice: closed || mine.includes(b.unit) || b.via === 'hall' ? b.choice : null,
            counted: inspector || mine.includes(b.unit) ? b.counted : null,
          })),
        };
      })
      .sort((x, y) => y.createdAt.localeCompare(x.createdAt)),
  };
}

export function demoWeights(buildingId: string): UnitWeight[] {
  const d = demoData();
  return d.votes.weights[buildingId] ?? d.units.filter((u) => u.buildingId === buildingId).map((u) => ({ unit: u.unitNumber, land: 0, oldLease: false }));
}

/** The members of a new meeting with their weights. */
export function demoRoll(d: Pick<DemoData, 'units'>, weights: UnitWeight[] | undefined, buildingId: string, meta: ReturnType<typeof getBuildingOps>['unitMeta']) {
  const units = d.units.filter((u) => u.buildingId === buildingId);
  const land = (unit: string) => weights?.find((w) => w.unit === unit)?.land ?? 0;
  const basis = units.every((u) => land(u.unitNumber) > 0) ? ('land' as const) : ('area' as const);
  return {
    basis,
    units: units.map((u): Assembly['units'][number] => {
      const m = meta[u.unitNumber];
      const tenant = m?.occupancy === 'rented' && !!weights?.find((w) => w.unit === u.unitNumber)?.oldLease;
      return {
        unit: u.unitNumber,
        name: (tenant ? m?.tenantName : m?.ownerName) ?? '',
        kind: tenant ? 'tenant' : 'owner',
        weight: (basis === 'land' ? land(u.unitNumber) : u.areaM2) * (m?.unitType === 'shop' || m?.unitType === 'office' ? 2 : 1),
        attendance: 'none',
        proxyUnit: null,
        proxyBy: null,
      };
    }),
  };
}

const blank = (buildingId: string) => ({
  id: crypto.randomUUID(),
  buildingId,
  assemblyId: null,
  details: '',
  secret: false,
  board: false,
  units: null,
  closesAt: null,
  openedAt: null,
  closedAt: null,
  createdAt: now(),
  status: 'draft' as const,
  late: false,
  result: null,
  ballots: [],
});

export function demoVoteCall<K extends keyof VoteCalls>(name: K, args: VoteCalls[K]): string | null {
  // Worked on a copy, so a refused step changes nothing.
  const d = structuredClone(demoData());
  const id = apply(d, { name, args } as Call);
  changeDemo((real) => void (real.votes = d.votes));
  return id;
}

type Call = { [K in keyof VoteCalls]: { name: K; args: VoteCalls[K] } }[keyof VoteCalls];

function apply(d: DemoData, c: Call): string | null {
  const s = useSession.getState();
  const mine = s.buildings.flatMap((b) => (b.id === s.buildingId ? (b.units ?? []) : [])).map((u) => u.unitNumber);
  const vote = (id: string) => d.votes.votes.find((v) => v.id === id) ?? stop('التصويت ده مش موجود');
  const meeting = (id: string) => d.votes.assemblies.find((a) => a.id === id) ?? stop('الاجتماع ده مش موجود');
  const still = (id: string) => {
    const a = meeting(id);
    if (a.status !== 'called' && a.status !== 'open') stop('الاجتماع ده خلص أو اتلغى');
    if (d.votes.votes.some((v) => v.assemblyId === id && v.status === 'open')) stop('فيه تصويت مفتوح. اقفله الأول وبعدين عدّل الحضور أو التوكيلات');
    return a;
  };
  const openVote = (id: string) => {
    const v = vote(id);
    if (v.status !== 'open' || (v.closesAt && v.closesAt <= now())) stop('التصويت ده مقفول');
    return v;
  };
  const dropDrafts = (id: string) => {
    for (const v of d.votes.votes) if (v.assemblyId === id && v.status === 'draft') Object.assign(v, { status: 'cancelled', closedAt: now() });
  };

  switch (c.name) {
    case 'create_poll': {
      const a = c.args;
      const v: DemoVote = { ...blank(a.p_building), kind: 'poll', title: a.p_title, details: a.p_details, closesAt: a.p_closes_at, secret: a.p_secret, units: a.p_units, status: 'open', openedAt: now() };
      d.votes.votes.push(v);
      return v.id;
    }
    case 'create_assembly': {
      const a = c.args;
      const roll = demoRoll(d, d.votes.weights[a.p_building], a.p_building, getBuildingOps(a.p_building).unitMeta);
      if (roll.units.some((u) => !(u.weight > 0))) stop('اكتب نصيب كل وحدة من الأرض (أو مساحتها) الأول: وزن الصوت بيتحسب منه');
      const id = crypto.randomUUID();
      d.votes.assemblies.push({
        id, buildingId: a.p_building, title: a.p_title, place: a.p_place, agenda: a.p_agenda, invitedOn: a.p_invited_on, meetsAt: a.p_meets_at, secondAt: a.p_second_at,
        status: 'called', session: null, startedAt: null, endedAt: null, notes: '', sentOn: null, sentNote: null, createdAt: now(), ...roll,
      });
      for (const i of a.p_items) d.votes.votes.push({ ...blank(a.p_building), kind: 'decision', assemblyId: id, title: i.title, details: i.details, board: i.board, secret: i.secret || i.board });
      return id;
    }
    case 'add_decision': {
      const a = meeting(c.args.p_assembly);
      const v: DemoVote = { ...blank(a.buildingId), kind: 'decision', assemblyId: a.id, title: c.args.p_title, details: c.args.p_details, board: c.args.p_board, secret: c.args.p_secret || c.args.p_board, late: true };
      d.votes.votes.push(v);
      return v.id;
    }
    case 'set_attendance': {
      const a = still(c.args.p_assembly);
      if (c.args.p_state === 'present' && Date.now() < Date.parse(a.meetsAt) - 2 * 3_600_000) stop('الحضور بيتسجل يوم الاجتماع');
      Object.assign(a.units.find((u) => u.unit === c.args.p_unit)!, { attendance: c.args.p_state, proxyUnit: null, proxyBy: null });
      return null;
    }
    case 'set_proxy': {
      const { p_unit, p_to } = c.args;
      const x = still(c.args.p_assembly).units.find((u) => u.unit === p_unit)!;
      Object.assign(x, p_to ? { attendance: 'proxy', proxyUnit: p_to, proxyBy: mine.includes(p_unit) ? 'member' : 'admin' } : { attendance: 'none', proxyUnit: null, proxyBy: null });
      return null;
    }
    case 'start_assembly': {
      const a = still(c.args.p_assembly);
      if (now() < (c.args.p_session === 1 ? a.meetsAt : a.secondAt)) stop('معاد الاجتماع لسه ماجاش');
      if (c.args.p_session === 1 && !quorum(a).met) stop('العدد ماكملش: لازم أكتر من نص الأعضاء. استنى معاد الاجتماع التاني (مادة 81)');
      if (!quorum(a).attending) stop('سجّل الحضور الأول');
      Object.assign(a, { status: 'open', session: c.args.p_session, startedAt: now() });
      return null;
    }
    case 'open_decision': {
      const v = vote(c.args.p_vote);
      if (meeting(v.assemblyId!).status !== 'open') stop('ابدأ الاجتماع الأول');
      still(v.assemblyId!);
      Object.assign(v, { status: 'open', openedAt: now() });
      return null;
    }
    case 'cast_vote':
    case 'record_hall_vote': {
      const { p_unit: unit, p_choice: choice } = c.args;
      const v = openVote(c.args.p_vote);
      const a = v.assemblyId ? meeting(v.assemblyId) : null;
      const x = a?.units.find((u) => u.unit === unit);
      const had = v.ballots.find((b) => b.unit === unit);
      if (a && !attends(a, unit)) stop('التصويت للحاضرين في الاجتماع أو اللي موكّلين حد حاضر');
      if (c.name === 'record_hall_vote' && had && had.via !== 'hall') stop('الوحدة دي صوّتت بنفسها');
      if (v.secret) {
        if (had) stop('صوت الوحدة دي اتسجل. التصويت السري مايتغيرش بعد ما يتبعت');
        if (a && inArrears(d, v.buildingId).includes(unit)) stop('على الوحدة متأخرات، والقانون مابيحسبش صوتها لحد ما تسدد (مادة 81)');
        const t = (v.tally ??= {});
        t[choice] = { n: (t[choice]?.n ?? 0) + 1, w: (t[choice]?.w ?? 0) + (x?.weight ?? 1) };
      }
      const via = c.name === 'record_hall_vote' ? 'hall' : x?.attendance === 'proxy' ? 'proxy' : 'app';
      v.ballots = [...v.ballots.filter((b) => b.unit !== unit), { unit, via, choice: v.secret ? null : choice, counted: null }];
      return null;
    }
    case 'close_vote': {
      const v = openVote(c.args.p_vote);
      const result = count(d, v);
      Object.assign(v, { status: 'closed', closedAt: now(), result, ballots: v.ballots.map((b) => ({ ...b, counted: v.kind === 'poll' ? null : !result.late?.includes(b.unit) })) });
      return null;
    }
    case 'cancel_vote':
      Object.assign(vote(c.args.p_vote), { status: 'cancelled', closedAt: now() });
      return null;
    case 'end_assembly': {
      const a = still(c.args.p_assembly);
      dropDrafts(a.id);
      Object.assign(a, { status: 'ended', endedAt: now(), notes: c.args.p_notes });
      return null;
    }
    case 'cancel_assembly': {
      const a = still(c.args.p_assembly);
      if (a.status !== 'called') stop('الاجتماع بدأ، فماينفعش يتلغى. أنهيه بدل كده');
      dropDrafts(a.id);
      a.status = 'cancelled';
      return null;
    }
    case 'set_minutes_sent': {
      const a = meeting(c.args.p_assembly);
      if (a.status !== 'ended') stop('المحضر بيتبعت بعد ما الاجتماع يخلص');
      const on = c.args.p_on;
      if (on && (on > localDate() || on < localDate(new Date(a.startedAt!)))) stop('تاريخ الإرسال لازم يكون بعد الاجتماع ومش بعد النهارده');
      Object.assign(a, { sentOn: on, sentNote: on ? c.args.p_note.trim() || null : null });
      return null;
    }
    case 'save_vote_weights':
      d.votes.weights[c.args.p_building] = c.args.p_rows;
      return null;
  }
}
