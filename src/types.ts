export type Role = 'UnionAdmin' | 'Resident' | 'Contractor';
export type TxType = 'expense' | 'income';
export type TxStatus = 'Paid' | 'Unpaid';
export type OccupantType = 'resident' | 'owner' | 'tenant';
export const OCCUPANT_LABEL: Record<OccupantType, string> = { resident: 'مقيم', owner: 'صاحب العقار', tenant: 'مستأجر' };
export type UnitOccupancy = 'owner_occupied' | 'rented' | 'vacant';
export const UNIT_OCCUPANCY_LABEL: Record<UnitOccupancy, string> = {
  owner_occupied: 'المالك مقيم',
  rented: 'مؤجرة لمستأجر',
  vacant: 'مغلقة',
};
export type CategoryKey = 'internal_residents' | 'building_obligations';

export interface Building {
  id: string;
  name: string;
  address: string;
  unitCount: number;
  adminContact: string;
  photoPath?: string;
}

export interface ExpenseCategory {
  id: string;
  key: CategoryKey;
  name: string;
}

export interface Transaction {
  id: string;
  buildingId: string;
  categoryId: string;
  type: TxType;
  date: string; // ISO yyyy-mm-dd
  description: string;
  amount: number; // EGP
  status: TxStatus;
  unitNumber?: string;
  contractorId?: string; // contractor this job is assigned to (they only see their own)
  createdBy: string;
  createdAt: string;
}

export interface Attachment {
  id: string;
  transactionId: string;
  type: 'invoice' | 'photo';
  fileName: string;
  mime: string;
  blob?: Blob; // phase 1: stored in IndexedDB
  storagePath?: string; // phase 2: Supabase Storage
}

export interface Unit {
  id: string;
  buildingId: string;
  unitNumber: string;
  areaM2: number;
  monthlyFee: number; // EGP - residency/operating fee
}

export interface User {
  id: string;
  name: string;
  role: Role;
  buildingId: string;
}

export interface Announcement {
  id: string;
  buildingId: string;
  title: string;
  body: string;
  date: string;
}

export const ROLE_LABEL: Record<Role, string> = {
  UnionAdmin: 'مدير الاتحاد',
  Resident: 'عضو',
  Contractor: 'مقاول',
};
export const STATUS_LABEL: Record<TxStatus, string> = { Paid: 'مدفوع', Unpaid: 'غير مدفوع' };
export const TYPE_LABEL: Record<TxType, string> = { expense: 'مصروف', income: 'إيراد' };
