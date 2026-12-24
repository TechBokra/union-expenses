import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { num } from '../lib/dates';

const STEP = 60;

/** Draws a long list a part at a time, so a building with years of records opens quickly. Printing draws all of it. */
export function useSomeRows<T>(rows: T[]): { shown: T[]; more: React.ReactNode } {
  const [count, setCount] = useState(STEP);
  const [printing, setPrinting] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const left = rows.length - count;
  useEffect(() => {
    const all = () => flushSync(() => setPrinting(true));
    const some = () => setPrinting(false);
    window.addEventListener('beforeprint', all);
    window.addEventListener('afterprint', some);
    return () => {
      window.removeEventListener('beforeprint', all);
      window.removeEventListener('afterprint', some);
    };
  }, []);
  useEffect(() => {
    if (left <= 0 || !end.current) return;
    const seen = new IntersectionObserver(([e]) => e.isIntersecting && setCount((c) => c + STEP), { rootMargin: '600px' });
    seen.observe(end.current);
    return () => seen.disconnect();
  }, [left]);
  return {
    shown: printing ? rows : rows.slice(0, count),
    more: left > 0 && !printing && (
      <div ref={end} className="actions no-print" style={{ justifyContent: 'center', margin: '0.75rem 0' }}>
        <button type="button" onClick={() => setCount((c) => c + STEP)}>
          اعرض كمان (باقي {num(left)})
        </button>
      </div>
    ),
  };
}
