import type { Summary } from '../services/reports';
import { money } from '../services/export';

export function SummaryCards({ s }: { s: Summary }) {
  const items = [
    { label: 'الإيرادات', value: s.income },
    { label: 'المصروفات', value: s.expense },
    { label: 'الرصيد', value: s.balance, tone: s.balance < 0 ? 'bad' : 'good' },
    { label: 'مصروفات غير مدفوعة', value: s.unpaid, tone: s.unpaid > 0 ? 'warn' : undefined },
  ];
  return (
    <div className="cards">
      {items.map((i) => (
        <div key={i.label} className={`card ${i.tone ?? ''}`}>
          <span>{i.label}</span>
          <strong>{money(i.value)}</strong>
        </div>
      ))}
    </div>
  );
}
