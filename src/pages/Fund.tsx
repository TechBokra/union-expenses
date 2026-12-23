import { Navigate, useSearchParams } from 'react-router-dom';
import { useCategories, useTransactions, useUnits } from '../hooks';
import { num } from '../lib/dates';
import { useToday } from '../lib/today';
import { getBillingStartMonth } from '../services/arrears';
import { fundPosition, pendingRecurring, supplierDebts } from '../services/fund';
import { useBuildingOps } from '../services/unionOps';
import { useCanInspectAll, useSession } from '../store/session';
import { BudgetTab } from './fund/BudgetTab';
import { DebtsTab } from './fund/DebtsTab';
import { Overview } from './fund/Overview';
import { RecurringTab } from './fund/RecurringTab';

/** The union's money: what there is, the yearly plan, what repeats and what is owed. Residents see the first two. */
export function Fund() {
  const { buildingId, role } = useSession();
  const canInspect = useCanInspectAll();
  const [params, setParams] = useSearchParams();
  const rows = useTransactions();
  const ops = useBuildingOps(buildingId);
  const units = useUnits();
  const { list: categories } = useCategories();
  const { month } = useToday();
  if (role === 'Contractor') return <Navigate to="/" replace />;

  const position = fundPosition(rows, ops.txMeta, ops.financeConfig, ops.vaultTransfers);
  const waiting = canInspect ? pendingRecurring(ops.recurringExpenses, ops.txMeta, month).length : 0;
  const bills = canInspect ? supplierDebts(rows, ops.txMeta).reduce((n, d) => n + d.bills.length, 0) : 0;
  const tabs: { key: string; label: string; count?: number }[] = [
    { key: 'fund', label: 'الرصيد' },
    { key: 'budget', label: 'الميزانية' },
    ...(canInspect
      ? [
          { key: 'recurring', label: 'الثابتة', count: waiting },
          { key: 'debts', label: 'علينا', count: bills },
        ]
      : []),
  ];
  const tab = tabs.find((t) => t.key === params.get('t'))?.key ?? 'fund';

  return (
    <section className="fund-page">
      <header className="page-head">
        <div>
          <h1>صندوق الاتحاد</h1>
        </div>
      </header>
      <div className="tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'active' : ''} onClick={() => setParams(t.key === 'fund' ? {} : { t: t.key }, { replace: true })}>
            {t.label}
            {!!t.count && ` (${num(t.count)})`}
          </button>
        ))}
      </div>
      {tab === 'fund' && <Overview buildingId={buildingId} rows={rows} ops={ops} categories={categories} position={position} />}
      {tab === 'budget' && <BudgetTab buildingId={buildingId} rows={rows} ops={ops} units={units} billingStart={getBillingStartMonth(buildingId)} />}
      {tab === 'recurring' && <RecurringTab buildingId={buildingId} ops={ops} />}
      {tab === 'debts' && <DebtsTab rows={rows} ops={ops} balance={position.total} />}
    </section>
  );
}
