import { useRef, useState } from 'react';
import { FilterBar } from '../components/FilterBar';
import { ShareLinks } from '../components/ShareLinks';
import { api } from '../data';
import { useIsAdmin } from '../store/session';
import { MonthlyChart } from '../components/MonthlyChart';
import { SummaryCards } from '../components/SummaryCards';
import { TxTable } from '../components/TxTable';
import { useBuilding, useCategories, useTransactions } from '../hooks';
import { exportCsv, exportPdf, money } from '../services/export';
import { elementToPdf } from '../services/pdf';
import { byMonthAndCategory, summarize } from '../services/reports';
import { useFilters } from '../store/filters';

export function Reports() {
  const building = useBuilding();
  const isAdmin = useIsAdmin();
  const filters = useFilters((s) => s.filters);
  const { list, name } = useCategories();
  const rows = useTransactions(filters);
  const months = byMonthAndCategory(rows);
  const s = summarize(rows);
  const period = `${filters.from ?? 'البداية'} إلى ${filters.to ?? 'اليوم'}`;
  const reportRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const fileName = `تقرير-${building?.name ?? 'المبنى'}-${new Date().toISOString().slice(0, 10)}.pdf`;
  const chartData = months.map(([month, cats]) => ({
    month,
    income: [...cats.values()].reduce((a, v) => a + v.income, 0),
    expense: [...cats.values()].reduce((a, v) => a + v.expense, 0),
  }));

  async function pdf(share: boolean) {
    if (!reportRef.current) return;
    setBusy(true);
    try {
      await elementToPdf(reportRef.current, fileName, share);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') alert('تعذّر إنشاء الملف: ' + (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function whatsapp() {
    const text = [
      `تقرير مصروفات ${building?.name ?? ''}`,
      `الفترة: ${period}`,
      `الإيرادات: ${money(s.income)}`,
      `المصروفات: ${money(s.expense)}`,
      `الرصيد: ${money(s.balance)}`,
      `مصروفات غير مدفوعة: ${money(s.unpaid)}`,
      `التفاصيل: ${location.origin}/reports`,
    ].join('\n');
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  }

  return (
    <section className="report">
      <header className="page-head">
        <h1>التقارير</h1>
        <div className="actions no-print">
          <button className="primary" onClick={() => pdf(false)} disabled={!rows.length || busy}>
            {busy ? 'جارٍ التجهيز...' : 'تنزيل PDF'}
          </button>
          <button onClick={() => exportCsv(rows, name)} disabled={!rows.length}>
            تصدير CSV
          </button>
          <button onClick={whatsapp} disabled={!rows.length}>
            مشاركة على واتساب
          </button>
          {'share' in navigator && (
            <button onClick={() => pdf(true)} disabled={!rows.length || busy}>
              مشاركة PDF
            </button>
          )}
          <button onClick={exportPdf} disabled={!rows.length}>
            طباعة
          </button>
        </div>
      </header>
      <FilterBar />
      {isAdmin && api.mode === 'supabase' && <ShareLinks />}

      <div ref={reportRef} className="report-body">
        <div className="print-only">
          <h2>تقرير مصروفات {building?.name}</h2>
          <p>
            الفترة: {period} · تاريخ الإصدار: {new Date().toLocaleDateString('ar-EG')}
          </p>
        </div>

        <SummaryCards s={s} />

        <h3>الإيرادات والمصروفات حسب الشهر</h3>
        {chartData.length ? <MonthlyChart data={chartData} /> : <p className="muted">لا توجد بيانات في هذه الفترة.</p>}

        <h3>الإجماليات حسب الشهر والفئة</h3>
        {months.length > 0 && (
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
              {chartData.map(({ month, income, expense }, i) => (
                <tr key={month}>
                  <td>{month}</td>
                  {list.map((c) => (
                    <td key={c.id} className="num">
                      {money(months.at(i)?.[1].get(c.id)?.expense ?? 0)}
                    </td>
                  ))}
                  <td className="num">{money(expense)}</td>
                  <td className="num">{money(income)}</td>
                  <td className={`num ${income - expense < 0 ? 'warn-text' : ''}`}>{money(income - expense)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <h3>تفاصيل المعاملات ({rows.length})</h3>
        <TxTable rows={rows} />
        <p className="print-only muted">صادر من أداة مصروفات اتحاد الشاغلين · TechBokra</p>
      </div>
    </section>
  );
}
