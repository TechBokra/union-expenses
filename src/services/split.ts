import { round2 } from './reports';

export type SplitMode = 'units' | 'equal';
export const SPLIT_LABEL: Record<SplitMode, string> = {
  units: 'حسب عدد وحدات كل عمارة',
  equal: 'بالتساوي على العمارات',
};

/**
 * Each building's share of a compound expense, in the order given. Mirrors add_compound_expense() in the
 * database (used for the preview only): rounding differences are absorbed so shares add up to the exact amount.
 */
export function splitShares(amount: number, unitCounts: number[], mode: SplitMode): number[] {
  return shareOut(amount, unitCounts.map((n) => (mode === 'units' ? n : 1)));
}

/** Shares an amount by weight, to the piastre, so that the shares always add up to exactly the amount. */
export function shareOut(amount: number, weights: number[]): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  if (!total || !(amount > 0)) return weights.map(() => 0);
  let upto = 0;
  return weights.map((w) => {
    const before = round2((amount * upto) / total);
    upto += w;
    return round2(round2((amount * upto) / total) - before);
  });
}
