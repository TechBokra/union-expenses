import { describe, expect, it } from 'vitest';
import { parseUnitRows } from '../unitsImport';

describe('parseUnitRows', () => {
  it('maps Arabic headers, Arabic digits and words to unit fields', () => {
    const { patches, unknown } = parseUnitRows(
      [
        { 'الوحدة': '١', 'المساحة': '١٢٠', 'اشتراك الإقامة': '٢٥٠', 'مساهمة الملاك': '100', 'النوع': 'شقة', 'الإشغال': 'مؤجرة', 'اسم المالك': 'أحمد', 'تليفون المستأجر': '٠١٠١٢٣٤٥٦٧٨' },
        { 'الوحدة': '2', 'النوع': 'محل تجاري', 'الإشغال': 'مغلقة' },
      ],
      ['1', '2', '3'],
    );
    expect(unknown).toEqual([]);
    expect(patches['1']).toEqual({ areaM2: 120, monthlyFee: 250, ownerFee: 100, unitType: 'apartment', occupancy: 'rented', ownerName: 'أحمد', tenantPhone: '01012345678' });
    expect(patches['2']).toEqual({ unitType: 'shop', occupancy: 'vacant' });
  });

  it('leaves empty cells alone and reports unit numbers the building does not have', () => {
    const { patches, unknown } = parseUnitRows(
      [{ 'الوحدة': '01', 'المساحة': '' }, { 'الوحدة': '9', 'المساحة': '80' }, { 'الوحدة': '' }],
      ['1', '2'],
    );
    expect(patches['1']).toEqual({});
    expect(unknown).toEqual(['9']);
  });

  it('puts back the leading 0 Excel drops from Egyptian mobile numbers', () => {
    const { patches } = parseUnitRows([{ 'الوحدة': '1', 'تليفون المالك': '1012345678' }], ['1']);
    expect(patches['1'].ownerPhone).toBe('01012345678');
  });

  it('accepts English headers', () => {
    const { patches } = parseUnitRows([{ unit: '3', area: '95', occupancy: 'owner' }], ['3']);
    expect(patches['3']).toEqual({ areaM2: 95, occupancy: 'owner_occupied' });
  });
});
