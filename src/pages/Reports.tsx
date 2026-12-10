import { useRef, useState } from 'react';
import { FilterBar } from '../components/FilterBar';
import { MonthlyChart } from '../components/MonthlyChart';
import { ShareLinks } from '../components/ShareLinks';
import { SummaryCards } from '../components/SummaryCards';
import { TxTable } from '../components/TxTable';
import { api } from '../data';
import { useBuilding, useCategories, useTransactions } from '../hooks';
import { exportCsv, exportPdf, money } from '../services/export';
import { elementToPdf } from '../services/pdf';
import { byMonthAndCategory, summarize, summarizeByFund } from '../services/reports';
import { useFilters } from '../store/filters';
import { useIsAdmin } from '../store/session';

export function Reports() {
  const building = useBuilding();
  const isAdmin = useIsAdmin();
  const filters = useFilters((s) => s.filters);
  const { list, name } = useCategories();
  const rows = useTransactions(filters);
  const months = byMonthAndCategory(rows);
  const s = summarize(rows);
  const funds = summarizeByFund(rows, list);
  const period = `${filters.from ?? 'البداية'} إلى ${filters.to ?? 'اليوم'}`;
  const reportRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const fileName = `تقرير-${building?.name ?? 'المبنى'}-${new Date().toISOString().slice(0, 10)}.pdf`;
  const chartData = months.map(([month, cats]) => ({
    month,
    income: [...cats.values()].reduce((a, v) => a + v.income, 0),
    expense: [...cats.values()].reduce((a, v) => a + v.expense, 0),
  }));

  async function pdf(share: boolean) {
    if (!reportRef.current) return;
    setBusy(true);
    setErrMsg('');
    try {
      await elementToPdf(reportRef.current, fileName, share);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setErrMsg('تعذّر إنشاء الملف: ' + (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const whatsappText = [
    `تقرير مصروفات ${building?.name ?? ''}`,
    `الفترة: ${period}`,
    `الإيرادات: ${money(s.income)}`,
    `المصروفات: ${money(s.expense)}`,
    `الرصيد الإجمالي: ${money(s.balance)}`,
    `• رصيد صندوق الإقامة (الشاغلين): ${money(funds.residency.balance)}`,
    `• رصيد صندوق العمارة (الملاك): ${money(funds.building.balance)}`,
    `مصروفات غير مدفوعة: ${money(s.unpaid)}`,
    `التفاصيل: ${location.origin}/reports`,
  ].join('\n');
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(whatsappText)}`;

  return (
    <section className="report">
      <header className="page-head">
        <div>
          <h1>التقارير</h1>
          <p className="page-head-sub">الفترة: {period}</p>
        </div>
        <div className="actions no-print">
          <button className="primary" onClick={() => pdf(false)} disabled={!rows.length || busy}>
            {busy ? 'جارٍ التجهيز...' : 'تنزيل PDF'}
          </button>
          <button onClick={() => exportCsv(rows, name)} disabled={!rows.length}>
            تصدير CSV
          </button>
          {rows.length > 0 && (
            <a className="wa-btn" href={whatsappUrl} target="_blank" rel="noreferrer">
              مشاركة على واتساب
            </a>
          )}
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
      {errMsg && <p className="error">{errMsg}</p>}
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

        <h3>توازن الصندوقين المستقلين</h3>
        <div className="two-col even">
          <div className="panel">
            <h4>صندوق الإقامة والتشغيل اليومي (الشاغلين)</h4>
            <p className="num">
              الإيرادات: {money(funds.residency.income)} · المصروفات: {money(funds.residency.expense)} · الرصيد:{' '}
              <strong className={funds.residency.balance < 0 ? 'bad-text' : 'ok'}>
                {money(funds.residency.balance)}
              </strong>
            </p>
          </div>
          <div className="panel">
            <h4>صندوق العمارة والأصول (الملاك)</h4>
            <p className="num">
              الإيرادات: {money(funds.building.income)} · المصروفات: {money(funds.building.expense)} · الرصيد:{' '}
              <strong className={funds.building.balance < 0 ? 'bad-text' : 'ok'}>
                {money(funds.building.balance)}
              </strong>
            </p>
          </div>
        </div>

        <h3>الإيرادات والمصروفات حسب الشهر</h3>
        {chartData.length ? (
          <MonthlyChart data={chartData} />
        ) : (
          <div className="empty-state">
            <p>لا توجد بيانات لعرض الرسم البياني في هذه الفترة.</p>
          </div>
        )}

        <h3>الإجماليات حسب الشهر والفئة</h3>
        {months.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الشهر</th>
                  {list.map((c) => (
                    <th key={c.id} className="num">
                      {c.name} (مصروفات)
                    </th>
                  ))}
                  <th className="num">إجمالي المصروفات</th>
                  <th className="num">إجمالي الإيرادات</th>
                  <th className="num">الرصيد</th>
                </tr>
              </thead>
              <tbody>
                {chartData.map(({ month, income, expense }, i) => (
                  <tr key={month}>
                    <td className="num">{month}</td>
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
          </div>
        )}

        <h3>تفاصيل المعاملات ({rows.length})</h3>
        <TxTable rows={rows} />
        <p className="print-only muted small">صادر من أداة مصروفات اتحاد الشاغلين · TechBokra</p>
      </div>
    </section>
  );
}
