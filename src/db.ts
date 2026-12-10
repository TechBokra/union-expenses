import Dexie, { type Table } from 'dexie';
import type { Announcement, Attachment, Building, ExpenseCategory, Transaction, Unit, User } from './types';

export class AppDB extends Dexie {
  buildings!: Table<Building, string>;
  categories!: Table<ExpenseCategory, string>;
  transactions!: Table<Transaction, string>;
  attachments!: Table<Attachment, string>;
  users!: Table<User, string>;
  announcements!: Table<Announcement, string>;
  units!: Table<Unit, string>;

  constructor() {
    super('union-expenses');
    this.version(1).stores({
      buildings: 'id',
      categories: 'id, key',
      transactions: 'id, buildingId, categoryId, type, status, date, [buildingId+date]',
      attachments: 'id, transactionId',
      users: 'id, role, buildingId',
      announcements: 'id, buildingId, date',
    });
    this.version(2).stores({ units: 'id, buildingId, &[buildingId+unitNumber]' });
  }
}

export const db = new AppDB();
