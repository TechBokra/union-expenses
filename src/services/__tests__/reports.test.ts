import { describe, expect, it } from 'vitest';
import { summarize, summarizeByFund } from '../reports';
import type { ExpenseCategory, Transaction } from '../../types';

const tx = (type: 'income' | 'expense', amount: number, status: 'Paid' | 'Unpaid', categoryId = 'res'): Transaction => ({
  id: Math.random().toString(36),
  buildingId: 'b1',
  categoryId,
  type,
  date: '2026-01-01',
  description: '',
  amount,
  status,
  createdBy: 'u',
  createdAt: '2026-01-01',
});

describe('summarize', () => {
  it('counts only paid money in the balance and tracks unpaid bills', () => {
    const s = summarize([tx('income', 1000, 'Paid'), tx('expense', 300, 'Paid'), tx('expense', 200, 'Unpaid')], 50);
    expect(s).toEqual({ opening: 50, income: 1000, expense: 300, balance: 750, unpaid: 200 });
  });
});

describe('summarizeByFund', () => {
  it('splits residents fund from owners fund with their own opening balances', () => {
    const cats = [
      { id: 'res', key: 'internal_residents' },
      { id: 'own', key: 'building_obligations' },
    ] as unknown as ExpenseCategory[];
    const f = summarizeByFund(
      [tx('income', 500, 'Paid', 'res'), tx('expense', 800, 'Paid', 'own')],
      cats,
      { residencyOpeningBalance: 100, buildingOpeningBalance: 1000 } as never,
    );
    expect(f.residency.balance).toBe(600);
    expect(f.building.balance).toBe(200);
  });
});
