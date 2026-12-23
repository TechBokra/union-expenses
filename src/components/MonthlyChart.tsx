import { fmtMonth } from '../lib/dates';
import { money } from '../services/export';

interface Point {
  month: string;
  income: number;
  expense: number;
}

/** Grouped bars per month: income vs expense. Pure SVG, RTL-friendly (newest month on the left). */
export function MonthlyChart({ data }: { data: Point[] }) {
  if (!data.length) return null;
  const W = 720,
    H = 240,
    padTop = 18,
    padBottom = 38,
    padSide = 64;
  const max = Math.max(1, ...data.flatMap((d) => [d.income, d.expense]));
  const step = (W - padSide - 16) / data.length;
  const bw = Math.min(26, step / 3);
  const y = (v: number) => padTop + (H - padTop - padBottom) * (1 - v / max);
  // months ordered oldest → newest from right to left, matching Arabic reading direction
  const x = (i: number) => W - padSide - step * (i + 0.5);
  const ticks = [0, 0.5, 1].map((t) => t * max);
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="الإيرادات والمصروفات حسب الشهر">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={16} x2={W - padSide + 8} y1={y(t)} y2={y(t)} stroke="#dbe5e2" strokeDasharray={t === 0 ? undefined : '3 3'} />
            <text x={W - padSide + 14} y={y(t) + 4} fontSize="11" fill="#4b6164" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {Math.round(t).toLocaleString('ar-EG')}
            </text>
          </g>
        ))}
        {data.map((d, i) => (
          <g key={d.month}>
            <rect x={x(i) + 2} y={y(d.income)} width={bw} height={Math.max(2, H - padBottom - y(d.income))} rx="3" fill="#0b6b69">
              <title>{`إيرادات ${d.month}: ${money(d.income)}`}</title>
            </rect>
            <rect x={x(i) - bw - 2} y={y(d.expense)} width={bw} height={Math.max(2, H - padBottom - y(d.expense))} rx="3" fill="#e39a2d">
              <title>{`مصروفات ${d.month}: ${money(d.expense)}`}</title>
            </rect>
            <text x={x(i)} y={H - padBottom + 20} fontSize="12" textAnchor="middle" fill="#12292b" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {fmtMonth(d.month, data.length <= 6)}
            </text>
          </g>
        ))}
      </svg>
      <figcaption>
        <span className="chart-legend">
          <span className="key income" /> الإيرادات
        </span>
        <span className="chart-legend">
          <span className="key expense" /> المصروفات
        </span>
      </figcaption>
    </figure>
  );
}
