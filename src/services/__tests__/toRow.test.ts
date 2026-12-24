import { describe, expect, it } from 'vitest';
import { toRow } from '../unionOps';

describe('toRow', () => {
  it('names the columns and leaves out what is missing', () => {
    expect(toRow({ paidByName: 'منى', supplier: undefined })).toEqual({ paid_by_name: 'منى' });
  });
  it('empties a column whose value was cleared', () => {
    expect(toRow({ vault: 'cash_drawer' }, [], { vault: 'cash_drawer', referenceCode: 'A1' })).toEqual({ vault: 'cash_drawer', reference_code: null });
  });
  it('never touches an omitted column', () => {
    expect(toRow({ a: 1 }, ['photoPath'], { photoPath: 'x' })).toEqual({ a: 1 });
  });
});
