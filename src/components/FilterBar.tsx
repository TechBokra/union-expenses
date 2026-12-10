import { useCategories } from '../hooks';
import { useFilters } from '../store/filters';
import type { TxStatus, TxType } from '../types';

export function FilterBar({ showType = true }: { showType?: boolean }) {
  const { filters: f, set, clear } = useFilters();
  const { list } = useCategories();
  return (
    <div className="filters no-print">
      <input placeholder="بحث في الوصف أو رقم الشقة" value={f.q ?? ''} onChange={(e) => set({ q: e.target.value })} />
      <select value={f.categoryId ?? ''} onChange={(e) => set({ categoryId: e.target.value || undefined })}>
        <option value="">كل الفئات</option>
        {list.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <select value={f.status ?? ''} onChange={(e) => set({ status: (e.target.value || undefined) as TxStatus })}>
        <option value="">كل الحالات</option>
        <option value="Paid">مدفوع</option>
        <option value="Unpaid">غير مدفوع</option>
      </select>
      {showType && (
        <select value={f.type ?? ''} onChange={(e) => set({ type: (e.target.value || undefined) as TxType })}>
          <option value="">مصروفات وإيرادات</option>
          <option value="expense">مصروفات فقط</option>
          <option value="income">إيرادات فقط</option>
        </select>
      )}
      <label>
        من
        <input type="date" value={f.from ?? ''} onChange={(e) => set({ from: e.target.value || undefined })} />
      </label>
      <label>
        إلى
        <input type="date" value={f.to ?? ''} onChange={(e) => set({ to: e.target.value || undefined })} />
      </label>
      <button className="link" onClick={clear}>
        مسح التصفية
      </button>
    </div>
  );
}
