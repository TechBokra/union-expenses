import { Link } from 'react-router-dom';
import { centre, type District } from '../services/city';
import { useCity } from '../services/siteContent';

const BELT = ['133,168 156,151 252,277 252,340 231,340 226,286', '231,345 249,345 249,786 231,786'];
const GOLF = '308,788 378,757 394,758 394,828 288,812 279,794';
const GATES: [number, number, number][] = [
  [1, 403, 843],
  [2, 216, 591],
  [3, 216, 342],
  [4, 116, 66],
  [5, 374, 66],
];
export const districtUrl = (d: District) => `/search?district=${d.n}`;

/** Our own sketch of the neighborhoods: each one opens its buildings. `flat` is a plain picture, for use inside a link. */
export function CityMap({ selected, flat }: { selected?: number; flat?: boolean }) {
  const { districts } = useCity();
  return (
    <svg className="city-map" viewBox="100 22 356 852" role={flat ? undefined : 'group'} aria-hidden={flat} aria-label="خريطة تقريبية لأحياء هليوبوليس الجديدة">
      <path className="road" d="M104 50 H452 M112 50 L128 130 L228 280 V790 M374 50 V118 M452 120 V835 M228 790 L452 836" />
      <path className="road main" d="M104 50 H452 M170 806 L452 862" />
      {BELT.map((s) => (
        <polygon key={s} className="green" points={s} />
      ))}
      <polygon className="green" points={GOLF} />
      <text className="place" x="346" y="794">جولف</text>
      <text className="place" x="278" y="36">طريق الإسماعيلية</text>
      <text className="place" x="262" y="846">طريق السويس</text>
      {districts.map((d) => {
        if (!d.shape) return null;
        const [x, y] = centre(d.shape);
        const body = (
          <>
            <title>{d.name}</title>
            <polygon className={`district ${d.housing ?? 'unknown'} ${selected === d.n ? 'on' : ''}`} points={d.shape} />
            <text className="num" x={x} y={y}>{d.n}</text>
          </>
        );
        if (flat) return <g key={d.n}>{body}</g>;
        return (
          <Link key={d.n} to={districtUrl(d)} aria-label={d.name} aria-current={selected === d.n || undefined}>
            {body}
          </Link>
        );
      })}
      {GATES.map(([n, x, y]) => (
        <g key={n} className="gate">
          <title>{`مدخل ${n}`}</title>
          <circle cx={x} cy={y} r="9" />
          <text x={x} y={y}>{n}</text>
        </g>
      ))}
    </svg>
  );
}
