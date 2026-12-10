import { useLiveQuery } from 'dexie-react-hooks';
import { FilterBar } from '../components/FilterBar';
import { SummaryCards } from '../components/SummaryCards';
import { TxTable } from '../components/TxTable';
import { useBuilding, useCategories } from '../hooks';
import { exportCsv, exportPdf, money } from '../services/export';
import { byMonthAndCategory, filterTransactions, summarize } from '../services/reports';
import { useFilters } from '../store/filters';
import { useSession } from '../store/session';

export function Reports() {
  const buildingId = useSession((s) => s.buildingId);
  const building = useBuilding();
  const filters = useFilters((s) => s.filters);
  const { list, name } = useCategories();
  const rows = useLiveQuery(() => filterTransactions(buildingId, filters), [buildingId, filters]) ?? [];
  const months = byMonthAndCategory(rows);
  const period = `${filters.from ?? 'البداية'} إلى ${filters.to ?? 'اليوم'}`;

  return (
    <section className="report">
      <header className="page-head">
        <h1>التقارير</h1>
        <div className="actions no-print">
          <button onClick={() => exportCsv(rows, name)} disabled={!rows.length}>
            تصدير CSV
          </button>
          <button onClick={exportPdf} disabled={!rows.length}>
            تصدير PDF (طباعة)
          </button>
        </div>
      </header>
      <FilterBar />
      <div className="print-only">
        <h2>تقرير مصروفات {building?.name}</h2>
        <p>
          الفترة: {period} · تاريخ الإصدار: {new Date().toLocaleDateString('ar-EG')}
        </p>
      </div>

      <SummaryCards s={summarize(rows)} />

      <h3>الإجماليات حسب الشهر والفئة</h3>
      {months.length ? (
        <table>
          <thead>
            <tr>
              <th>الشهر</th>
              {list.map((c) => (
                <th key={c.id}>{c.name} (مصروفات)</th>
              ))}
              <th>إجمالي المصروفات</th>
              <th>إجمالي الإيرادات</th>
              <th>الرصيد</th>
            </tr>
          </thead>
          <tbody>
            {months.map(([m, cats]) => {
              const exp = [...cats.values()].reduce((s, v) => s + v.expense, 0);
              const inc = [...cats.values()].reduce((s, v) => s + v.income, 0);
              return (
                <tr key={m}>
                  <td>{m}</td>
                  {list.map((c) => (
                    <td key={c.id} className="num">
                      {money(cats.get(c.id)?.expense ?? 0)}
                    </td>
                  ))}
                  <td className="num">{money(exp)}</td>
                  <td className="num">{money(inc)}</td>
                  <td className={`num ${inc - exp < 0 ? 'warn-text' : ''}`}>{money(inc - exp)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="muted">لا توجد بيانات في هذه الفترة.</p>
      )}

      <h3>تفاصيل المعاملات ({rows.length})</h3>
      <TxTable rows={rows} />
    </section>
  );
}
