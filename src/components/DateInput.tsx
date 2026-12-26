import { useState } from 'react';
import { localDate } from '../lib/today';

/**
 * Date, month and time fields as Arabic lists. The browser's own pickers follow the phone's language,
 * so an English phone would show English months. Values stay YYYY-MM-DD, YYYY-MM and HH:MM.
 */
interface Props {
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  min?: string;
  max?: string;
}

const two = (n: number | string) => String(n).padStart(2, '0');
const ar = (n: number) => n.toLocaleString('ar-EG', { useGrouping: false });
const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2026, i, 1).toLocaleDateString('ar-EG', { month: 'long' }));
const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

function Part({ label, value, options, required, onChange }: { label: string; value: string; options: [string, string][]; required?: boolean; onChange: (v: string) => void }) {
  return (
    <select aria-label={label} value={value} required={required} onChange={(e) => onChange(e.target.value)}>
      {!(required && value) && <option value="">{label}</option>}
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
}

/** Keeps a half-picked value on the screen: the form hears about it only when it is whole, or empty again. */
function useParts(value: string, split: (v: string) => string[], join: (p: string[]) => string, onChange: (v: string) => void) {
  const [draft, setDraft] = useState<{ from: string; parts: string[] } | null>(null);
  const parts = draft && draft.from === value ? draft.parts : split(value);
  const set = (i: number, v: string) => {
    const next = parts.map((p, j) => (i === j ? v : p));
    const joined = next.every(Boolean) ? join(next) : '';
    setDraft(joined ? null : { from: '', parts: next });
    if (joined !== value) onChange(joined);
  };
  return [parts, set] as const;
}

/** Old buildings have old papers. The newest year comes first, so a long list costs nothing. */
const FIRST_YEAR = 1950;

function years(value: string, min?: string, max?: string): [string, string][] {
  const now = new Date().getFullYear();
  const own = Number(value.slice(0, 4)) || now;
  const from = min ? Number(min.slice(0, 4)) : FIRST_YEAR;
  const to = max ? Number(max.slice(0, 4)) : now + 5;
  return range(Math.min(from, own), Math.max(to, own))
    .reverse()
    .map((y) => [String(y), ar(y)]);
}
const months = MONTHS.map((m, i): [string, string] => [two(i + 1), m]);

/** Says why a whole date can't be used. The lists stay complete, so nothing the user picked disappears. */
function OutOfRange({ value, min, max }: { value: string; min?: string; max?: string }) {
  const early = !!value && !!min && value < min;
  const late = !!value && !!max && value > max;
  if (!early && !late) return null;
  const today = localDate().slice(0, value.length);
  const text = early ? 'التاريخ ده بدري عن المسموح' : max === today ? 'التاريخ ده لسه ماجاش' : 'التاريخ ده بعد المسموح';
  return (
    <>
      <small className="error">{text}</small>
      {/* Stops the form from being sent, like a date field with min and max does. */}
      <input className="blocks-form" tabIndex={-1} aria-hidden data-message={text} required value="" onChange={() => {}} />
    </>
  );
}

export function DateInput({ value, onChange, required, min, max }: Props) {
  const [[y, m, d], set] = useParts(
    value,
    (v) => (v ? v.split('-') : ['', '', '']),
    // 31 of a shorter month becomes its last day.
    ([y, m, d]) => `${y}-${m}-${two(Math.min(Number(d), new Date(Number(y), Number(m), 0).getDate()))}`,
    onChange,
  );
  const last = m ? new Date(Number(y) || 2024, Number(m), 0).getDate() : 31;
  const days = range(1, last).map((n): [string, string] => [two(n), ar(n)]);
  return (
    <span className="date-input" role="group">
      <Part label="يوم" value={d} options={days} required={required} onChange={(v) => set(2, v)} />
      <Part label="شهر" value={m} options={months} required={required} onChange={(v) => set(1, v)} />
      <Part label="سنة" value={y} options={years(value, min, max)} required={required} onChange={(v) => set(0, v)} />
      <OutOfRange value={value} min={min} max={max} />
    </span>
  );
}

export function MonthInput({ value, onChange, required, min, max }: Props) {
  const [[y, m], set] = useParts(value, (v) => (v ? v.split('-') : ['', '']), ([y, m]) => `${y}-${m}`, onChange);
  return (
    <span className="date-input" role="group">
      <Part label="شهر" value={m} options={months} required={required} onChange={(v) => set(1, v)} />
      <Part label="سنة" value={y} options={years(value, min, max)} required={required} onChange={(v) => set(0, v)} />
      <OutOfRange value={value} min={min} max={max} />
    </span>
  );
}

export function TimeInput({ value, onChange, required }: Props) {
  const [[h, min, half], set] = useParts(
    value,
    (v) => {
      if (!v) return ['', '', ''];
      const [hour, minute] = v.split(':');
      return [String(Number(hour) % 12 || 12), minute, Number(hour) < 12 ? 'am' : 'pm'];
    },
    ([h, min, half]) => `${two((Number(h) % 12) + (half === 'pm' ? 12 : 0))}:${min}`,
    onChange,
  );
  const minutes = [...new Set([...range(0, 11).map((n) => two(n * 5)), ...(min ? [min] : [])])].sort();
  return (
    <span className="date-input" role="group">
      <Part label="ساعة" value={h} options={range(1, 12).map((n) => [String(n), ar(n)])} required={required} onChange={(v) => set(0, v)} />
      <Part label="دقيقة" value={min} options={minutes.map((n) => [n, Number(n) < 10 ? `٠${ar(Number(n))}` : ar(Number(n))])} required={required} onChange={(v) => set(1, v)} />
      <Part label="صباحًا أو مساءً" value={half} options={[['am', 'صباحًا'], ['pm', 'مساءً']]} required={required} onChange={(v) => set(2, v)} />
    </span>
  );
}
