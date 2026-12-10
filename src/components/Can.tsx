import type { ReactNode } from 'react';
import { useIsAdmin } from '../store/session';

/** Renders children only for the union admin. */
export function AdminOnly({ children }: { children: ReactNode }) {
  return useIsAdmin() ? <>{children}</> : null;
}
