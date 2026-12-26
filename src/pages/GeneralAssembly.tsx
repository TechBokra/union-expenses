import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { decisionText } from '../components/DecisionField';
import { useBuilding, useCategories, useTransactions, useUnits } from '../hooks';
import { computeUnitArrears, getBillingStartMonth } from '../services/arrears';
import { money } from '../services/export';
import { elementToPdf } from '../services/pdf';
import { suggestBudget } from '../services/budget';
import { ALL_ITEMS } from '../services/expenseItems';
import { fundPosition, spendingByItem } from '../services/fund';
import { round2, summarize, summarizeAnnual, summarizePeriod, type Summary } from '../services/reports';
import { useBuildingOps } from '../services/unionOps';
import { CHOICES, share, useVotes } from '../services/votes';
import { useSession } from '../store/session';
import { BOARD_TITLE_LABEL, VAULT_LABEL } from '../types';
import { useToday } from '../lib/today';
import { errorText } from '../lib/errors';

/**
 * Annual general assembly report: everything the owners need to approve the year's accounts,
 * on one printable page (financial position, monthly ledger, biggest spending, arrears,
 * maintenance, decisions and votes, the board, a proposed budget and signature lines).
 */
export function GeneralAssembly() {
  const building = useBuilding();
  const buildingId = useSession((s) => s.buildingId);
  const { list: categories, name: categoryName } = useCategories();
  const all = useTransactions();
  const units = useUnits();
  const ops = useBuildingOps(buildingId);
  const [params, setParams] = useSearchParams();
  const today = useToday();
  const thisYear = today.year;
  const year = /^\d{4}$/.test(params.get('year') ?? '') ? params.get('year')! : thisYear;
  const reportRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const years = Array.from(new Set([thisYear, ...all.map((t) => t.date.slice(0, 4))])).sort((a, b) => b.localeCompare(a));
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  const inYear = all.filter((t) => t.date >= start && t.date <= end);

  // The opening balance of the year is the starting balance plus everything paid before it.
  const period = summarizePeriod(all, categories, ops.financeConfig, start, end);
  const fundRow = (label: string, f: Summary) => ({ label, opening: f.opening, income: f.income, expense: f.expense, closing: f.balance });
  const funds = [fundRow('صندوق الإقامة (الشاغلين)', period.residency), fundRow('صندوق العمارة (الملاك)', period.building)];
  const total = funds.reduce(
    (a, f) => ({ opening: a.opening + f.opening, income: a.income + f.income, expense: a.expense + f.expense, closing: a.closing + f.closing }),
    { opening: 0, income: 0, expense: 0, closing: 0 },
  );
  const unpaidBills = summarize(inYear).unpaid;
  const annual = summarizeAnnual(inYear, categories, year);

  const expenses = inYear.filter((t) => t.type === 'expense' && t.status === 'Paid');
  const byCategory = categories
    .map((c) => ({ name: c.name, amount: expenses.filter((t) => t.categoryId === c.id).reduce((s, t) => s + t.amount, 0) }))
    .filter((c) => c.amount > 0);
  const biggest = [...expenses].sort((a, b) => b.amount - a.amount).slice(0, 10);

  // Arrears at the end of the year (or today, for the current year).
  const targetMonth = year === thisYear ? today.month : `${year}-12`;
  const arrears = computeUnitArrears({
    units,
    transactions: all.filter((t) => t.date <= end),
    categories,
    specialAssessments: ops.specialAssessments.filter((a) => a.date <= end),
    feeHistory: ops.feeHistory,
    targetMonth,
    startMonth: getBillingStartMonth(buildingId),
  });
  const late = arrears.rows.filter((r) => r.cumulativeArrears > 0).sort((a, b) => b.cumulativeArrears - a.cumulativeArrears);

  const tickets = ops.maintenanceTickets.filter((t) => t.createdAt.slice(0, 4) === year);
  const resolved = tickets.filter((t) => t.status === 'resolved');
  const ticketTxIds = new Set(tickets.map((t) => t.expenseTxId).filter(Boolean));
  const maintenanceCost = all.filter((t) => ticketTxIds.has(t.id)).reduce((s, t) => s + t.amount, 0);

  const decisions = ops.meetingDecisions
    .filter((d) => d.meetingDate.slice(0, 4) === year)
    .sort((a, b) => a.meetingDate.localeCompare(b.meetingDate));

  const votes = useVotes(buildingId);
  const resolutions = (votes?.votes ?? []).filter((v) => v.kind === 'decision' && v.status === 'closed' && v.closedAt?.slice(0, 4) === year).reverse();

  // Next year's budget: the one the board prepared, or a draft worked out from this year.
  const nextYear = String(Number(year) + 1);
  const prepared = ops.budgets.find((b) => b.year === Number(nextYear));
  const proposed = prepared?.lines ?? suggestBudget(Number(nextYear), all, ops.txMeta, ops.recurringExpenses);
  const spent = Object.fromEntries(spendingByItem(inYear, ops.txMeta).map((i) => [i.item, i.amount]));
  const planned = ops.budgets.find((b) => b.year === Number(year));
  const budget = ALL_ITEMS.map((i) => ({ key: i.key, name: i.label, plan: planned?.lines[i.key] ?? 0, amount: spent[i.key] ?? 0, proposed: proposed[i.key] ?? 0 })).filter(
    (l) => l.plan > 0 || l.amount > 0 || l.proposed > 0,
  );
  const planTotal = round2(budget.reduce((s, c) => s + c.plan, 0));
  const budgetTotal = round2(budget.reduce((s, c) => s + c.proposed, 0));
  const account = ops.finalAccounts.find((a) => a.year === Number(year));
  const position = fundPosition(all, ops.txMeta, ops.financeConfig, ops.vaultTransfers);
  const unitCount = building?.unitCount || units.length || 0;

  async function pdf(share: boolean) {
    if (!reportRef.current) return;
    setBusy(true);
    setErr('');
    try {
      await elementToPdf(reportRef.current, `الجمعية-العمومية-${building?.name ?? 'العمارة'}-${year}.pdf`, share);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setErr('تعذّر إنشاء الملف: ' + errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="report">
      <header className="page-head no-print">
        <div>
          <h1>تقرير الجمعية العمومية السنوي</h1>
          <p className="page-head-sub">
            جاهز للطباعة أو الإرسال للملاك قبل الاجتماع · <Link to="/law?t=assembly">شروط الاجتماع في القانون</Link> · <Link to="/reports">رجوع للتقارير</Link>
          </p>
        </div>
        <div className="actions">
          <label style={{ flexDirection: 'row', alignItems: 'center', width: 'auto' }}>
            السنة
            <select value={year} onChange={(e) => setParams({ year: e.target.value })} style={{ width: 'auto' }}>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={() => window.print()}>
            طباعة
          </button>
          <button type="button" disabled={busy} onClick={() => pdf(false)}>
            {busy ? 'جارٍ التجهيز...' : 'تنزيل كملف'}
          </button>
          <button type="button" disabled={busy} onClick={() => pdf(true)}>
            مشاركة
          </button>
        </div>
      </header>
      {err && <p className="error">{err}</p>}

      <div ref={reportRef} className="ga-report">
        <div style={{ textAlign: 'center', marginBottom: '1rem' }}>
          <h2 style={{ margin: 0 }}>تقرير مجلس إدارة اتحاد الشاغلين</h2>
          <p style={{ margin: '0.25rem 0' }}>
            <strong>{building?.name ?? 'العمارة'}</strong>
            {building?.address ? ` · ${building.address}` : ''}
            {ops.registry.regNumber && ` · رقم القيد ${ops.registry.regNumber}`}
          </p>
          <p className="muted small num" style={{ margin: 0 }}>
            عن السنة المالية {year} ({start} إلى {end}) · تاريخ الإصدار {today.day}
          </p>
          {account && <p className="small" style={{ margin: 0 }}>{decisionText(account.decidedOn, account.decisionNote)} على الحساب الختامي.</p>}
        </div>

        <h3>جدول الأعمال المقترح</h3>
        <ol className="small">
          <li>عرض تقرير مجلس الإدارة عن عام {year}.</li>
          <li>عرض الحساب الختامي والتصديق عليه.</li>
          <li>مناقشة المتأخرات وطرق تحصيلها.</li>
          <li>اعتماد الموازنة التقديرية لعام {nextYear}.</li>
          <li>ما يستجد من أعمال.</li>
        </ol>

        <h3>1. المركز المالي</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الصندوق</th>
                <th>رصيد أول المدة</th>
                <th>الإيرادات</th>
                <th>المصروفات</th>
                <th>رصيد آخر المدة</th>
              </tr>
            </thead>
            <tbody>
              {funds.map((f) => (
                <tr key={f.label}>
                  <td>{f.label}</td>
                  <td className="num">{money(f.opening)}</td>
                  <td className="num">{money(f.income)}</td>
                  <td className="num">{money(f.expense)}</td>
                  <td className="num">{money(f.closing)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>الإجمالي</td>
                <td className="num">{money(total.opening)}</td>
                <td className="num">{money(total.income)}</td>
                <td className="num">{money(total.expense)}</td>
                <td className="num">{money(total.closing)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="small">
          {total.income - total.expense >= 0 ? 'فائض' : 'عجز'} العام: <strong className="num">{money(Math.abs(total.income - total.expense))}</strong>
          {unpaidBills > 0 && (
            <>
              {' '}
              · فواتير مسجلة ولم تُسدد بعد: <strong className="num">{money(unpaidBills)}</strong>
            </>
          )}
        </p>

        {year === thisYear && (
          <p className="small">
            الموجود دلوقتي: {position.places.map((p) => `${VAULT_LABEL[p.vault]} ${money(p.balance)}`).join(' · ')}
            {position.unplaced !== 0 && ` · غير محدد المكان ${money(position.unplaced)}`}.
          </p>
        )}

        <h3>2. الإيرادات والمصروفات شهرياً</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الشهر</th>
                <th>الإيرادات</th>
                <th>المصروفات</th>
                <th>الصافي</th>
              </tr>
            </thead>
            <tbody>
              {annual.months.map((m) => (
                <tr key={m.month}>
                  <td className="num">{m.month}</td>
                  <td className="num">{money(m.totalIncome)}</td>
                  <td className="num">{money(m.totalExpense)}</td>
                  <td className="num">{money(m.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h3>3. أين صُرفت الأموال</h3>
        {expenses.length === 0 ? (
          <p className="muted small">لا توجد مصروفات مسددة في هذا العام.</p>
        ) : (
          <>
            <ul className="small">
              {byCategory.map((c) => (
                <li key={c.name}>
                  {c.name}: <strong className="num">{money(c.amount)}</strong> ({Math.round((c.amount / total.expense) * 100)}%)
                </li>
              ))}
            </ul>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>التاريخ</th>
                    <th>أكبر المصروفات</th>
                    <th>الصندوق</th>
                    <th>المبلغ</th>
                  </tr>
                </thead>
                <tbody>
                  {biggest.map((t) => (
                    <tr key={t.id}>
                      <td className="num">{t.date}</td>
                      <td>{t.description}</td>
                      <td>{categoryName(t.categoryId)}</td>
                      <td className="num">{money(t.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <h3>4. المتأخرات حتى {targetMonth}</h3>
        <p className="small">
          إجمالي المتأخرات: <strong className="num">{money(arrears.totalCumulativeArrears)}</strong> على{' '}
          <strong className="num">{late.length}</strong> وحدة من <span className="num">{arrears.rows.length}</span>.
        </p>
        {late.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الوحدة</th>
                  <th>المتأخر</th>
                </tr>
              </thead>
              <tbody>
                {late.map((r) => (
                  <tr key={r.unitNumber}>
                    <td>{r.unitNumber}</td>
                    <td className="num">{money(r.cumulativeArrears)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <h3>5. الصيانة</h3>
        <p className="small">
          <span className="num">{tickets.length}</span> بلاغ خلال العام، تم حل <span className="num">{resolved.length}</span> منها
          {maintenanceCost > 0 && (
            <>
              ، بتكلفة مسجلة <strong className="num">{money(maintenanceCost)}</strong>
            </>
          )}
          .
        </p>
        {resolved.length > 0 && (
          <ul className="small">
            {resolved.slice(0, 15).map((t) => (
              <li key={t.id}>
                {t.title}
                {t.unitNumber ? ` (وحدة ${t.unitNumber})` : ''}
              </li>
            ))}
          </ul>
        )}

        <h3>6. القرارات والتصويت</h3>
        {resolutions.map((v) => (
          <div key={v.id} className="small" style={{ marginBottom: '0.6rem' }}>
            <strong>{v.title}</strong> <span className="muted">(جمعية عمومية: {votes?.assemblies.find((a) => a.id === v.assemblyId)?.title})</span>
            <div>
              {CHOICES.map(([c, label]) => `${label} ${share(v.result?.choices[c]?.w ?? 0, v.result?.entitledWeight ?? 0)}%`).join(' · ')} ·{' '}
              <strong>{v.result?.passed ? 'تمت الموافقة' : 'لم تتم الموافقة'}</strong>
            </div>
          </div>
        ))}
        {decisions.length === 0 ? (
          resolutions.length > 0 ? null : (
          <p className="muted small">لا توجد قرارات مسجلة في هذا العام.</p>
          )
        ) : (
          decisions.map((d) => {
            const v = Object.values(d.votes);
            const yes = v.filter((x) => x === 'yes').length;
            const no = v.filter((x) => x === 'no').length;
            const abstain = v.filter((x) => x === 'abstain').length;
            return (
              <div key={d.id} className="small" style={{ marginBottom: '0.6rem' }}>
                <strong>{d.title}</strong> <span className="muted num">({d.meetingDate})</span>
                {d.decisionsText && <div style={{ whiteSpace: 'pre-wrap' }}>{d.decisionsText}</div>}
                {d.pollQuestion && (
                  <div className="num">
                    التصويت على «{d.pollQuestion}»: موافق {yes} · غير موافق {no} · ممتنع {abstain}
                    {unitCount ? ` · شارك ${v.length} من ${unitCount} وحدة` : ''} ·{' '}
                    <strong>{v.length === 0 ? 'لم يُصوَّت' : yes > no ? 'تمت الموافقة' : no > yes ? 'مرفوض' : 'تعادل'}</strong>
                  </div>
                )}
              </div>
            );
          })
        )}

        <h3>7. الموازنة التقديرية المقترحة لعام {nextYear}</h3>
        {budget.length === 0 ? (
          <p className="muted small">لا توجد بيانات كافية لاقتراح موازنة.</p>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>البند</th>
                    {planned && <th>ميزانية {year}</th>}
                    <th>فعلي {year}</th>
                    <th>مقترح {nextYear}</th>
                  </tr>
                </thead>
                <tbody>
                  {budget.map((c) => (
                    <tr key={c.key}>
                      <td>{c.name}</td>
                      {planned && <td className="num">{money(c.plan)}</td>}
                      <td className="num">{money(c.amount)}</td>
                      <td className="num">{money(c.proposed)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>الإجمالي</td>
                    {planned && <td className="num">{money(planTotal)}</td>}
                    <td className="num">{money(total.expense)}</td>
                    <td className="num">{money(budgetTotal)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="small muted">
              {prepared ? `المقترح هو الميزانية اللي جهزها المجلس لسنة ${nextYear}.` : `المقترح = المصروفات الثابتة المعروفة، وباقي البنود بمصروف ${year} + 10% احتياطي.`} متوسط شهري{' '}
              <span className="num">{money(Math.round(budgetTotal / 12))}</span>
              {unitCount ? (
                <>
                  {' '}
                  (حوالي <span className="num">{money(Math.round(budgetTotal / 12 / unitCount))}</span> للوحدة شهرياً)
                </>
              ) : null}
              .
            </p>
          </>
        )}

        <h3>8. مجلس الإدارة والتوقيعات</h3>
        {ops.boardMembers.length === 0 ? (
          <p className="muted small">لم يُسجَّل أعضاء المجلس بعد (من صفحة المجلس والإعدادات).</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الاسم</th>
                  <th>الصفة</th>
                  <th>الوحدة</th>
                  <th>التوقيع</th>
                </tr>
              </thead>
              <tbody>
                {ops.boardMembers.map((m) => (
                  <tr key={m.id}>
                    <td>{m.name}</td>
                    <td>{BOARD_TITLE_LABEL[m.title]}</td>
                    <td>{m.unitNumber ?? ''}</td>
                    <td style={{ minWidth: '8rem' }}></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="small muted" style={{ marginTop: '1rem' }}>
          أُعد هذا التقرير تلقائياً من سجلات التطبيق. الأرقام تشمل العمليات المسددة فقط.
        </p>
      </div>
    </section>
  );
}
