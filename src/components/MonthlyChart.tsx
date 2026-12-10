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
    padTop = 16,
    padBottom = 36,
    padSide = 56;
  const max = Math.max(1, ...data.flatMap((d) => [d.income, d.expense]));
  const step = (W - padSide - 16) / data.length;
  const bw = Math.min(28, step / 3);
  const y = (v: number) => padTop + (H - padTop - padBottom) * (1 - v / max);
  // months ordered oldest → newest from right to left, matching Arabic reading direction
  const x = (i: number) => W - padSide - step * (i + 0.5);
  const ticks = [0, 0.5, 1].map((t) => t * max);
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="الإيرادات والمصروفات حسب الشهر">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={16} x2={W - padSide + 8} y1={y(t)} y2={y(t)} stroke="#e2e5eb" />
            <text x={W - padSide + 12} y={y(t) + 4} fontSize="11" fill="#6b7385">
              {Math.round(t).toLocaleString('ar-EG')}
            </text>
          </g>
        ))}
        {data.map((d, i) => (
          <g key={d.month}>
            <rect x={x(i) + 2} y={y(d.income)} width={bw} height={H - padBottom - y(d.income)} rx="3" fill="#1f6feb">
              <title>{`إيرادات ${d.month}: ${money(d.income)}`}</title>
            </rect>
            <rect x={x(i) - bw - 2} y={y(d.expense)} width={bw} height={H - padBottom - y(d.expense)} rx="3" fill="#e8833a">
              <title>{`مصروفات ${d.month}: ${money(d.expense)}`}</title>
            </rect>
            <text x={x(i)} y={H - padBottom + 18} fontSize="12" textAnchor="middle" fill="#1d2433">
              {d.month}
            </text>
          </g>
        ))}
      </svg>
      <figcaption>
        <span className="key income" /> الإيرادات <span className="key expense" /> المصروفات
      </figcaption>
    </figure>
  );
}
