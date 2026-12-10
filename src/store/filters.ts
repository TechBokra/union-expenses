import { create } from 'zustand';
import type { TxStatus, TxType } from '../types';

export interface Filters {
  from?: string;
  to?: string;
  categoryId?: string;
  status?: TxStatus;
  type?: TxType;
  q?: string;
}

interface FilterState {
  filters: Filters;
  set: (patch: Partial<Filters>) => void;
  clear: () => void;
}

export const useFilters = create<FilterState>()((set) => ({
  filters: {},
  set: (patch) => set((s) => ({ filters: { ...s.filters, ...patch } })),
  clear: () => set({ filters: {} }),
}));
