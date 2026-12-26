import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminOnly } from '../../components/Can';
import { MoneyPlaces } from '../../components/MoneyPlaces';
import { fmtDay, fmtMonth, num } from '../../lib/dates';
import { useToday } from '../../lib/today';
import { itemInfo } from '../../services/expenseItems';
import { money } from '../../services/export';
import { fundMovements, spendingByItem, type FundPosition } from '../../services/fund';
import { deleteTransfer } from '../../services/fundActions';
import { round2, summarize, summarizeByFund } from '../../services/reports';
import type { BuildingOpsData } from '../../services/unionOps';
import { useCanInspectAll, useIsAdmin } from '../../store/session';
import { VAULT_LABEL, type ExpenseCategory, type Transaction, type VaultType } from '../../types';
import { CountSheet, TransferSheet } from './sheets';
import { errorText } from '../../lib/errors';
import { ask } from '../../services/ask';

const PAGE = 20;

export function Overview({
  buildingId,
  rows,
  ops,
  categories,
  position,
}: {
  buildingId: string;
  rows: Transaction[];
  ops: BuildingOpsData;
  categories: ExpenseCategory[];
  position: FundPosition;
}) {
  const isAdmin = useIsAdmin();
  const canInspect = useCanInspectAll();
  const { month, year } = useToday();
  const [sheet, setSheet] = useState<'transfer' | 'count' | null>(null);
  const [place, setPlace] = useState<VaultType>();
  const [shown, setShown] = useState(PAGE);
  const [err, setErr] = useState('');

  const funds = summarizeByFund(rows, categories, ops.financeConfig);
  const thisMonth = summarize(rows.filter((t) => t.date.startsWith(month)));
  const items = spendingByItem(rows.filter((t) => t.date.startsWith(year)), ops.txMeta);
  const spent = items.reduce((s, i) => s + i.amount, 0);
  const moves = fundMovements(rows, ops.txMeta, ops.financeConfig, ops.vaultTransfers, place);

  async function removeTransfer(id: string) {
    if (!(await ask('حذف النقل ده؟'))) return;
    setErr('');
    try {
      await deleteTransfer(buildingId, id);
    } catch (e) {
      setErr(errorText(e));
    }
  }

  return (
    <>
      <div className="fund-total">
        <span>رصيد الاتحاد دلوقتي</span>
        <strong className="big-money">{money(position.total)}</strong>
        <small>
          {fmtMonth(month, false)}: دخل {money(thisMonth.income)} واتصرف {money(thisMonth.expense)}
        </small>
      </div>

      <AdminOnly>
        <div className="actions stretch">
          <button type="button" onClick={() => setSheet('transfer')}>
            نقل بين الأماكن
          </button>
          <button type="button" onClick={() => setSheet('count')}>
            جرد الفلوس
          </button>
        </div>
      </AdminOnly>

      <h3>الفلوس موجودة فين؟</h3>
      <MoneyPlaces
        position={position}
        picked={place}
        onPick={(v) => {
          setPlace(v);
          setShown(PAGE);
        }}
      />
      {position.unplaced !== 0 && isAdmin && (
        <p className="small">
          <Link to="/building">ظبّط أرصدة البداية</Link> عشان مجموع الأماكن يبقى زي مجموع الصناديق.
        </p>
      )}
      <details className="more panel">
        <summary>الرصيد مقسوم: السكان وأصحاب الشقق</summary>
        <dl className="figures">
          <div>
            <dt>صندوق السكان</dt>
            <dd className={funds.residency.balance < 0 ? 'bad-text' : ''}>{money(funds.residency.balance)}</dd>
          </div>
          <div>
            <dt>صندوق أصحاب الشقق</dt>
            <dd className={funds.building.balance < 0 ? 'bad-text' : ''}>{money(funds.building.balance)}</dd>
          </div>
        </dl>
      </details>

      <h3>صرفنا على إيه في {num(Number(year)).replace(/٬/g, '')}؟</h3>
      {items.length ? (
        <ul className="rows spend">
          {items.map((i) => (
            <li key={i.item}>
              <div className="grow">
                <span className="line">
                  <strong>{itemInfo(i.item).label}</strong>
                  <strong className="num">{money(i.amount)}</strong>
                </span>
                <span className="meter" aria-hidden>
                  <i style={{ width: `${(i.amount / spent) * 100}%` }} />
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">لسه مفيش مصروفات مدفوعة السنة دي.</p>
      )}

      <h3>{place ? `حركة ${VAULT_LABEL[place]}` : 'كل اللي دخل واللي خرج'}</h3>
      {err && <p className="error" role="alert">{err}</p>}
      {moves.length ? (
        <ul className="rows">
          {moves.slice(0, shown).map((m) => (
            <li key={m.id}>
              <div>
                <strong>{m.title}</strong>
                <small>
                  {fmtDay(m.date)}
                  {m.from && ` · من ${VAULT_LABEL[m.from]}`}
                  {m.to && ` · في ${VAULT_LABEL[m.to]}`}
                </small>
                <small>الرصيد بعدها {money(m.after)}</small>
              </div>
              <div className="end">
                <strong className={`num ${m.kind === 'income' ? 'ok' : ''}`}>
                  {m.kind === 'transfer' ? money(m.amount) : `${m.kind === 'income' ? '+' : '−'} ${money(m.amount)}`}
                </strong>
                {m.kind === 'transfer' && isAdmin && (
                  <button type="button" className="link danger" onClick={() => removeTransfer(m.id)}>
                    حذف
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">لسه مفيش حركة متسجلة.</p>
      )}
      {moves.length > shown && (
        <button type="button" onClick={() => setShown((n) => n + PAGE)}>
          عرض أكتر ({num(moves.length - shown)})
        </button>
      )}

      {canInspect && ops.cashCounts.length > 0 && (
        <>
          <h3>آخر مرات الجرد</h3>
          <ul className="rows">
            {ops.cashCounts.slice(0, 10).map((c) => {
              const diff = round2(c.actual - c.recorded);
              return (
                <li key={c.id}>
                  <div>
                    <strong>{VAULT_LABEL[c.vault]}</strong>
                    <small>
                      {fmtDay(c.createdAt)}
                      {c.createdByName && ` · ${c.createdByName}`} · المتسجل {money(c.recorded)} والموجود {money(c.actual)}
                    </small>
                    {c.note && <small>{c.note}</small>}
                  </div>
                  <span className={diff === 0 ? 'ok' : 'warn-text'}>{diff === 0 ? 'مظبوط' : `${diff > 0 ? 'زيادة' : 'ناقص'} ${money(Math.abs(diff))}`}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {canInspect && (
        <p className="muted small">
          أمين الصندوق يعرض الموقف المالي على المجلس كل 3 شهور بالكتير (<Link to="/law?m=reg-174">مادة 174 من اللائحة</Link>). استخدم{' '}
          <Link to="/reports">التقارير</Link> وحدد الفترة.
        </p>
      )}

      {sheet === 'transfer' && <TransferSheet position={position} onClose={() => setSheet(null)} />}
      {sheet === 'count' && <CountSheet position={position} onClose={() => setSheet(null)} />}
    </>
  );
}
