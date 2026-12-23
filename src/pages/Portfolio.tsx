import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { invalidate } from '../data';
import { supabase } from '../data/supabase';
import { useBuilding, useTransactions } from '../hooks';
import { money } from '../services/export';
import { summarize } from '../services/reports';
import { useBuildingOps } from '../services/unionOps';
import { useFilters } from '../store/filters';
import { useSession } from '../store/session';
import { ROLE_LABEL, type Role } from '../types';
import { fetchMyPlan, PLAN_LABEL, upgradeUrl, type Plan } from '../services/plans';
import { useToday } from '../lib/today';

interface Row {
  building_id: string;
  name: string;
  address: string;
  unit_count: number;
  role: Role;
  is_auditor: boolean;
  opening: number;
  income: number;
  expense: number;
  month_income: number;
  month_expense: number;
  unpaid: number;
  pending_requests: number;
  open_tickets: number;
  members: number;
  last_activity: string | null;
}

/** Local demo mode: one building, computed in the browser. */
function useLocalRows(enabled: boolean): Row[] {
  const building = useBuilding();
  const all = useTransactions();
  const buildingId = useSession((s) => s.buildingId);
  const ops = useBuildingOps(buildingId);
  const { month } = useToday();
  if (!enabled || !building) return [];
  const s = summarize(all);
  const m = summarize(all.filter((t) => t.date.startsWith(month)));
  return [
    {
      building_id: building.id,
      name: building.name,
      address: building.address,
      unit_count: building.unitCount,
      role: 'UnionAdmin',
      is_auditor: false,
      opening: ops.financeConfig.residencyOpeningBalance + ops.financeConfig.buildingOpeningBalance,
      income: s.income,
      expense: s.expense,
      month_income: m.income,
      month_expense: m.expense,
      unpaid: s.unpaid,
      pending_requests: ops.paymentRequests.filter((r) => r.status === 'pending').length,
      open_tickets: ops.maintenanceTickets.filter((t) => t.status !== 'resolved').length,
      members: 0,
      last_activity: all.map((t) => t.date).sort().pop() ?? null,
    },
  ];
}

/** One screen with every building the user manages or audits, for companies and multi-building managers. */
export function Portfolio() {
  const remote = !!supabase;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [err, setErr] = useState('');
  const [compoundOf, setCompoundOf] = useState<Record<string, string>>({});
  const localRows = useLocalRows(!remote);
  const switchBuilding = useSession((s) => s.switchBuilding);
  const clear = useFilters((s) => s.clear);
  const navigate = useNavigate();

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    Promise.all([supabase.rpc('portfolio_summary'), fetchMyPlan(), supabase.from('buildings').select('id, compounds(name)').not('compound_id', 'is', null)]).then(([{ data, error }, p, c]) => {
      if (!alive) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      setCompoundOf(Object.fromEntries((c.data ?? []).map((b: any) => [b.id, b.compounds?.name ?? ''])));
      if (error) setErr(error.message);
      setRows(((data as Row[]) ?? []).map((r) => ({ ...r, opening: +r.opening, income: +r.income, expense: +r.expense, month_income: +r.month_income, month_expense: +r.month_expense, unpaid: +r.unpaid })));
      setPlan(p);
    });
    return () => {
      alive = false;
    };
  }, []);

  const list = remote ? rows : localRows;
  if (!list) return <p className="center">جارٍ التحميل...</p>;

  const totals = list.reduce(
    (a, r) => ({
      balance: a.balance + r.opening + r.income - r.expense,
      monthIncome: a.monthIncome + r.month_income,
      monthExpense: a.monthExpense + r.month_expense,
      unpaid: a.unpaid + r.unpaid,
      pending: a.pending + r.pending_requests,
      tickets: a.tickets + r.open_tickets,
      units: a.units + r.unit_count,
    }),
    { balance: 0, monthIncome: 0, monthExpense: 0, unpaid: 0, pending: 0, tickets: 0, units: 0 },
  );

  function open(id: string, to = '/') {
    switchBuilding(id);
    clear();
    invalidate();
    navigate(to);
  }

  const atLimit = plan && plan.buildings_used >= plan.max_buildings;

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>كل العمارات</h1>
          <p className="page-head-sub">
            <span className="num">{list.length}</span> عمارة · <span className="num">{totals.units}</span> وحدة
            {plan && (
              <>
                {' '}
                · الباقة {PLAN_LABEL[plan.plan]} (<span className="num">{plan.buildings_used}</span> من{' '}
                <span className="num">{plan.max_buildings}</span> عمارة
                {plan.active_until ? <> حتى <span className="num">{plan.active_until}</span></> : null})
              </>
            )}
          </p>
        </div>
        {atLimit && (
          <a className="button" href={upgradeUrl('باقة لعمارات أكتر')} target="_blank" rel="noreferrer">
            ترقية الباقة
          </a>
        )}
      </header>
      {err && <p className="error">{err}</p>}

      <div className="cards" style={{ marginBottom: '1.25rem' }}>
        <div className="card">
          <span>الرصيد في كل العمارات</span>
          <strong className="num">{money(totals.balance)}</strong>
        </div>
        <div className="card">
          <span>إيرادات الشهر</span>
          <strong className="num">{money(totals.monthIncome)}</strong>
        </div>
        <div className="card">
          <span>مصروفات الشهر</span>
          <strong className="num">{money(totals.monthExpense)}</strong>
        </div>
        <div className={`card ${totals.pending + totals.tickets > 0 ? 'bad' : ''}`}>
          <span>محتاج متابعة</span>
          <strong className="num">{totals.pending + totals.tickets}</strong>
          <small>
            {totals.pending} تحويل بانتظار الاعتماد · {totals.tickets} بلاغ صيانة
          </small>
        </div>
      </div>

      {list.length === 0 ? (
        <p className="muted">مفيش عمارات بتديرها أو تراجع حساباتها.</p>
      ) : (
        <div className="portfolio-grid">
          {list.map((r) => {
            const balance = r.opening + r.income - r.expense;
            return (
              <div key={r.building_id} className="portfolio-card">
                <h3>{r.name}</h3>
                <small className="muted">
                  {r.address || 'بدون عنوان'} · {r.is_auditor && r.role !== 'UnionAdmin' ? 'مراجع حسابات' : ROLE_LABEL[r.role]}
                </small>
                {compoundOf[r.building_id] && (
                  <div className="row">
                    <span>الكمبوند</span>
                    <Link to="/compound" onClick={() => switchBuilding(r.building_id)}>
                      {compoundOf[r.building_id]}
                    </Link>
                  </div>
                )}
                <div className="row">
                  <span>الرصيد</span>
                  <strong className={`num ${balance < 0 ? 'warn-text' : ''}`}>{money(balance)}</strong>
                </div>
                <div className="row">
                  <span>الشهر ده</span>
                  <span className="num">
                    +{money(r.month_income)} / −{money(r.month_expense)}
                  </span>
                </div>
                {r.unpaid > 0 && (
                  <div className="row">
                    <span>فواتير لم تُسدد</span>
                    <span className="num warn-text">{money(r.unpaid)}</span>
                  </div>
                )}
                <div className="row">
                  <span>الوحدات / الأعضاء</span>
                  <span className="num">
                    {r.unit_count}
                    {remote ? ` / ${r.members}` : ''}
                  </span>
                </div>
                <div className="row">
                  <span>آخر حركة</span>
                  <span className="num">{r.last_activity ?? '—'}</span>
                </div>
                {(r.pending_requests > 0 || r.open_tickets > 0) && (
                  <div className="row">
                    {r.pending_requests > 0 && (
                      <button type="button" className="link warn-text" onClick={() => open(r.building_id, '/payments')}>
                        {r.pending_requests} تحويل بانتظار الاعتماد
                      </button>
                    )}
                    {r.open_tickets > 0 && (
                      <button type="button" className="link" onClick={() => open(r.building_id, '/maintenance')}>
                        {r.open_tickets} بلاغ صيانة
                      </button>
                    )}
                  </div>
                )}
                <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.4rem', flexWrap: 'wrap' }}>
                  <button type="button" className="primary" onClick={() => open(r.building_id)}>
                    افتح العمارة
                  </button>
                  <button type="button" onClick={() => open(r.building_id, '/general-assembly')}>
                    تقرير الجمعية العمومية
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {!remote && (
        <p className="muted small" style={{ marginTop: '1rem' }}>
          في الوضع التجريبي بتظهر عمارة واحدة. بعد تسجيل الدخول بتظهر كل العمارات اللي بتديرها. <Link to="/pricing">الباقات</Link>
        </p>
      )}
    </section>
  );
}
