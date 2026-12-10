import type { Summary } from '../services/reports';
import { money } from '../services/export';

export interface ExtraCard {
  label: string;
  value: string;
  hint?: string;
  tone?: 'good' | 'bad' | 'warn';
}

export function SummaryCards({ s, itemsOverride }: { s?: Summary; itemsOverride?: ExtraCard[] }) {
  const items: ExtraCard[] = itemsOverride ?? [
    { label: 'الإيرادات', value: money(s?.income ?? 0) },
    { label: 'المصروفات', value: money(s?.expense ?? 0) },
    { label: 'الرصيد الصافي', value: money(s?.balance ?? 0), tone: (s?.balance ?? 0) < 0 ? 'bad' : 'good' },
    { label: 'مصروفات غير مدفوعة', value: money(s?.unpaid ?? 0), tone: (s?.unpaid ?? 0) > 0 ? 'warn' : undefined },
  ];
  return (
    <div className="cards">
      {items.map((i) => (
        <div key={i.label} className={`card ${i.tone ?? ''}`}>
          <span>{i.label}</span>
          <strong>{i.value}</strong>
          {i.hint && <small>{i.hint}</small>}
        </div>
      ))}
    </div>
  );
}
