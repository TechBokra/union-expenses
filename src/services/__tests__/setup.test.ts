import { describe, expect, it } from 'vitest';
import { setupSteps, stepsFromMissing } from '../setup';

const empty = { hasPhoto: false, unitsWithArea: 0, unitsWithFee: 0, invites: 0, members: 0, transactions: 0 };

describe('setupSteps', () => {
  it('starts with nothing done', () => {
    expect(setupSteps(empty).filter((s) => s.done)).toHaveLength(0);
  });

  it('counts residents as invited once anyone joined, even without invites', () => {
    const steps = setupSteps({ ...empty, members: 3 });
    expect(steps.find((s) => s.id === 'invite')?.done).toBe(true);
  });

  it('is complete when every step is done', () => {
    const steps = setupSteps({ hasPhoto: true, unitsWithArea: 10, unitsWithFee: 10, invites: 2, members: 0, transactions: 1 });
    expect(steps.every((s) => s.done)).toBe(true);
  });

  it('gives site staff the same steps from the missing ones alone', () => {
    const steps = stepsFromMissing(['fees', 'first']);
    expect(steps.map((s) => s.id)).toEqual(setupSteps(empty).map((s) => s.id));
    expect(steps.filter((s) => !s.done).map((s) => s.id)).toEqual(['fees', 'first']);
  });
});
