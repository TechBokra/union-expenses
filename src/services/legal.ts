import type { BoardMemberRecord, FeeDecision, FeeFund, FinalAccount, Transaction, UnionRegistry } from '../types';
import type { FeeRow } from './fees';
import type { Assembly } from './votes';

/** Dates and duties the law puts on the union. The reminders the server sends use the same rules (send_legal_reminders). */

const DAY = 86_400_000;
const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / DAY);

/** Unions are for five units or more (law, article 72). Smaller buildings can use all of this, and are never asked for it. */
export const needsUnion = (unitCount: number) => unitCount >= 5;
/** Regulations, article 161. */
export const TERM_YEARS = 3;
const WARN_DAYS = 90;

export interface Term {
  ends: string;
  daysLeft: number;
  state: 'ok' | 'soon' | 'over';
}

/** The board's three years, or null while the day it was elected isn't known. */
export function boardTerm(registry: UnionRegistry, today: string): Term | null {
  if (!registry.boardElectedOn) return null;
  const [y, m, d] = registry.boardElectedOn.split('-').map(Number);
  // Elected on 29 February: the day before 1 March, like the database.
  const ends = iso(Math.min(Date.UTC(y + TERM_YEARS, m - 1, d), Date.UTC(y + TERM_YEARS, m, 0)));
  const daysLeft = daysBetween(today, ends);
  return { ends, daysLeft, state: daysLeft <= 0 ? 'over' : daysLeft <= WARN_DAYS ? 'soon' : 'ok' };
}

/** Law, article 78. */
export const lacksVicePresident = (unitCount: number, board: Pick<BoardMemberRecord, 'title'>[]) =>
  unitCount > 7 && board.length > 0 && !board.some((m) => m.title === 'vice_president');

export interface AccountDue {
  year: number;
  deadline: string;
  daysLeft: number;
}

/** Last year's account, when it still has to go to the assembly: within two months of the year's end (regulations, article 173). */
export function finalAccountDue(p: { unitCount: number; transactions: Pick<Transaction, 'date' | 'status'>[]; accounts: Pick<FinalAccount, 'year'>[]; today: string }): AccountDue | null {
  const year = Number(p.today.slice(0, 4)) - 1;
  if (!needsUnion(p.unitCount) || p.accounts.some((a) => a.year === year)) return null;
  if (!p.transactions.some((t) => t.status === 'Paid' && t.date.startsWith(String(year)))) return null;
  const deadline = iso(Date.UTC(year + 1, 2, 0));
  return { year, deadline, daysLeft: daysBetween(p.today, deadline) };
}

/** Finished meetings of the assembly whose minutes have no mark that a copy went to the local unit. The law gives no number of days. */
export const unsentMinutes = (assemblies: Pick<Assembly, 'status' | 'sentOn' | 'id' | 'title'>[]) => assemblies.filter((a) => a.status === 'ended' && !a.sentOn);

export interface WaitingFee {
  unitNumber: string;
  fund: FeeFund;
  /** What the assembly last agreed to, as far as the records tell. */
  was: number;
  fee: number;
}

/**
 * Fees that differ from what the assembly decided on. A later decision settles whatever came before it for the same unit,
 * and a fee that went back to what it was needs none.
 */
export function waitingFees(decisions: FeeDecision[]): WaitingFee[] {
  const open = new Map<string, WaitingFee>();
  for (const d of [...decisions].sort((a, b) => a.createdAt.localeCompare(b.createdAt)))
    for (const u of d.units) {
      const key = `${u.unitNumber}|${u.fund}`;
      if (d.decidedOn) open.delete(key);
      else open.set(key, { unitNumber: u.unitNumber, fund: u.fund, was: open.get(key)?.was ?? u.was, fee: u.fee });
    }
  return [...open.values()].filter((w) => w.was !== w.fee);
}

/** The latest change of one unit's fee, for its resident. */
export const lastFeeChange = (decisions: FeeDecision[], unit: string, fund: keyof FeeRow) =>
  [...decisions]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .flatMap((d) => d.units.filter((u) => u.unitNumber === unit && u.fund === fund).map((u) => ({ ...u, decision: d })))[0];
