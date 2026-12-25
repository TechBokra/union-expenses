import { mutate, useSharedQuery } from '../data';
import { check } from '../data/fetchAll';
import { supabase } from '../data/supabase';
import { useSession } from '../store/session';

/**
 * Residents' votes. The rules live in the database (0028_votes.sql); the demo has its own copy in demo/votes.ts.
 * A 'poll' is an opinion and binds nobody. A 'decision' is a resolution of the general assembly, voted on in a meeting.
 */
export type VoteChoice = 'yes' | 'no' | 'abstain';
export const CHOICES: [VoteChoice, string][] = [
  ['yes', 'موافق'],
  ['no', 'غير موافق'],
  ['abstain', 'ممتنع'],
];
export const choiceLabel = (c: VoteChoice) => CHOICES.find(([k]) => k === c)![1];

export type Attendance = 'none' | 'present' | 'proxy' | 'excused';

export interface AssemblyUnit {
  unit: string;
  name: string;
  kind: 'owner' | 'tenant';
  weight: number;
  attendance: Attendance;
  proxyUnit: string | null;
  proxyBy: 'member' | 'admin' | null;
}
export interface Assembly {
  id: string;
  title: string;
  place: string;
  agenda: string;
  invitedOn: string;
  meetsAt: string;
  secondAt: string;
  status: 'called' | 'open' | 'ended' | 'cancelled';
  session: 1 | 2 | null;
  basis: 'land' | 'area';
  startedAt: string | null;
  endedAt: string | null;
  notes: string;
  /** Marked by hand when a copy of the minutes went to the local unit. */
  sentOn: string | null;
  sentNote: string | null;
  createdAt: string;
  units: AssemblyUnit[];
}
export interface VoteResult {
  /** n: units, w: their weight. */
  choices: Partial<Record<VoteChoice, { n: number; w: number }>>;
  members: number;
  passed: boolean;
  attending?: number;
  attendingWeight?: number;
  /** Present or represented, and owing nothing. */
  entitled?: number;
  entitledWeight?: number;
  basis?: 'land' | 'area';
  passedByHeads?: boolean;
  /** Units whose vote didn't count because of arrears: admins and auditors see which, the others how many. */
  late?: string[];
  lateCount?: number;
}
export interface Ballot {
  unit: string;
  via: 'app' | 'proxy' | 'hall';
  choice: VoteChoice | null;
  counted: boolean | null;
}
export interface VoteItem {
  id: string;
  kind: 'poll' | 'decision';
  assemblyId: string | null;
  title: string;
  details: string;
  secret: boolean;
  board: boolean;
  units: string[] | null;
  closesAt: string | null;
  openedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  status: 'draft' | 'open' | 'closed' | 'cancelled';
  /** Added after the members were called to the meeting. */
  late: boolean;
  result: VoteResult | null;
  ballots: Ballot[];
}
export interface BuildingVotes {
  /** Units the signed-in person votes for in polls, and as a member of the assembly. */
  pollUnits: string[];
  memberUnits: string[];
  /** Units with arrears, among those the person may know about. */
  owing: string[];
  assemblies: Assembly[];
  votes: VoteItem[];
}
export interface DecisionDraft {
  title: string;
  details: string;
  board: boolean;
  secret: boolean;
}
export interface UnitWeight {
  unit: string;
  land: number;
  oldLease: boolean;
}

/** The changes, by their name on the server and what each one takes. */
export interface VoteCalls {
  create_poll: { p_building: string; p_title: string; p_details: string; p_closes_at: string; p_secret: boolean; p_units: string[] | null };
  create_assembly: {
    p_building: string;
    p_title: string;
    p_place: string;
    p_agenda: string;
    p_invited_on: string;
    p_meets_at: string;
    p_second_at: string;
    p_items: DecisionDraft[];
  };
  add_decision: { p_assembly: string; p_title: string; p_details: string; p_board: boolean; p_secret: boolean };
  set_attendance: { p_assembly: string; p_unit: string; p_state: Exclude<Attendance, 'proxy'> };
  set_proxy: { p_assembly: string; p_unit: string; p_to: string | null };
  start_assembly: { p_assembly: string; p_session: 1 | 2 };
  open_decision: { p_vote: string };
  cast_vote: { p_vote: string; p_unit: string; p_choice: VoteChoice };
  record_hall_vote: { p_vote: string; p_unit: string; p_choice: VoteChoice };
  close_vote: { p_vote: string };
  cancel_vote: { p_vote: string };
  end_assembly: { p_assembly: string; p_notes: string };
  cancel_assembly: { p_assembly: string };
  set_minutes_sent: { p_assembly: string; p_on: string | null; p_note: string };
  save_vote_weights: { p_building: string; p_rows: UnitWeight[] };
}

/** Runs one change and refreshes what is on screen. Throws with a message for the user. */
export const voteCall = <K extends keyof VoteCalls>(name: K, args: VoteCalls[K]): Promise<string | null> =>
  mutate(async () => {
    if (!supabase) return (await import('../demo/votes')).demoVoteCall(name, args);
    return check(await supabase.rpc(name, args)) as string | null;
  });

const NONE: BuildingVotes = { pollUnits: [], memberUnits: [], owing: [], assemblies: [], votes: [] };

/** Null until the first answer arrives. */
export function useVotes(buildingId: string): BuildingVotes | null {
  const { userId, role } = useSession();
  return useSharedQuery(
    ['votes', buildingId, userId, role],
    async () => {
      if (!buildingId || role === 'Contractor') return NONE;
      if (!supabase) return (await import('../demo/votes')).demoVotes(buildingId);
      return (check(await supabase.rpc('building_votes', { p_building: buildingId })) as BuildingVotes | null) ?? NONE;
    },
    null as BuildingVotes | null,
  );
}

export function useWeights(buildingId: string): UnitWeight[] | null {
  return useSharedQuery(
    ['vote-weights', buildingId],
    async () => {
      if (!supabase) return (await import('../demo/votes')).demoWeights(buildingId);
      const rows = check(await supabase.from('unit_details').select('unit_number, land_m2, old_lease').eq('building_id', buildingId)) as {
        unit_number: string;
        land_m2: number | null;
        old_lease: boolean;
      }[];
      return rows.map((r) => ({ unit: r.unit_number, land: r.land_m2 ?? 0, oldLease: r.old_lease }));
    },
    null as UnitWeight[] | null,
  );
}

/** Present in person, or represented by a member who is. */
export function attends(a: Assembly, unit: string): boolean {
  const x = a.units.find((u) => u.unit === unit);
  return x?.attendance === 'present' || (x?.attendance === 'proxy' && a.units.find((u) => u.unit === x.proxyUnit)?.attendance === 'present');
}

export function quorum(a: Assembly) {
  const attending = a.units.filter((u) => attends(a, u.unit)).length;
  return { members: a.units.length, attending, met: attending * 2 > a.units.length, needed: Math.floor(a.units.length / 2) + 1 };
}

/** Units this person can vote for in an open vote now: their own, and in a meeting also those that gave them a proxy. */
export function myVotingUnits(data: BuildingVotes, v: VoteItem): string[] {
  if (v.status !== 'open') return [];
  if (v.kind === 'poll') return data.pollUnits.filter((u) => !v.units || v.units.includes(u));
  const a = data.assemblies.find((x) => x.id === v.assemblyId);
  if (!a) return [];
  return a.units
    .filter((x) => attends(a, x.unit) && data.memberUnits.includes(x.attendance === 'proxy' ? x.proxyUnit! : x.unit))
    .map((x) => x.unit);
}

/** Open votes still waiting for this person. */
export const waitingVotes = (data: BuildingVotes) =>
  data.votes.filter((v) => myVotingUnits(data, v).some((u) => !v.ballots.some((b) => b.unit === u)));

export const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

/** "الخميس ٧ يناير، ٦:٠٠ م", in Egypt's time wherever the phone is. */
export const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });
