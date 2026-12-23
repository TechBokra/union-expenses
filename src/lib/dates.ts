/** Friendly Arabic dates for the screens. Stored values stay YYYY-MM-DD and YYYY-MM. */
const parts = (iso: string) => iso.slice(0, 10).split('-').map(Number);

/** 2026-12-05 → ٥ ديسمبر (the year is added only when it isn't the current one). */
export function fmtDay(iso: string): string {
  const [y, m, d] = parts(iso);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString('ar-EG', {
    day: 'numeric',
    month: 'long',
    ...(y === new Date().getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** 2026-12 → ديسمبر ٢٠٢٦ */
export function fmtMonth(ym: string, withYear = true): string {
  const [y, m] = parts(ym);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleDateString('ar-EG', { month: 'long', ...(withYear ? { year: 'numeric' } : {}) });
}

export const num = (n: number) => n.toLocaleString('ar-EG');
