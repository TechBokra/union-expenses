import { describe, expect, it } from 'vitest';
import { computeUnitArrears } from '../../services/arrears';
import { budgetReport, sumFees } from '../../services/budget';
import { fundMovements, fundPosition, pendingRecurring } from '../../services/fund';
import { approvalProblem } from '../../services/jobs';
import { summarize, summarizeByFund } from '../../services/reports';
import { VAULTS } from '../../types';
import { isDemoPath } from '../mode';
import { DEMO_A, DEMO_B } from '../roles';
import { buildDemo } from '../seed';

// The demo is dated from the visitor's day, so it has to hold on the first and last days of a month and a year too.
describe.each(['2026-12-23', '2027-01-01', '2027-02-28', '2027-05-04', '2027-10-31', '2028-02-29', '2027-12-31'])('demo data on %s', (today) => {
  const { data, ops } = buildDemo(today);
  const month = today.slice(0, 7);
  const year = Number(today.slice(0, 4));

  it('has nothing dated after today', () => {
    const dates = [
      ...data.transactions.map((t) => t.date),
      ...data.compound.expenses.map((e) => e.date),
      ...data.announcements.map((a) => a.date),
      ...Object.values(ops).flatMap((o) => [...o.vaultTransfers.map((t) => t.date), ...o.maintenanceTickets.map((t) => t.createdAt.slice(0, 10)), ...o.meetingDecisions.map((x) => x.meetingDate)]),
    ];
    expect(dates.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today)).toBe(true);
  });

  describe.each([DEMO_A, DEMO_B])('%s', (id) => {
    const rows = data.transactions.filter((t) => t.buildingId === id);
    const o = ops[id];
    const units = data.units.filter((u) => u.buildingId === id).map((u) => ({ ...u, ...o.unitMeta[u.unitNumber] }));
    const position = fundPosition(rows, o.txMeta, o.financeConfig, o.vaultTransfers);

    it('shows the same balance on every screen', () => {
      expect(position.unplaced).toBe(0);
      expect(position.total).toBe(summarize(rows, o.financeConfig.residencyOpeningBalance + o.financeConfig.buildingOpeningBalance).balance);
      const f = summarizeByFund(rows, data.categories, o.financeConfig);
      expect(f.residency.balance + f.building.balance).toBeCloseTo(position.total, 2);
      expect(f.residency.balance).toBeGreaterThan(0);
      expect(f.building.balance).toBeGreaterThan(0);
    });
    it('never spends money a place does not have', () => {
      for (const v of VAULTS) {
        for (const x of fundMovements(rows, o.txMeta, o.financeConfig, o.vaultTransfers, v)) expect(x.after, `${v} ${x.date} ${x.title}`).toBeGreaterThanOrEqual(0);
      }
    });
    it('has paid, late and waiting units this month', () => {
      const a = computeUnitArrears({ units, transactions: rows, categories: data.categories, specialAssessments: o.specialAssessments, targetMonth: month, startMonth: data.startMonth });
      expect(a.paidThisMonthCount).toBeGreaterThan(units.length * 0.6);
      expect(a.delinquentUnitsCount).toBeGreaterThan(2);
    });
    it('keeps the yearly plan covered and inside its limits', () => {
      const r = budgetReport({ year, budget: o.budgets[0], transactions: rows, meta: o.txMeta, monthlyFees: sumFees(units), billingStart: data.startMonth });
      expect(r.lines.filter((l) => l.state === 'over' || l.state === 'unplanned')).toEqual([]);
      expect(r.gap).toBeGreaterThanOrEqual(0);
      if (id === DEMO_A) expect(r.lines.filter((l) => l.state === 'near').map((l) => l.item)).toEqual(['elevator_repair']);
    });
    it('waits only for the guard pay of this month', () => {
      expect(pendingRecurring(o.recurringExpenses, o.txMeta, month).map((p) => [p.recurring.item, p.month])).toEqual([['guard', month]]);
    });
    it('numbers receipts in order and links its records', () => {
      const receipts = rows.filter((t) => t.type === 'income').map((t) => o.txMeta[t.id].receiptNumber!.slice(-4));
      expect(receipts.map(Number)).toEqual(receipts.map((_, i) => i + 1));
      expect(o.receiptSeq).toBe(receipts.length);
      const ids = new Set(rows.map((t) => t.id));
      expect(ids.size).toBe(rows.length);
      for (const t of o.maintenanceTickets) if (t.expenseTxId) expect(ids.has(t.expenseTxId)).toBe(true);
      for (const r of o.paymentRequests) expect(r.status === 'approved').toBe(!!r.transactionId && ids.has(r.transactionId));
    });
    it('starts no job without what allows it, and gives none to a stranger', () => {
      const providers = new Set(o.serviceContacts.map((c) => c.id));
      for (const t of o.maintenanceTickets) {
        if (t.isJob && (t.status !== 'new' || t.providerId)) expect(approvalProblem(t, o.budgets, year, true), t.title).toBe('');
        if (t.contractorName) expect(providers.has(t.providerId!), t.title).toBe(true);
      }
      for (const u of data.jobUpdates.filter((x) => x.ticketId.startsWith(id))) expect(o.maintenanceTickets.some((t) => t.id === u.ticketId)).toBe(true);
    });
    it("matches the compound's books", () => {
      for (const c of data.compound.charges.filter((x) => x.building_id === id && x.transaction_id)) {
        expect(rows.find((t) => t.id === c.transaction_id)).toMatchObject({ amount: c.amount, status: 'Paid' });
      }
    });
  });

  it('splits every compound expense in full', () => {
    for (const e of data.compound.expenses) {
      expect(data.compound.charges.filter((c) => c.expense_id === e.id).reduce((s, c) => s + c.amount, 0)).toBeCloseTo(e.amount, 2);
    }
  });
});

it('runs only under /demo', () => {
  expect(['/demo', '/demo/', '/demo/fund'].every(isDemoPath)).toBe(true);
  expect(['/', '/democracy', '/b/demo', '/unit/demo-a/1/X'].some(isDemoPath)).toBe(false);
});
