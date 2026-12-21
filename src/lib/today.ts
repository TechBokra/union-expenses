import { useState } from 'react';

/** Today's date as YYYY-MM-DD in the user's own time zone (toISOString would give UTC, which is a day off around midnight in Egypt). */
export function localDate(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Today, read once when the component mounts so every render of the page agrees on the date. */
export function useToday() {
  const [day] = useState(() => localDate());
  return { day, month: day.slice(0, 7), year: day.slice(0, 4) };
}
