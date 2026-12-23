import { describe, expect, it } from 'vitest';
import { centre, districtByName, DISTRICTS } from '../city';

describe('city neighborhoods', () => {
  it('has unique numbers and names', () => {
    expect(new Set(DISTRICTS.map((d) => d.n)).size).toBe(DISTRICTS.length);
    expect(new Set(DISTRICTS.map((d) => d.name)).size).toBe(DISTRICTS.length);
  });
  it('leaves out the numbers the plan does not label', () => {
    expect(DISTRICTS.filter((d) => [19, 21, 22].includes(d.n))).toEqual([]);
  });
  it('finds a neighborhood by its exact name only', () => {
    expect(districtByName(' الحي الثالث ')?.n).toBe(3);
    expect(districtByName('الحي الثالث عشر')?.n).toBe(13);
    expect(districtByName('الحى الاول')?.n).toBe(1);
    expect(districtByName('الحيّ الأوّل')?.n).toBe(1);
    expect(districtByName('مدينة نصر')).toBeUndefined();
  });
  it('puts the label in the middle of the outline', () => {
    expect(centre('0,0 10,0 10,20 0,20')).toEqual([5, 10]);
  });
});
