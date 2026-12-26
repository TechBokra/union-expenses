import { useState } from 'react';
import { AdminOnly } from '../../components/Can';
import { fmtMonth } from '../../lib/dates';
import { useToday } from '../../lib/today';
import { itemInfo } from '../../services/expenseItems';
import { money } from '../../services/export';
import { pendingRecurring } from '../../services/fund';
import { deleteRecurring } from '../../services/fundActions';
import type { BuildingOpsData } from '../../services/unionOps';
import { useIsAdmin } from '../../store/session';
import type { RecurringExpense } from '../../types';
import { everyLabel, RecordRecurringSheet, RecurringSheet } from './sheets';
import { errorText } from '../../lib/errors';
import { ask } from '../../services/ask';

export function RecurringTab({ buildingId, ops }: { buildingId: string; ops: BuildingOpsData }) {
  const isAdmin = useIsAdmin();
  const { month } = useToday();
  const [editing, setEditing] = useState<RecurringExpense | 'new' | null>(null);
  const [recording, setRecording] = useState<{ recurring: RecurringExpense; month: string } | null>(null);
  const [err, setErr] = useState('');
  const pending = pendingRecurring(ops.recurringExpenses, ops.txMeta, month);

  async function remove(r: RecurringExpense) {
    if (!(await ask(`حذف «${r.name}» من المصروفات الثابتة؟ اللي اتسجل منه قبل كده هيفضل زي ما هو.`))) return;
    setErr('');
    try {
      await deleteRecurring(buildingId, r);
    } catch (e) {
      setErr(errorText(e));
    }
  }

  return (
    <>
      <p className="muted">زي أجر البواب والنظافة وعقد الأسانسير. اكتبها مرة واحدة، وكل ما ييجي ميعادها تسجلها بدوسة.</p>
      <AdminOnly>
        <button type="button" className="primary" onClick={() => setEditing('new')}>
          + مصروف ثابت
        </button>
      </AdminOnly>
      {err && <p className="error" role="alert">{err}</p>}

      {pending.length > 0 && (
        <>
          <h3>مستني التسجيل</h3>
          <ul className="rows">
            {pending.map((p) => (
              <li key={`${p.recurring.id}-${p.month}`}>
                <div>
                  <strong>{p.recurring.name}</strong>
                  <small>
                    {fmtMonth(p.month)} · {money(p.recurring.amount)}
                  </small>
                </div>
                {isAdmin && (
                  <button type="button" className="quick-pay-btn" onClick={() => setRecording(p)}>
                    تسجيل
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>كل المصروفات الثابتة</h3>
      {ops.recurringExpenses.length ? (
        <ul className="rows">
          {ops.recurringExpenses.map((r) => (
            <li key={r.id}>
              <div>
                <strong>
                  {r.name}
                  {!r.active && <span className="muted"> (موقوف)</span>}
                </strong>
                <small>
                  {money(r.amount)} {everyLabel(r.everyMonths)} · {itemInfo(r.item).label}
                  {r.supplier && ` · ${r.supplier}`}
                </small>
              </div>
              {isAdmin && (
                <div className="end">
                  <button type="button" className="link" onClick={() => setEditing(r)}>
                    تعديل
                  </button>
                  <button type="button" className="link danger" onClick={() => remove(r)}>
                    حذف
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty-state">
          <p>لسه مفيش مصروفات ثابتة.</p>
        </div>
      )}

      {editing && <RecurringSheet initial={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {recording && <RecordRecurringSheet {...recording} onClose={() => setRecording(null)} />}
    </>
  );
}
