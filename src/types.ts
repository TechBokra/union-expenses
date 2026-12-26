export type Role = 'UnionAdmin' | 'Resident' | 'Contractor';
export type TxType = 'expense' | 'income';
export type TxStatus = 'Paid' | 'Unpaid';
export type OccupantType = 'resident' | 'owner' | 'tenant';
export const OCCUPANT_LABEL: Record<OccupantType, string> = { resident: 'مقيم', owner: 'صاحب العقار', tenant: 'مستأجر' };

export type UnitOccupancy = 'owner_occupied' | 'rented' | 'vacant';
export const UNIT_OCCUPANCY_LABEL: Record<UnitOccupancy, string> = {
  owner_occupied: 'مع المالك',
  rented: 'مع مستأجر',
  vacant: 'مقفولة',
};

export type UnitType = 'apartment' | 'shop' | 'office';
export const UNIT_TYPE_LABEL: Record<UnitType, string> = {
  apartment: 'شقة سكنية',
  shop: 'محل تجاري',
  office: 'وحدة إدارية',
};

export type PaymentMethod = 'cash' | 'instapay' | 'wallet' | 'bank_transfer';
export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'كاش / نقدي',
  instapay: 'إنستاباي',
  wallet: 'محفظة إلكترونية',
  bank_transfer: 'تحويل بنكي',
};

export type VaultType = 'cash_drawer' | 'bank_instapay' | 'emergency_reserve';
export const VAULT_LABEL: Record<VaultType, string> = {
  cash_drawer: 'الخزينة النقدية',
  bank_instapay: 'الحساب البنكي / إنستاباي',
  emergency_reserve: 'احتياطي الطوارئ والأصول',
};
export const VAULTS = Object.keys(VAULT_LABEL) as VaultType[];

export type BoardTitle = 'president' | 'vice_president' | 'treasurer' | 'board_member' | 'auditor';
export const BOARD_TITLE_LABEL: Record<BoardTitle, string> = {
  president: 'رئيس الاتحاد',
  vice_president: 'نائب الرئيس',
  treasurer: 'أمين الصندوق',
  board_member: 'عضو مجلس إدارة',
  auditor: 'مراجع حسابات (للاطلاع)',
};

export type MaintenanceCategory = 'elevator' | 'plumbing' | 'electricity' | 'cleaning' | 'general';
export const MAINT_CATEGORY_LABEL: Record<MaintenanceCategory, string> = {
  elevator: 'مصاعد',
  plumbing: 'سباكة ومياه',
  electricity: 'كهرباء وإنارة',
  cleaning: 'نظافة وحراسة',
  general: 'أعمال عامة وترميم',
};

/** review: the provider says it is finished, and an admin has not looked yet. */
export type MaintenanceStatus = 'new' | 'in_progress' | 'review' | 'resolved';
export const MAINT_STATUS_LABEL: Record<MaintenanceStatus, string> = {
  new: 'لسه ما بدأش',
  in_progress: 'شغالين عليه',
  review: 'خلص ومستني المراجعة',
  resolved: 'خلص',
};

/** 'normal' is the medium one. */
export type MaintenancePriority = 'urgent' | 'normal' | 'low';
export const MAINT_PRIORITY_LABEL: Record<MaintenancePriority, string> = {
  urgent: 'عاجل',
  normal: 'متوسط',
  low: 'غير عاجل',
};

/** What allows a job (regulations, article 168). */
export type JobApproval = 'budget' | 'decision' | 'urgent';

export type ProviderKind = 'maintenance' | 'cleaning' | 'security' | 'other';
export const PROVIDER_KIND_LABEL: Record<ProviderKind, string> = {
  maintenance: 'صيانة',
  cleaning: 'نضافة',
  security: 'أمن وحراسة',
  other: 'خدمة تانية',
};

export type PaymentRequestStatus = 'pending' | 'approved' | 'rejected';
export const PAYMENT_REQ_STATUS_LABEL: Record<PaymentRequestStatus, string> = {
  pending: 'بانتظار المراجعة',
  approved: 'معتمد',
  rejected: 'مرفوض',
};

export type CategoryKey = 'internal_residents' | 'building_obligations';

export interface Building {
  id: string;
  name: string;
  address: string;
  unitCount: number;
  adminContact: string;
  photoPath?: string;
  /** District shown next to the name in the public search. */
  area?: string;
  /** Public code of the building's own entry page: /b/:linkCode */
  linkCode?: string;
  searchable?: boolean;
  /** The site's staff took it out of the public search. */
  staffHidden?: boolean;
  compoundId?: string;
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
  /** Who an expense is owed or paid to: an entry of the building's service providers. */
  providerId?: string;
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

export interface Announcement {
  id: string;
  buildingId: string;
  title: string;
  body: string;
  date: string;
  /** Only the units of this group see it; missing means everyone. */
  groupId?: string;
}

/** Some of the units under one name, to aim an announcement or a claim at. */
export interface UnitGroup {
  id: string;
  buildingId: string;
  name: string;
  unitNumbers: string[];
}

/** Units that don't share in the cost of some items, such as the ground floor and the lift. */
export interface ItemExemption {
  id: string;
  buildingId: string;
  /** Keys from services/expenseItems. */
  items: string[];
  unitNumbers: string[];
  reason: string;
  /** The assembly's decision, written by services/decisions only. */
  voteId?: string;
  decidedOn?: string;
  decisionNote?: string;
  /** False: waits for the assembly's decision and applies to nothing. Set by the server. */
  inForce?: boolean;
}

export type FeeFund = 'residency' | 'owner';

/** One time that monthly fees were changed, with the assembly's decision behind it or none yet. */
export interface FeeDecision {
  id: string;
  /** Missing: from the start of the accounts. */
  fromMonth?: string;
  voteId?: string;
  decidedOn?: string;
  decisionNote?: string;
  createdByName: string;
  createdAt: string;
  /** Residents get the lines of their own units only. */
  units: { unitNumber: string; fund: FeeFund; was: number; fee: number }[];
}

/** The union's registration at the local unit, and when its board was elected. */
export interface UnionRegistry {
  regNumber?: string;
  regDate?: string;
  regOffice?: string;
  boardElectedOn?: string;
  boardVoteId?: string;
  boardNote?: string;
}

/** The general assembly approved the account of a year. */
export interface FinalAccount {
  id: string;
  year: number;
  voteId?: string;
  decidedOn: string;
  decisionNote?: string;
}

/** The fee a unit had up to and including a month, kept when it changed so that past months stay as they were. */
export interface FeeChange {
  unitNumber: string;
  fund: FeeFund;
  untilMonth: string;
  fee: number;
}

export interface TxMeta {
  txId: string;
  paymentMethod?: PaymentMethod;
  vault?: VaultType;
  receiptNumber?: string;
  referenceCode?: string;
  paidByName?: string;
  /** What an expense was for: a key from services/expenseItems. */
  item?: string;
  supplier?: string;
  /** Set when the expense was made from a repeating one. */
  recurringId?: string;
  recurringMonth?: string;
}

/** Money moved between the union's own places. It is neither income nor spending. */
export interface VaultTransfer {
  id: string;
  buildingId: string;
  fromVault: VaultType;
  toVault: VaultType;
  amount: number;
  date: string;
  note: string;
  createdByName?: string;
  createdAt: string;
}

/** The real money counted in one place, next to what the records said at that moment. */
export interface CashCount {
  id: string;
  buildingId: string;
  vault: VaultType;
  recorded: number;
  actual: number;
  note: string;
  createdByName?: string;
  createdAt: string;
}

export interface Budget {
  id: string;
  buildingId: string;
  year: number;
  /** Planned amount per expense item. */
  lines: Record<string, number>;
  /** Expected income other than the units' monthly fees. */
  otherIncome: number;
  /** The day the general assembly approved it. Written by services/decisions; gone when the amounts change. */
  approvedOn?: string | null;
  voteId?: string;
  approvalNote?: string;
  /** When the amounts were last written. */
  changedAt?: string;
}

export interface RecurringExpense {
  id: string;
  buildingId: string;
  name: string;
  item: string;
  categoryKey: CategoryKey;
  amount: number;
  everyMonths: number;
  startMonth: string;
  supplier: string;
  providerId?: string;
  active: boolean;
  createdAt: string;
}

export interface ExpenseApproval {
  approvedName: string;
  approvedAt: string;
}

export interface BuildingFinanceConfig {
  residencyOpeningBalance: number;
  buildingOpeningBalance: number;
  vaultOpening: Record<VaultType, number>;
  instapayHandle: string;
  vodafoneCashNumber: string;
  bankAccountInfo: string;
}

export interface PaymentRequest {
  id: string;
  buildingId: string;
  unitNumber: string;
  fundKey: CategoryKey;
  amount: number;
  paymentMethod: PaymentMethod;
  vault: VaultType;
  referenceCode: string;
  month: string;
  notes: string;
  submittedBy: string;
  status: PaymentRequestStatus;
  receiptNumber?: string;
  transactionId?: string;
  rejectionReason?: string;
  proofDataUrl?: string;
  /** Where the picture is stored; proofDataUrl is then a link to it that ends after an hour. */
  proofPath?: string;
  proofName?: string;
  createdAt: string;
  reviewedAt?: string;
}

export interface SpecialAssessment {
  id: string;
  buildingId: string;
  title: string;
  date: string;
  totalAmount: number;
  splitMode: 'area' | 'equal';
  targetScope: 'all' | 'residential_only' | 'commercial_only';
  /** What it is for: a key from services/expenseItems. */
  item?: string;
  groupId?: string;
  perUnit: Record<string, number>;
  createdBy: string;
  createdAt: string;
}

export interface MaintenanceTicket {
  id: string;
  buildingId: string;
  unitNumber?: string;
  category: MaintenanceCategory;
  priority: MaintenancePriority;
  title: string;
  description: string;
  photoDataUrl?: string;
  photoPath?: string;
  status: MaintenanceStatus;
  contractorName?: string;
  /** An admin accepted it as work the building needs. Otherwise it is a report waiting for one. */
  isJob?: boolean;
  dueDate?: string;
  approval?: JobApproval;
  approvalNote?: string;
  voteId?: string;
  providerId?: string;
  estimatedCost?: number;
  expenseTxId?: string;
  reportedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceContact {
  id: string;
  buildingId: string;
  name: string;
  specialty: string;
  phone: string;
  notes?: string;
  isEmergency?: boolean;
  kind: ProviderKind;
  /** The provider's own account. Only their code links it. */
  userId?: string;
  /** The building stopped working with them; their history stays. */
  endedOn?: string;
}

/** One line of what happened on a job, between the admins and the provider. */
export interface JobUpdate {
  id: string;
  ticketId: string;
  providerId?: string;
  authorName: string;
  byAdmin: boolean;
  status?: MaintenanceStatus;
  note: string;
  /** The price the provider asks for. */
  amount?: number;
  photoPath?: string;
  photoUrl?: string;
  createdAt: string;
}

export interface BoardMemberRecord {
  id: string;
  buildingId: string;
  name: string;
  title: BoardTitle;
  unitNumber?: string;
  phone?: string;
  sinceDate?: string;
}

export interface MeetingDecision {
  id: string;
  buildingId: string;
  title: string;
  meetingDate: string;
  attendeesSummary: string;
  decisionsText: string;
  pollQuestion?: string;
  votes: Record<string, 'yes' | 'no' | 'abstain'>; // keyed by unitNumber or userId
  createdBy: string;
  createdAt: string;
  /** Marked by hand when a copy of the minutes went to the local unit. */
  sentOn?: string;
  sentNote?: string;
}

export interface AnnouncementComment {
  id: string;
  buildingId: string;
  announcementId: string;
  authorName: string;
  /** Set by the server: written by an admin of the building. */
  byAdmin?: boolean;
  unitNumber?: string;
  body: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  buildingId: string;
  actorName: string;
  actorRole: string;
  /** Written by the server itself, so it can't be skipped or changed from the app. */
  byServer?: boolean;
  action: string;
  target: string;
  details: string;
  createdAt: string;
}

export const ROLE_LABEL: Record<Role, string> = {
  UnionAdmin: 'مدير الاتحاد',
  Resident: 'عضو',
  Contractor: 'مقدم خدمة',
};
export const STATUS_LABEL: Record<TxStatus, string> = { Paid: 'مدفوع', Unpaid: 'غير مدفوع' };
export const TYPE_LABEL: Record<TxType, string> = { expense: 'مصروف', income: 'إيراد' };

/** Receipt numbers are stored as REC-2026-0007; people see them without the English letters. */
export const receiptLabel = (n: string) => n.replace(/^REC-/, '');
