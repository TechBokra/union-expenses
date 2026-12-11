import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FilterBar } from '../components/FilterBar';
import { MonthlyChart } from '../components/MonthlyChart';
import { ReceiptModal } from '../components/ReceiptModal';
import { ShareLinks } from '../components/ShareLinks';
import { SummaryCards } from '../components/SummaryCards';
import { TxTable } from '../components/TxTable';
import { UnitStatementModal } from '../components/UnitStatementModal';
import { api } from '../data';
import { useBuilding, useCategories, useTransactions, useUnits } from '../hooks';
import {
  buildWhatsAppReminderUrl,
  computeUnitArrears,
  getBillingStartMonth,
  getUnitPhones,
  unitPublicUrl,
  type UnitArrearsRow,
} from '../services/arrears';
import { exportAuditLogCsv, exportCsv, exportPdf, money } from '../services/export';
import { elementToPdf } from '../services/pdf';
import { byMonthAndCategory, summarize, summarizeAnnual, summarizeByFund, summarizeByVault } from '../services/reports';
import { useBuildingOps } from '../services/unionOps';
import { useFilters } from '../store/filters';
import { useIsAdmin, useSession } from '../store/session';
import { UNIT_OCCUPANCY_LABEL, UNIT_TYPE_LABEL, VAULT_LABEL, type Transaction } from '../types';

type ReportTab = 'general' | 'annual' | 'debts' | 'vaults' | 'audit';

export function Reports() {
  const building = useBuilding();
  const isAdmin = useIsAdmin();
  const buildingId = useSession((s) => s.buildingId);
  const filters = useFilters((s) => s.filters);
  const { list, name } = useCategories();
  const rows = useTransactions(filters);
  const allRows = useTransactions();
  const units = useUnits();
  const ops = useBuildingOps(buildingId);

  const [tab, setTab] = useState<ReportTab>('general');
  const [year, setYear] = useState(new Date().getFullYear().toString());
  const [auditQuery, setAuditQuery] = useState('');
  const [statementRow, setStatementRow] = useState<UnitArrearsRow | null>(null);
  const [receiptTx, setReceiptTx] = useState<Transaction | null>(null);

  const months = byMonthAndCategory(rows);
  const s = summarize(rows, ops.financeConfig.residencyOpeningBalance + ops.financeConfig.buildingOpeningBalance);
  const funds = summarizeByFund(rows, list, ops.financeConfig);
  const vaults = summarizeByVault(allRows, ops.txMeta, ops.financeConfig);
  const annual = summarizeAnnual(allRows, list, year);

  const targetMonth = new Date().toISOString().slice(0, 7);
  const arrears = computeUnitArrears({
    units,
    transactions: allRows,
    categories: list,
    specialAssessments: ops.specialAssessments,
    targetMonth,
    startMonth: getBillingStartMonth(buildingId),
  });
  const phones = getUnitPhones(buildingId);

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
    `الرصيد الإجمالي (شاملاً الافتتاحي): ${money(s.balance)}`,
    `• رصيد صندوق الإقامة (الشاغلين): ${money(funds.residency.balance)}`,
    `• رصيد صندوق العمارة (الملاك): ${money(funds.building.balance)}`,
    `إجمالي المديونيات المتأخرة: ${money(arrears.totalCumulativeArrears)}`,
    `التفاصيل: ${location.origin}/reports`,
  ].join('\n');
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(whatsappText)}`;

  const filteredLogs = ops.auditLogs.filter((l) => {
    const q = auditQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      l.action.toLowerCase().includes(q) ||
      l.target.toLowerCase().includes(q) ||
      l.actorName.toLowerCase().includes(q) ||
      l.details.toLowerCase().includes(q)
    );
  });

  const years = Array.from(
    new Set([new Date().getFullYear().toString(), ...allRows.map((r) => r.date.slice(0, 4))]),
  ).sort((a, b) => b.localeCompare(a));

  return (
    <section className="report">
      <header className="page-head">
        <div>
          <h1>التقارير والمراجعة المالية</h1>
          <p className="page-head-sub">تقارير شاملة: عام، سنوي وختامي، مديونيات مجمّعة، خزائن الأموال، وسجل الأحداث</p>
        </div>
        <div className="actions no-print">
          <button className="primary" onClick={() => pdf(false)} disabled={busy}>
            {busy ? 'جارٍ التجهيز...' : 'تنزيل PDF'}
          </button>
          <button onClick={() => exportCsv(rows, name, 'تقرير-المصروفات.csv', buildingId)} disabled={!rows.length}>
            تصدير CSV
          </button>
          <a className="wa-btn" href={whatsappUrl} target="_blank" rel="noreferrer">
            مشاركة على واتساب
          </a>
          {'share' in navigator && (
            <button onClick={() => pdf(true)} disabled={busy}>
              مشاركة PDF
            </button>
          )}
          <button onClick={exportPdf}>طباعة</button>
        </div>
      </header>
      {errMsg && <p className="error">{errMsg}</p>}

      <div className="tabs no-print" style={{ marginBottom: '1.1rem', flexWrap: 'wrap' }} role="tablist">
        <button type="button" className={tab === 'general' ? 'active' : ''} onClick={() => setTab('general')}>
          التقرير المالي العام
        </button>
        <button type="button" className={tab === 'annual' ? 'active' : ''} onClick={() => setTab('annual')}>
          التقرير السنوي والختامي
        </button>
        <button type="button" className={tab === 'debts' ? 'active' : ''} onClick={() => setTab('debts')}>
          تقرير المديونيات ({arrears.delinquentUnitsCount})
        </button>
        <button type="button" className={tab === 'vaults' ? 'active' : ''} onClick={() => setTab('vaults')}>
          الخزائن وأوعية المال
        </button>
        <button type="button" className={tab === 'audit' ? 'active' : ''} onClick={() => setTab('audit')}>
          سجل الأحداث ({ops.auditLogs.length})
        </button>
      </div>

      {tab === 'general' && (
        <>
          <FilterBar />
          {isAdmin && api.mode === 'supabase' && <ShareLinks />}
        </>
      )}

      <div ref={reportRef} className="report-body">
        <div className="print-only">
          <h2>تقرير {building?.name}</h2>
          <p>
            الفترة: {period} · تاريخ الإصدار: {new Date().toLocaleDateString('ar-EG')}
          </p>
        </div>

        {tab === 'general' && (
          <>
            <SummaryCards s={s} />

            <h3>توازن الصندوقين المستقلين (شاملاً الأرصدة الافتتاحية)</h3>
            <div className="two-col even">
              <div className="panel">
                <h4>صندوق الإقامة والتشغيل اليومي (الشاغلين)</h4>
                <p className="num">
                  افتتاحي: {money(funds.residency.opening)} · الإيرادات: {money(funds.residency.income)} · المصروفات:{' '}
                  {money(funds.residency.expense)} · الرصيد:{' '}
                  <strong className={funds.residency.balance < 0 ? 'bad-text' : 'ok'}>
                    {money(funds.residency.balance)}
                  </strong>
                </p>
              </div>
              <div className="panel">
                <h4>صندوق العمارة والأصول (الملاك)</h4>
                <p className="num">
                  افتتاحي: {money(funds.building.opening)} · الإيرادات: {money(funds.building.income)} · المصروفات:{' '}
                  {money(funds.building.expense)} · الرصيد:{' '}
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
                      <th className="num">الصافي</th>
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
          </>
        )}

        {tab === 'annual' && (
          <>
            <div className="section-head" style={{ marginTop: 0 }}>
              <h3 style={{ margin: 0 }}>التقرير السنوي والحساب الختامي لعام {year}</h3>
              <Link className="button no-print" to={`/general-assembly?year=${year}`}>
                تقرير الجمعية العمومية
              </Link>
              <label className="no-print" style={{ flexDirection: 'row', alignItems: 'center', width: 'auto' }}>
                السنة
                <select value={year} onChange={(e) => setYear(e.target.value)} style={{ width: 'auto' }}>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="cards" style={{ marginBottom: '1.25rem' }}>
              <div className="card">
                <span>إجمالي إيرادات {year}</span>
                <strong className="num">{money(annual.totals.totalIncome)}</strong>
                <small className="num">
                  إقامة {money(annual.totals.residencyIncome)} · ملاك {money(annual.totals.buildingIncome)}
                </small>
              </div>
              <div className="card">
                <span>إجمالي مصروفات {year}</span>
                <strong className="num">{money(annual.totals.totalExpense)}</strong>
                <small className="num">
                  إقامة {money(annual.totals.residencyExpense)} · ملاك {money(annual.totals.buildingExpense)}
                </small>
              </div>
              <div className={`card ${annual.totals.net >= 0 ? 'good' : 'bad'}`}>
                <span>صافي فائض / عجز العام</span>
                <strong className="num">{money(annual.totals.net)}</strong>
                <small>العمليات المسددة خلال {year}</small>
              </div>
              <div className="card">
                <span>الرصيد الختامي التراكمي</span>
                <strong className="num">{money(funds.residency.balance + funds.building.balance)}</strong>
                <small>شاملاً الأرصدة الافتتاحية</small>
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>الشهر</th>
                    <th className="num">إيراد الإقامة</th>
                    <th className="num">مصروف الإقامة</th>
                    <th className="num">إيراد الملاك</th>
                    <th className="num">مصروف الملاك</th>
                    <th className="num">إجمالي الوارد</th>
                    <th className="num">إجمالي المنصرف</th>
                    <th className="num">صافي الشهر</th>
                  </tr>
                </thead>
                <tbody>
                  {annual.months.map((m) => (
                    <tr key={m.month}>
                      <td className="num">{m.month}</td>
                      <td className="num">{money(m.residencyIncome)}</td>
                      <td className="num">{money(m.residencyExpense)}</td>
                      <td className="num">{money(m.buildingIncome)}</td>
                      <td className="num">{money(m.buildingExpense)}</td>
                      <td className="num">{money(m.totalIncome)}</td>
                      <td className="num">{money(m.totalExpense)}</td>
                      <td className={`num ${m.net < 0 ? 'bad-text' : 'ok'}`}>{money(m.net)}</td>
                    </tr>
                  ))}
                  <tr style={{ background: 'var(--surface-subtle)', fontWeight: 700 }}>
                    <td>الإجمالي السنوي</td>
                    <td className="num">{money(annual.totals.residencyIncome)}</td>
                    <td className="num">{money(annual.totals.residencyExpense)}</td>
                    <td className="num">{money(annual.totals.buildingIncome)}</td>
                    <td className="num">{money(annual.totals.buildingExpense)}</td>
                    <td className="num">{money(annual.totals.totalIncome)}</td>
                    <td className="num">{money(annual.totals.totalExpense)}</td>
                    <td className="num">{money(annual.totals.net)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'debts' && (
          <>
            <div className="section-head" style={{ marginTop: 0 }}>
              <h3 style={{ margin: 0 }}>
                تقرير المديونيات المجمّع للوحدات (من {arrears.startMonth} إلى {targetMonth})
              </h3>
            </div>
            <SummaryCards
              itemsOverride={[
                { label: 'إجمالي متأخرات الإقامة', value: money(arrears.totalResidencyArrears), tone: arrears.totalResidencyArrears > 0 ? 'bad' : 'good' },
                { label: 'إجمالي متأخرات الملاك', value: money(arrears.totalOwnerArrears), tone: arrears.totalOwnerArrears > 0 ? 'warn' : 'good' },
                { label: 'الإجمالي العام للمديونيات', value: money(arrears.totalCumulativeArrears), tone: arrears.totalCumulativeArrears > 0 ? 'bad' : 'good' },
                { label: 'وحدات عليها متأخرات', value: `${arrears.delinquentUnitsCount} / ${units.length}` },
              ]}
            />
            <div className="table-wrap" style={{ marginTop: '1rem' }}>
              <table>
                <thead>
                  <tr>
                    <th>الوحدة</th>
                    <th>التصنيف والإشغال</th>
                    <th className="num">افتتاحي سابق</th>
                    <th className="num">متأخر الإقامة</th>
                    <th className="num">متأخر الملاك</th>
                    <th className="num">الإجمالي المستحق</th>
                    <th className="no-print">كشف وتذكير</th>
                  </tr>
                </thead>
                <tbody>
                  {arrears.rows.map((r) => {
                    const openingSum = r.residencyOpeningArrears + r.ownerOpeningArrears;
                    const payLink = building ? unitPublicUrl(building.id, r.unitNumber, r.accessCode) : '';
                    const waUrl = buildWhatsAppReminderUrl({
                      buildingName: building?.name ?? 'العمارة',
                      unitNumber: r.unitNumber,
                      month: targetMonth,
                      monthlyFee: r.monthlyFee,
                      ownerFee: r.ownerFee,
                      paidThisMonth: r.paidThisMonth,
                      residencyArrears: r.residencyArrears,
                      ownerArrears: r.ownerArrears,
                      cumulativeArrears: r.cumulativeArrears,
                      overdueMonths: r.overdueMonths,
                      phone: phones[r.unitNumber] || r.tenantPhone || r.ownerPhone,
                      paymentLink: payLink,
                    });
                    return (
                      <tr key={r.unitNumber}>
                        <td className="num">وحدة {r.unitNumber}</td>
                        <td className="small muted">
                          {UNIT_TYPE_LABEL[r.unitType]} · {UNIT_OCCUPANCY_LABEL[r.occupancy]}
                        </td>
                        <td className="num">{openingSum ? money(openingSum) : '—'}</td>
                        <td className={`num ${r.residencyArrears > 0 ? 'bad-text' : 'muted'}`}>{money(r.residencyArrears)}</td>
                        <td className={`num ${r.ownerArrears > 0 ? 'warn-text' : 'muted'}`}>{money(r.ownerArrears)}</td>
                        <td className={`num ${r.cumulativeArrears > 0 ? 'bad-text' : 'ok'}`}>{money(r.cumulativeArrears)}</td>
                        <td className="no-print">
                          <div className="actions">
                            <button type="button" className="quick-pay-btn" onClick={() => setStatementRow(r)}>
                              كشف حساب
                            </button>
                            {r.cumulativeArrears > 0 && (
                              <a className="wa-btn" href={waUrl} target="_blank" rel="noreferrer">
                                واتساب
                              </a>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'vaults' && (
          <>
            <h3 style={{ marginTop: 0 }}>توزيع السيولة الفعلية وأوعية حفظ الأموال</h3>
            <div className="cards" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
              {vaults.map((v) => (
                <div key={v.vault} className={`card ${v.balance < 0 ? 'bad' : 'good'}`}>
                  <span>{VAULT_LABEL[v.vault]}</span>
                  <strong className="num">{money(v.balance)}</strong>
                  <small className="num">
                    افتتاحي: {money(v.opening)} · وارد: {money(v.inflow)} · منصرف: {money(v.outflow)}
                  </small>
                </div>
              ))}
            </div>
            <div className="panel inline" style={{ marginTop: '1rem' }}>
              <p className="num" style={{ margin: 0 }}>
                إجمالي السيولة المجمّعة بكل الأوعية:{' '}
                <strong>{money(vaults.reduce((acc, v) => acc + v.balance, 0))}</strong>
              </p>
              <p className="small muted">
                يمكن تعديل الأرصدة الافتتاحية لكل وعاء وربط قنوات إنستاباي والمحفظة من صفحة «العمارة والشقق».
              </p>
            </div>
          </>
        )}

        {tab === 'audit' && (
          <>
            <div className="section-head no-print" style={{ marginTop: 0 }}>
              <h3 style={{ margin: 0 }}>سجل الأحداث والمراجعة (غير قابل للتعديل)</h3>
              <div className="actions">
                <input
                  style={{ maxWidth: 260 }}
                  placeholder="بحث في السجل أو المنفّذ..."
                  value={auditQuery}
                  onChange={(e) => setAuditQuery(e.target.value)}
                />
                <button type="button" onClick={() => exportAuditLogCsv(filteredLogs)} disabled={!filteredLogs.length}>
                  تصدير السجل CSV
                </button>
              </div>
            </div>
            {filteredLogs.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>التاريخ والوقت</th>
                      <th>المنفّذ</th>
                      <th>الحدث</th>
                      <th>الهدف</th>
                      <th>التفاصيل</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLogs.map((l) => (
                      <tr key={l.id}>
                        <td className="num small">{new Date(l.createdAt).toLocaleString('ar-EG')}</td>
                        <td>
                          {l.actorName} <span className="muted small">({l.actorRole})</span>
                        </td>
                        <td>
                          <strong>{l.action}</strong>
                        </td>
                        <td>{l.target}</td>
                        <td className="small muted">{l.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state">
                <p>لا توجد أحداث مسجّلة مطابقة للبحث.</p>
              </div>
            )}
          </>
        )}

        <p className="print-only muted small">صادر من أداة مصروفات اتحاد الشاغلين · TechBokra</p>
      </div>

      {statementRow && (
        <UnitStatementModal
          row={statementRow}
          building={building}
          transactions={allRows}
          categories={list}
          txMeta={ops.txMeta}
          specialAssessments={ops.specialAssessments}
          startMonth={arrears.startMonth}
          targetMonth={targetMonth}
          monthsCount={arrears.monthsCount}
          onOpenReceipt={(tx) => setReceiptTx(tx)}
          onClose={() => setStatementRow(null)}
        />
      )}

      {receiptTx && (
        <ReceiptModal
          tx={receiptTx}
          meta={ops.txMeta[receiptTx.id]}
          building={building}
          categoryName={name(receiptTx.categoryId)}
          unitAccessCode={units.find((u) => u.unitNumber === receiptTx.unitNumber)?.accessCode}
          onClose={() => setReceiptTx(null)}
        />
      )}
    </section>
  );
}
