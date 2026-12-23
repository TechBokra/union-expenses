import { useCategories } from '../hooks';
import { num } from '../lib/dates';
import { useFilters } from '../store/filters';
import type { TxStatus, TxType } from '../types';

export function FilterBar({ showType = true }: { showType?: boolean }) {
  const { filters: f, set, clear } = useFilters();
  const { list } = useCategories();
  const extra = [f.categoryId, f.status, f.from, f.to].filter(Boolean).length;
  return (
    <div className="filters no-print">
      <input
        type="search"
        aria-label="بحث"
        placeholder="ابحث بالوصف أو رقم الوحدة"
        value={f.q ?? ''}
        onChange={(e) => set({ q: e.target.value })}
      />
      {showType && (
        <div className="tabs" role="group" aria-label="نوع المعاملة">
          {(
            [
              ['', 'الكل'],
              ['expense', 'مصروفات'],
              ['income', 'إيرادات'],
            ] as const
          ).map(([v, l]) => (
            <button
              key={v}
              type="button"
              aria-pressed={(f.type ?? '') === v}
              className={(f.type ?? '') === v ? 'active' : ''}
              onClick={() => set({ type: (v || undefined) as TxType })}
            >
              {l}
            </button>
          ))}
        </div>
      )}
      <details className="more" open={extra > 0 || undefined}>
        <summary>تصفية أكتر{extra > 0 && ` (${num(extra)})`}</summary>
        <div className="grid4">
          <label>
            الفئة
            <select value={f.categoryId ?? ''} onChange={(e) => set({ categoryId: e.target.value || undefined })}>
              <option value="">كل الفئات</option>
              {list.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            الحالة
            <select value={f.status ?? ''} onChange={(e) => set({ status: (e.target.value || undefined) as TxStatus })}>
              <option value="">كل الحالات</option>
              <option value="Paid">مدفوع</option>
              <option value="Unpaid">غير مدفوع</option>
            </select>
          </label>
          <label>
            من يوم
            <input type="date" value={f.from ?? ''} onChange={(e) => set({ from: e.target.value || undefined })} />
          </label>
          <label>
            إلى يوم
            <input type="date" value={f.to ?? ''} onChange={(e) => set({ to: e.target.value || undefined })} />
          </label>
        </div>
      </details>
      {(extra > 0 || f.q || f.type) && (
        <button type="button" className="link" onClick={clear}>
          مسح التصفية
        </button>
      )}
    </div>
  );
}
