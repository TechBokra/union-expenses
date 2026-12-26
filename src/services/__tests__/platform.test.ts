import { describe, expect, it } from 'vitest';
import { newAnswers, type AccountRequest } from '../accountRequests';
import { FREE_LIMITS, percentOf, unitChanges, type HelpUnit } from '../platform';

const request = (answered_at: string | null): AccountRequest => ({
  id: '1', kind: 'transfer', details: 'x', status: answered_at ? 'rejected' : 'pending', answer: '', created_at: '2026-12-01T00:00:00Z', answered_at,
});

const unit = (n: string, patch: Partial<HelpUnit> = {}): HelpUnit => ({
  unit: n, area: 0, type: 'apartment', occupancy: 'owner_occupied', people: 0, invited: false, ...patch,
});

describe('site admin helpers', () => {
  it('sends only what staff changed in a unit', () => {
    const saved = [unit('1', { area: 90 }), unit('2'), unit('3')];
    expect(unitChanges(saved, saved)).toEqual([]);
    expect(unitChanges(saved, [unit('1', { area: 90, type: 'shop' }), unit('2', { area: 120, invited: true }), unit('3', { people: 2 })])).toEqual([
      { unit: '1', type: 'shop' },
      { unit: '2', area: 120 },
    ]);
  });
  it('counts only the answers that arrived after the last look', () => {
    const rows = [request(null), request('2026-12-02T00:00:00+00:00'), request('2026-12-20T00:00:00+00:00')];
    expect(newAnswers(rows, '')).toBe(2);
    expect(newAnswers(rows, '2026-12-10T00:00:00.000Z')).toBe(1);
    expect(newAnswers(rows, '2026-12-23T00:00:00.000Z')).toBe(0);
  });
  it('never shows a used space as 0%', () => {
    expect(percentOf(0, FREE_LIMITS.db_bytes)).toBe(0);
    expect(percentOf(66_310, FREE_LIMITS.file_bytes)).toBe(1);
    expect(percentOf(FREE_LIMITS.db_bytes / 2, FREE_LIMITS.db_bytes)).toBe(50);
  });
});
