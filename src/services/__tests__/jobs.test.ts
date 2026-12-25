import { describe, expect, it } from 'vitest';
import type { MaintenanceTicket, Transaction } from '../../types';
import { approvalProblem, byDue, isOpenJob, isWaitingReport, moneyByProvider } from '../jobs';
import { toRow } from '../unionOps';

const budgets = [{ year: 2026, approvedOn: '2026-03-01' }, { year: 2027, approvedOn: null }];

describe('what allows a job (regulations, article 168)', () => {
  it('lets a job be written down before it is approved, but not started or given to anyone', () => {
    expect(approvalProblem({ priority: 'normal' }, budgets, 2026)).toBe('');
    expect(approvalProblem({ priority: 'normal' }, budgets, 2026, true)).not.toBe('');
    expect(approvalProblem({ priority: 'low', providerId: 'p' }, budgets, 2026)).not.toBe('');
  });
  it('lets only urgent work go ahead by itself', () => {
    expect(approvalProblem({ priority: 'urgent' }, budgets, 2026, true)).toBe('');
    expect(approvalProblem({ priority: 'urgent', approval: 'urgent' }, budgets, 2026, true)).toBe('');
    expect(approvalProblem({ priority: 'normal', approval: 'urgent' }, budgets, 2026)).not.toBe('');
  });
  it("counts only this year's budget once the assembly approved it", () => {
    expect(approvalProblem({ priority: 'normal', approval: 'budget' }, budgets, 2026, true)).toBe('');
    expect(approvalProblem({ priority: 'normal', approval: 'budget' }, budgets, 2027)).not.toBe('');
  });
  it('asks which decision it was', () => {
    expect(approvalProblem({ priority: 'normal', approval: 'decision', approvalNote: '  ' }, budgets, 2026)).not.toBe('');
    expect(approvalProblem({ priority: 'normal', approval: 'decision', approvalNote: 'محضر 3' }, budgets, 2026)).toBe('');
    expect(approvalProblem({ priority: 'normal', approval: 'decision', voteId: 'v' }, budgets, 2026)).toBe('');
  });
});

it("adds up each provider's expenses only", () => {
  const tx = (p: Partial<Transaction>) => ({ type: 'expense', status: 'Paid', amount: 100, ...p }) as Transaction;
  const sums = moneyByProvider([tx({ providerId: 'a' }), tx({ providerId: 'a', status: 'Unpaid', amount: 0.1 }), tx({ providerId: 'a', status: 'Unpaid', amount: 0.2 }), tx({}), tx({ providerId: 'b', type: 'income' })]);
  expect([...sums]).toEqual([['a', { owed: 0.3, paid: 100 }]]);
});

it('tells a report from a job, and puts the nearest date first', () => {
  const t = (p: Partial<MaintenanceTicket>) => ({ status: 'new', createdAt: '2026-01-01', ...p }) as MaintenanceTicket;
  expect([t({}), t({ isJob: true }), t({ isJob: true, status: 'resolved' })].map((x) => [isWaitingReport(x), isOpenJob(x)])).toEqual([[true, false], [false, true], [false, false]]);
  expect([t({ id: 'none' }), t({ id: 'far', dueDate: '2026-05-01' }), t({ id: 'near', dueDate: '2026-02-01' })].sort(byDue).map((x) => x.id)).toEqual(['near', 'far', 'none']);
});

it('empties a date and a provider on the server when they are taken off', () => {
  expect(toRow({ dueDate: undefined, providerId: undefined }, [], { dueDate: '2026-01-01', providerId: 'p' })).toEqual({ due_date: null, provider_id: null });
});
