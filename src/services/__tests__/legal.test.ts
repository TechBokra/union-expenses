import { describe, expect, it } from 'vitest';
import type { FeeDecision } from '../../types';
import { boardTerm, finalAccountDue, lacksVicePresident, waitingFees } from '../legal';

describe('board term', () => {
  it('ends three years after the election', () => {
    expect(boardTerm({ boardElectedOn: '2024-03-31' }, '2026-12-25')).toEqual({ ends: '2027-03-31', daysLeft: 96, state: 'ok' });
    expect(boardTerm({ boardElectedOn: '2024-03-31' }, '2026-12-31')?.state).toBe('soon');
    expect(boardTerm({ boardElectedOn: '2024-03-31' }, '2027-03-31')?.state).toBe('over');
  });
  it('handles 29 February and an unknown day', () => {
    expect(boardTerm({ boardElectedOn: '2024-02-29' }, '2026-01-01')?.ends).toBe('2027-02-28');
    expect(boardTerm({}, '2026-01-01')).toBeNull();
  });
});

it('asks for a vice president above seven units, once there is a board', () => {
  expect(lacksVicePresident(8, [{ title: 'president' }])).toBe(true);
  expect(lacksVicePresident(7, [{ title: 'president' }])).toBe(false);
  expect(lacksVicePresident(8, [])).toBe(false);
  expect(lacksVicePresident(8, [{ title: 'vice_president' }])).toBe(false);
});

describe('final account', () => {
  const p = { unitCount: 6, transactions: [{ date: '2026-05-01', status: 'Paid' as const }], accounts: [], today: '2027-01-15' };
  it('is due by the end of February, for the year before', () => {
    expect(finalAccountDue(p)).toEqual({ year: 2026, deadline: '2027-02-28', daysLeft: 44 });
    expect(finalAccountDue({ ...p, today: '2028-01-15', transactions: [{ date: '2027-05-01', status: 'Paid' }] })?.deadline).toBe('2028-02-29');
    expect(finalAccountDue({ ...p, today: '2027-03-02' })?.daysLeft).toBe(-2);
  });
  it('is not asked for in small buildings, without records or once approved', () => {
    expect(finalAccountDue({ ...p, unitCount: 4 })).toBeNull();
    expect(finalAccountDue({ ...p, transactions: [] })).toBeNull();
    expect(finalAccountDue({ ...p, accounts: [{ year: 2026 }] })).toBeNull();
  });
});

describe('fees waiting for a decision', () => {
  const change = (n: number, was: number, fee: number, decidedOn?: string): FeeDecision => ({
    id: String(n), createdByName: '', createdAt: `2026-01-0${n}T00:00:00Z`, decidedOn, units: [{ unitNumber: '1', fund: 'residency', was, fee }],
  });
  it('keeps the last agreed fee and drops a change that was undone', () => {
    expect(waitingFees([change(2, 350, 400), change(1, 300, 350)])).toEqual([{ unitNumber: '1', fund: 'residency', was: 300, fee: 400 }]);
    expect(waitingFees([change(1, 300, 350), change(2, 350, 300)])).toEqual([]);
  });
  it('is settled by a later decision, not by an earlier one', () => {
    expect(waitingFees([change(1, 300, 350), change(2, 350, 400, '2026-01-02')])).toEqual([]);
    expect(waitingFees([change(1, 300, 350, '2026-01-01'), change(2, 350, 400)])).toHaveLength(1);
  });
});
