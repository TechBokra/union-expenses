import { useSession, type BuildingRef } from '../store/session';

/** Demo ids and roles. Kept apart from the data so the app's first load stays small. */
export const DEMO_A = 'demo-a';
export const DEMO_B = 'demo-b';
export const DEMO_NAME_A = 'عمارة الياسمين (تجريبي)';
export const DEMO_NAME_B = 'عمارة النرجس (تجريبي)';
export const DEMO_ADMIN = 'demo-admin';
export const DEMO_ADMIN_2 = 'demo-admin-2';
/** The lift company, which serves both buildings, and the cleaner of the first one. */
export const DEMO_CONTRACTOR = 'demo-contractor';
export const DEMO_CLEANER = 'demo-cleaner';
/** The demo resident's units. */
export const RESIDENT_UNIT_A = '7';
export const RESIDENT_UNIT_B = '3';

export type DemoRole = 'admin' | 'resident' | 'auditor' | 'contractor' | 'cleaner';
export const DEMO_ROLE_LABEL: Record<DemoRole, string> = {
  admin: 'مدير',
  resident: 'ساكن',
  auditor: 'مراجع حسابات',
  contractor: 'شركة صيانة',
  cleaner: 'فرد النضافة',
};

const a: BuildingRef = { id: DEMO_A, name: DEMO_NAME_A, role: 'Resident' };
const b: BuildingRef = { id: DEMO_B, name: DEMO_NAME_B, role: 'Resident' };
const PROFILE: Record<DemoRole, { userId: string; name: string; buildings: BuildingRef[] }> = {
  admin: {
    userId: DEMO_ADMIN,
    name: 'أحمد سامي',
    buildings: [
      { ...a, role: 'UnionAdmin' },
      { ...b, role: 'UnionAdmin' },
    ],
  },
  resident: {
    userId: 'demo-resident',
    name: 'منى عادل',
    buildings: [
      { ...a, unitNumber: RESIDENT_UNIT_A, occupantType: 'owner', units: [{ unitNumber: RESIDENT_UNIT_A, occupantType: 'owner' }] },
      { ...b, unitNumber: RESIDENT_UNIT_B, occupantType: 'owner', units: [{ unitNumber: RESIDENT_UNIT_B, occupantType: 'owner' }] },
    ],
  },
  auditor: {
    userId: 'demo-auditor',
    name: 'هالة منير',
    buildings: [{ ...a, isAuditor: true, unitNumber: '9', occupantType: 'owner', units: [{ unitNumber: '9', occupantType: 'owner' }] }],
  },
  contractor: {
    userId: DEMO_CONTRACTOR,
    name: 'شركة صيانة المصاعد',
    buildings: [
      { ...a, role: 'Contractor' },
      { ...b, role: 'Contractor' },
    ],
  },
  cleaner: { userId: DEMO_CLEANER, name: 'عامل النظافة', buildings: [{ ...a, role: 'Contractor' }] },
};

export function enterDemoAs(role: DemoRole) {
  useSession.setState({ buildingId: DEMO_A, unitOf: {} });
  useSession.getState().setProfile(PROFILE[role]);
}

export const useDemoRole = (): DemoRole | undefined =>
  useSession((s) => (Object.keys(PROFILE) as DemoRole[]).find((r) => PROFILE[r].userId === s.userId));
