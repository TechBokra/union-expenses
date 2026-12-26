import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AdminOnly } from '../components/Can';
import { CollectSheet } from '../components/CollectSheet';
import { OpenVotes } from '../components/OpenVotes';
import { SetupChecklist } from '../components/SetupChecklist';
import { Sheet } from '../components/Sheet';
import { SummaryCards } from '../components/SummaryCards';
import { TxForm } from '../components/TxForm';
import { TxTable } from '../components/TxTable';
import { UnitWindows } from '../components/UnitWindows';
import { api, mutate } from '../data';
import { appStorage } from '../demo/mode';
import { GroupTag, UnitTarget } from '../components/UnitTarget';
import { useAnnouncements, useBuilding, useCategories, useTransactions, useUnits } from '../hooks';
import { fmtDay, fmtMonth, num } from '../lib/dates';
import { useToday } from '../lib/today';
import { postAnnouncement } from '../services/announcements';
import { computeUnitArrears, getBillingStartMonth } from '../services/arrears';
import { money } from '../services/export';
import { budgetReport, sumFees } from '../services/budget';
import { itemInfo } from '../services/expenseItems';
import { fundPosition, pendingRecurring } from '../services/fund';
import { boardTerm, finalAccountDue, needsUnion, waitingFees } from '../services/legal';
import { summarize, summarizeByFund } from '../services/reports';
import { useBuildingOps } from '../services/unionOps';
import { useIsAdmin, useSession } from '../store/session';
import { VAULT_LABEL } from '../types';
import { errorText } from '../lib/errors';
import { ask } from '../services/ask';

/** Admin home: the daily jobs first, then what needs attention, then who paid, then the money. */
export function Dashboard() {
  const { buildingId } = useSession();
  const isAdmin = useIsAdmin();
  const building = useBuilding();
  const units = useUnits();
  const { list: categories } = useCategories();
  const all = useTransactions();
  const ops = useBuildingOps(buildingId);
  const announcements = useAnnouncements();
  const { day, month, year } = useToday();
  const thisMonth = summarize(all.filter((t) => t.date.startsWith(month)));
  const recent = [...all].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);

  const arrears = computeUnitArrears({
    units,
    transactions: all,
    categories,
    specialAssessments: ops.specialAssessments,
    feeHistory: ops.feeHistory,
    targetMonth: month,
    startMonth: getBillingStartMonth(buildingId),
  });
  const funds = summarizeByFund(all, categories, ops.financeConfig);
  const position = fundPosition(all, ops.txMeta, ops.financeConfig, ops.vaultTransfers);
  const [cash, bank, reserve] = position.places;
  const unpaid = summarize(all).unpaid;
  const budget = ops.budgets.find((b) => b.year === Number(year));
  const over = budget
    ? budgetReport({ year: budget.year, budget, transactions: all, meta: ops.txMeta, monthlyFees: sumFees(units), billingStart: getBillingStartMonth(buildingId) }).lines.filter((l) => l.state === 'over')
    : [];
  const dueNow = pendingRecurring(ops.recurringExpenses, ops.txMeta, month).length;

  const pendingReqs = ops.paymentRequests.filter((r) => r.status === 'pending').length;
  const openTickets = ops.maintenanceTickets.filter((t) => t.status !== 'resolved').length;
  const unpaidBills = all.filter((t) => t.type === 'expense' && t.status === 'Unpaid');
  // What the general assembly still has to decide on, and the board's dates.
  const waitingUnits = new Set(waitingFees(ops.feeDecisions).map((w) => w.unitNumber)).size;
  const waitingExemptions = ops.itemExemptions.filter((x) => x.inForce === false).length;
  const term = boardTerm(ops.registry, day);
  const account = finalAccountDue({ unitCount: building?.unitCount ?? 0, transactions: all, accounts: ops.finalAccounts, today: day });
  const assemblyTodo = [
    budget && !budget.approvedOn && { to: '/fund?t=budget', count: 1, text: 'ميزانية السنة مستنية موافقة الجمعية' },
    waitingUnits > 0 && { to: '/building?t=units', count: waitingUnits, text: 'وحدة اتغيّر اشتراكها من غير قرار جمعية متسجل' },
    waitingExemptions > 0 && { to: '/building?t=units', count: waitingExemptions, text: 'استثناء مستني قرار الجمعية' },
    term && term.state !== 'ok' && { to: '/settings', count: '!', text: term.state === 'over' ? 'مدة مجلس الإدارة خلصت' : `مدة مجلس الإدارة بتخلص يوم ${fmtDay(term.ends)}` },
    account && account.daysLeft >= -60 && { to: '/settings', count: '!', text: `الحساب الختامي ${account.daysLeft < 0 ? 'كان لازم يتعرض' : 'لازم يتعرض'} على الجمعية لحد ${fmtDay(account.deadline)}` },
  ];
  const todo = [
    pendingReqs > 0 && { to: '/payments', count: pendingReqs, text: 'تحويل من السكان مستني موافقتك' },
    openTickets > 0 && { to: '/maintenance', count: openTickets, text: 'شغل أو بلاغ مفتوح' },
    unpaidBills.length > 0 && {
      to: '/fund?t=debts',
      count: unpaidBills.length,
      text: `مصروف لسه ما اتدفعش (${money(unpaid)})`,
    },
    dueNow > 0 && { to: '/fund?t=recurring', count: dueNow, text: 'مصروف ثابت مستني التسجيل' },
    over.length > 0 && { to: '/fund?t=budget', count: over.length, text: `بند زاد عن الميزانية: ${over.map((l) => itemInfo(l.item).label).join('، ')}` },
    ...(isAdmin && needsUnion(building?.unitCount ?? 0) ? assemblyTodo : []),
  ].filter((x) => !!x);

  useEffect(() => {
    if (announcements.length) appStorage().setItem(`ann-seen-${buildingId}`, announcements[0].date);
  }, [announcements, buildingId]);
  const [adding, setAdding] = useState<null | 'expense' | 'income'>(null);
  const [collect, setCollect] = useState<null | { unit?: string }>(null);
  const [announcing, setAnnouncing] = useState(false);
  const [ann, setAnn] = useState({ title: '', body: '', groupId: '' });
  const [annErr, setAnnErr] = useState('');

  async function submitAnnouncement(e: FormEvent) {
    e.preventDefault();
    if (!ann.title.trim()) return;
    setAnnErr('');
    try {
      await postAnnouncement(buildingId, ann.title, ann.body, ann.groupId);
    } catch (x) {
      return setAnnErr(errorText(x, 'تعذّر النشر'));
    }
    setAnn({ title: '', body: '', groupId: '' });
    setAnnouncing(false);
  }

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>{building?.name ?? 'العمارة'}</h1>
          <p className="page-head-sub">{fmtMonth(month)}</p>
        </div>
      </header>

      <AdminOnly>
        <div className="quick">
          <button type="button" className="primary" onClick={() => setCollect({})}>
            <strong>تحصيل</strong>
            <span>وحدة دفعت اشتراكها</span>
          </button>
          <button type="button" onClick={() => setAdding('expense')}>
            <strong>مصروف</strong>
            <span>فاتورة أو أجر</span>
          </button>
          <button type="button" onClick={() => setAnnouncing(true)}>
            <strong>إعلان</strong>
            <span>رسالة لكل السكان</span>
          </button>
          <button type="button" onClick={() => setAdding('income')}>
            <strong>إيراد تاني</strong>
            <span>غير الاشتراكات</span>
          </button>
        </div>
        <SetupChecklist onAddIncome={() => setCollect({})} />
      </AdminOnly>

      <OpenVotes />
      {todo.length > 0 && (
        <ul className="todo">
          {todo.map((t) => (
            <li key={t.text}>
              <Link to={t.to}>
                <b>{typeof t.count === 'number' ? num(t.count) : t.count}</b>
                <span>{t.text}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <div className="facade">
        <div className="facade-info">
          <h2>تحصيل {fmtMonth(month, false)}</h2>
          <strong className="big-money">{money(arrears.collectedThisMonth)}</strong>
          <span>من {money(arrears.expectedThisMonth)}</span>
          <div
            className="bar"
            role="progressbar"
            aria-label="نسبة التحصيل"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={arrears.collectionRateThisMonth}
          >
            <i style={{ width: `${arrears.collectionRateThisMonth}%` }} />
          </div>
          {arrears.totalCumulativeArrears > 0 ? (
            <p>
              إجمالي المتأخر {money(arrears.totalCumulativeArrears)} على {num(arrears.delinquentUnitsCount)} وحدة.{' '}
              <Link to="/payments">افتح التحصيل</Link>
            </p>
          ) : (
            units.length > 0 && <p>مفيش متأخرات على أي وحدة.</p>
          )}
        </div>
        <div>
          <p className="facade-hint">
            الشباك المنوّر معناه إن الوحدة خالصة.{isAdmin && ' دوس على أي شباك عشان تحصّل منه.'}
          </p>
          <UnitWindows rows={arrears.rows} onPick={isAdmin ? (unit) => setCollect({ unit }) : undefined} />
        </div>
      </div>

      <div className="section-head">
        <h3>فلوس العمارة</h3>
        <Link to="/fund" className="small">
          الصندوق والميزانية
        </Link>
      </div>
      <SummaryCards
        itemsOverride={[
          {
            label: 'الرصيد الموجود',
            value: money(position.total),
            hint: `كاش ${money(cash.balance)} · بنك ${money(bank.balance)}`,
            tone: position.total < 0 ? 'bad' : 'good',
          },
          { label: `دخل في ${fmtMonth(month, false)}`, value: money(thisMonth.income) },
          { label: `اتصرف في ${fmtMonth(month, false)}`, value: money(thisMonth.expense) },
          { label: VAULT_LABEL.emergency_reserve, value: money(reserve.balance) },
        ]}
      />
      <details className="more panel">
        <summary>الرصيد مقسوم: السكان وأصحاب الشقق</summary>
        <div className="two-col even">
          {(
            [
              ['صندوق السكان', 'رواتب ونظافة وكهرباء السلم', funds.residency, arrears.totalResidencyArrears],
              ['صندوق أصحاب الشقق', 'المصعد والترميم وصيانة المبنى', funds.building, arrears.totalOwnerArrears],
            ] as const
          ).map(([title, hint, f, late]) => (
            <div key={title}>
              <h4>{title}</h4>
              <p className="muted small">{hint}</p>
              <dl className="figures">
                <div>
                  <dt>رصيد البداية</dt>
                  <dd>{money(f.opening)}</dd>
                </div>
                <div>
                  <dt>دخل</dt>
                  <dd>{money(f.income)}</dd>
                </div>
                <div>
                  <dt>اتصرف</dt>
                  <dd>{money(f.expense)}</dd>
                </div>
                <div>
                  <dt>الرصيد</dt>
                  <dd className={f.balance < 0 ? 'bad-text' : 'ok'}>{money(f.balance)}</dd>
                </div>
                <div>
                  <dt>متأخر لم يُحصّل</dt>
                  <dd>{money(late)}</dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
      </details>

      <div className="section-head">
        <h3>آخر المعاملات</h3>
        <Link to="/transactions" className="small">
          عرض الكل
        </Link>
      </div>
      <TxTable rows={recent} />

      <div className="section-head">
        <h3>الإعلانات</h3>
        <Link to="/notifications" className="small">
          المحاضر والتصويت
        </Link>
      </div>
      {announcements.map((a) => (
        <article key={a.id} className="announcement">
          <strong>{a.title}</strong>
          <span className="muted small"> · {fmtDay(a.date)}</span>
          <GroupTag groups={ops.unitGroups} id={a.groupId} />
          <p>{a.body}</p>
          <AdminOnly>
            <button
              className="link danger"
              onClick={() => ask(`حذف إعلان «${a.title}»؟`, () => mutate(() => api.deleteAnnouncement(a.id)))}
            >
              حذف
            </button>
          </AdminOnly>
        </article>
      ))}
      {!announcements.length && <p className="muted">مفيش إعلانات منشورة.</p>}

      {adding && <TxForm defaultType={adding} onClose={() => setAdding(null)} />}
      {collect && (
        <CollectSheet rows={arrears.rows} month={month} unit={collect.unit} onClose={() => setCollect(null)} />
      )}
      {announcing && (
        <Sheet title="إعلان للسكان" onClose={() => setAnnouncing(false)}>
          <form className="stack" onSubmit={submitAnnouncement}>
            <label>
              العنوان
              <input required autoFocus value={ann.title} onChange={(e) => setAnn({ ...ann, title: e.target.value })} />
            </label>
            <label>
              التفاصيل
              <textarea rows={4} value={ann.body} onChange={(e) => setAnn({ ...ann, body: e.target.value })} />
            </label>
            <UnitTarget units={units} groups={ops.unitGroups} value={ann.groupId} onChange={(groupId) => setAnn({ ...ann, groupId })} />
            {annErr && <p className="error" role="alert">{annErr}</p>}
            <button className="primary large">{ann.groupId ? 'نشر للمجموعة' : 'نشر لكل السكان'}</button>
          </form>
        </Sheet>
      )}
    </section>
  );
}
