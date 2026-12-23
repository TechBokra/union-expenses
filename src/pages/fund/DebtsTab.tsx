import { useState } from 'react';
import { fmtDay, num } from '../../lib/dates';
import { itemInfo, itemOf } from '../../services/expenseItems';
import { money } from '../../services/export';
import { supplierDebts } from '../../services/fund';
import { round2 } from '../../services/reports';
import type { BuildingOpsData } from '../../services/unionOps';
import { useIsAdmin } from '../../store/session';
import type { Transaction } from '../../types';
import { PayBillSheet } from './sheets';

/** What the union owes: every recorded expense that is not paid yet, by supplier. */
export function DebtsTab({ rows, ops, balance }: { rows: Transaction[]; ops: BuildingOpsData; balance: number }) {
  const isAdmin = useIsAdmin();
  const [paying, setPaying] = useState<Transaction | null>(null);
  const debts = supplierDebts(rows, ops.txMeta);
  const total = round2(debts.reduce((s, d) => s + d.total, 0));

  if (!debts.length) {
    return (
      <div className="empty-state">
        <p>مفيش فواتير مستنية الدفع.</p>
      </div>
    );
  }
  return (
    <>
      <div className="fund-total">
        <span>علينا فواتير لسه ما اتدفعتش</span>
        <strong className="big-money">{money(total)}</strong>
        <small>
          {balance >= total ? `الرصيد يغطيها، ويفضل بعدها ${money(round2(balance - total))}` : `الرصيد ${money(balance)}، يعني ناقص ${money(round2(total - balance))}`}
        </small>
      </div>
      {debts.map((d) => (
        <div key={d.supplier}>
          <div className="section-head">
            <h3>{d.supplier || 'من غير اسم مورد'}</h3>
            <span className="num">
              {money(d.total)}
              {d.bills.length > 1 && ` · ${num(d.bills.length)} فواتير`}
            </span>
          </div>
          <ul className="rows">
            {d.bills.map((t) => (
              <li key={t.id}>
                <div>
                  <strong>{t.description}</strong>
                  <small>
                    {fmtDay(t.date)} · {itemInfo(itemOf(t, ops.txMeta[t.id])).label}
                  </small>
                </div>
                <div className="end">
                  <strong className="num">{money(t.amount)}</strong>
                  {isAdmin && (
                    <button type="button" className="quick-pay-btn" onClick={() => setPaying(t)}>
                      دفع
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {paying && <PayBillSheet bill={paying} onClose={() => setPaying(null)} />}
    </>
  );
}
