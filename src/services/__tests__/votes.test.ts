import { describe, expect, it } from 'vitest';
import { demoRoll } from '../../demo/votes';
import type { Unit } from '../../types';
import { attends, quorum, share, type Assembly, type AssemblyUnit } from '../votes';

const seat = (unit: string, attendance: AssemblyUnit['attendance'], proxyUnit: string | null = null) =>
  ({ unit, name: '', kind: 'owner', weight: 1, attendance, proxyUnit, proxyBy: null }) as AssemblyUnit;
const meeting = (units: AssemblyUnit[]) => ({ units }) as Assembly;

describe('assembly quorum (art. 81)', () => {
  it('needs more than half of the members', () => {
    expect(quorum(meeting([seat('1', 'present'), seat('2', 'present'), seat('3', 'none'), seat('4', 'none')]))).toMatchObject({ met: false, needed: 3 });
    expect(quorum(meeting([seat('1', 'present'), seat('2', 'present'), seat('3', 'none')])).met).toBe(true);
  });
  it('counts a proxy only when the member holding it is there', () => {
    const a = meeting([seat('1', 'present'), seat('2', 'proxy', '1'), seat('3', 'proxy', '4'), seat('4', 'none')]);
    expect(['1', '2', '3', '4'].map((u) => attends(a, u))).toEqual([true, true, false, false]);
  });
});

describe('who votes and with what weight (law art. 77, regulations art. 157)', () => {
  const unit = (unitNumber: string, areaM2: number) => ({ id: unitNumber, buildingId: 'b', unitNumber, areaM2 }) as Unit;
  const units = [unit('1', 100), unit('2', 50)];
  const meta = { '1': { occupancy: 'rented', ownerName: 'مالك', tenantName: 'مستأجر' }, '2': { unitType: 'shop', ownerName: 'محل' } } as unknown as Parameters<typeof demoRoll>[3];
  it('uses the land share when every unit has one, and doubles shops and offices', () => {
    const roll = demoRoll({ units }, [{ unit: '1', land: 20, oldLease: false }, { unit: '2', land: 10, oldLease: false }], 'b', meta);
    expect([roll.basis, ...roll.units.map((u) => u.weight)]).toEqual(['land', 20, 20]);
  });
  it('falls back to the area when a land share is missing', () => {
    const roll = demoRoll({ units }, [{ unit: '1', land: 20, oldLease: false }], 'b', meta);
    expect([roll.basis, ...roll.units.map((u) => u.weight)]).toEqual(['area', 100, 100]);
  });
  it('gives a rented unit to its owner, and to the tenant only with an old lease', () => {
    const who = (oldLease: boolean) => demoRoll({ units }, [{ unit: '1', land: 0, oldLease }], 'b', meta).units[0];
    expect(who(false)).toMatchObject({ kind: 'owner', name: 'مالك' });
    expect(who(true)).toMatchObject({ kind: 'tenant', name: 'مستأجر' });
  });
});

it('shares never divide by zero', () => expect([share(1, 3), share(1, 0)]).toEqual([33.3, 0]));
