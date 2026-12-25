import { useState } from 'react';
import { Link } from 'react-router-dom';
import { decisionText, DecisionSheet } from '../../components/DecisionField';
import { useMonthlyFees, type ExtendedUnit } from '../../hooks';
import { num } from '../../lib/dates';
import { useToday } from '../../lib/today';
import { budgetReport, suggestBudget, type BudgetLine } from '../../services/budget';
import { approveBudget } from '../../services/decisions';
import { ALL_ITEMS, itemInfo, type ExpenseItem } from '../../services/expenseItems';
import { money } from '../../services/export';
import { sameAmounts, saveBudget } from '../../services/fundActions';
import type { BuildingOpsData } from '../../services/unionOps';
import { useIsAdmin } from '../../store/session';
import type { Transaction } from '../../types';
import { errorText } from '../../lib/errors';

const KINDS: [ExpenseItem['kind'], string][] = [
  ['fixed', 'مصروفات ثابتة'],
  ['variable', 'مصروفات متغيرة وطوارئ'],
];

function Line({ l }: { l: BudgetLine }) {
  return (
    <li>
      <div className="grow">
        <span className="line">
          <strong>{itemInfo(l.item).label}</strong>
          <span className={l.state === 'over' ? 'bad-text' : l.state === 'near' ? 'warn-text' : 'muted'}>
            {l.state === 'over'
              ? `زاد عن الميزانية ${money(-l.left)}`
              : l.state === 'unplanned'
                ? 'مش في الميزانية'
                : l.state === 'near'
                  ? `قرب يخلص، باقي ${money(l.left)}`
                  : `باقي ${money(l.left)}`}
          </span>
        </span>
        {l.percent !== null && (
          <span className={`meter ${l.state}`} role="progressbar" aria-label={itemInfo(l.item).label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, l.percent)}>
            <i style={{ width: `${Math.min(100, l.percent)}%` }} />
          </span>
        )}
        <small>
          اتصرف {money(l.paid)}
          {l.owed > 0 && ` · لسه علينا ${money(l.owed)}`}
          {l.planned > 0 && ` · من ${money(l.planned)}`}
        </small>
      </div>
    </li>
  );
}

export function BudgetTab({
  buildingId,
  rows,
  ops,
  units,
  billingStart,
}: {
  buildingId: string;
  rows: Transaction[];
  ops: BuildingOpsData;
  units: ExtendedUnit[];
  billingStart: string;
}) {
  const isAdmin = useIsAdmin();
  const thisYear = Number(useToday().year);
  const [year, setYear] = useState(thisYear);
  const [draft, setDraft] = useState<{ lines: Record<string, number>; otherIncome: number } | null>(null);
  const [approving, setApproving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const monthlyFees = useMonthlyFees(units);
  const saved = ops.budgets.find((b) => b.year === year);
  const report = budgetReport({ year, budget: draft ?? saved, transactions: rows, meta: ops.txMeta, monthlyFees: monthlyFees ?? 0, billingStart });
  const years = [...new Set([thisYear + 1, thisYear, ...ops.budgets.map((b) => b.year)])].sort((a, b) => b - a);
  const plainYear = (y: number) => num(y).replace(/٬/g, '');

  const startEditing = () => {
    setErr('');
    setDraft(
      saved
        ? { lines: { ...saved.lines }, otherIncome: saved.otherIncome }
        : { lines: suggestBudget(year, rows, ops.txMeta, ops.recurringExpenses), otherIncome: 0 },
    );
  };
  const editAmounts = (p: { lines?: Record<string, number>; otherIncome?: number }) => setDraft((d) => d && { ...d, ...p });
  const losesApproval = !!draft && !!saved?.approvedOn && !sameAmounts(saved, draft);

  async function save() {
    if (!draft) return;
    setBusy(true);
    setErr('');
    try {
      await saveBudget(buildingId, { year, ...draft });
      setDraft(null);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const perUnitMonth = units.length && report.gap < 0 && report.feeMonths ? -report.gap / units.length / report.feeMonths : 0;
  const coverage = (
    <div className="panel coverage">
      <h4>الاشتراكات بتغطي الميزانية؟</h4>
      <dl className="figures">
        <div>
          <dt>
            الاشتراكات المتوقعة <small>(لو كل الوحدات دفعت {num(report.feeMonths)} شهر)</small>
          </dt>
          <dd>{money(report.feesExpected)}</dd>
        </div>
        {(draft?.otherIncome ?? saved?.otherIncome ?? 0) > 0 && (
          <div>
            <dt>دخل تاني متوقع</dt>
            <dd>{money(draft?.otherIncome ?? saved?.otherIncome ?? 0)}</dd>
          </div>
        )}
        <div>
          <dt>المصروفات المخططة</dt>
          <dd>{money(report.planned)}</dd>
        </div>
        <div>
          <dt>{report.gap < 0 ? 'ناقص' : 'زيادة'}</dt>
          <dd className={report.gap < 0 ? 'bad-text' : 'ok'}>{money(Math.abs(report.gap))}</dd>
        </div>
      </dl>
      {perUnitMonth > 0 && <p className="small">ده حوالي {money(Math.ceil(perUnitMonth))} زيادة في الشهر على كل وحدة في المتوسط.</p>}
      {!draft && (
        <p className="small muted">
          دخل فعلًا لحد دلوقتي {money(report.incomeReceived)} من {money(report.incomeExpected)}.
        </p>
      )}
    </div>
  );

  return (
    <>
      <div className="tabs year-tabs" role="group" aria-label="السنة">
        {years.map((y) => (
          <button key={y} type="button" aria-pressed={y === year} className={y === year ? 'active' : ''} disabled={!!draft} onClick={() => setYear(y)}>
            {plainYear(y)}
          </button>
        ))}
      </div>

      {draft ? (
        <form
          className="stack budget-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {!saved && Object.keys(draft.lines).length > 0 && (
            <p className="notice">دي أرقام مقترحة من المصروفات الثابتة ومصروف سنة {plainYear(year - 1)} زائد 10%. عدّلها زي ما تحب.</p>
          )}
          {KINDS.map(([kind, title]) => (
            <fieldset key={kind} className="panel">
              <legend>{title}</legend>
              {ALL_ITEMS.filter((i) => i.kind === kind).map((i) => (
                <label key={i.key} className="budget-row">
                  <span>{i.label}</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    placeholder="0"
                    value={draft.lines[i.key] || ''}
                    onChange={(e) => editAmounts({ lines: { ...draft.lines, [i.key]: Number(e.target.value) } })}
                  />
                </label>
              ))}
            </fieldset>
          ))}
          <label>
            دخل تاني متوقع في السنة غير الاشتراكات (ج.م)
            <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="0" value={draft.otherIncome || ''} onChange={(e) => editAmounts({ otherIncome: Number(e.target.value) })} />
          </label>
          {coverage}
          {losesApproval && <p className="notice warn">الجمعية العمومية وافقت على الأرقام القديمة. لو حفظت، الميزانية هترجع مستنية موافقة جديدة.</p>}
          {err && <p className="error" role="alert">{err}</p>}
          <div className="actions stretch">
            <button className="primary large" disabled={busy}>
              {busy ? 'جارٍ الحفظ...' : `حفظ الميزانية: ${money(report.planned)} في السنة`}
            </button>
            <button type="button" className="large" disabled={busy} onClick={() => setDraft(null)}>
              إلغاء
            </button>
          </div>
        </form>
      ) : (
        <>
          {saved ? (
            <>
              <div className="fund-total">
                <span>ميزانية سنة {plainYear(year)}</span>
                <strong className="big-money">{money(report.planned)}</strong>
                <small>
                  اتصرف {money(report.paid)}
                  {report.owed > 0 && ` ولسه علينا ${money(report.owed)}`}
                </small>
                <small>{saved.approvedOn ? decisionText(saved.approvedOn, saved.approvalNote) : 'مسودة: لسه مستنية موافقة الجمعية العمومية'}</small>
              </div>
              {isAdmin && (
                <div className="actions">
                  {!saved.approvedOn && (
                    <button type="button" className="primary" onClick={() => setApproving(true)}>
                      سجّل موافقة الجمعية
                    </button>
                  )}
                  <button type="button" onClick={startEditing}>
                    تعديل الميزانية
                  </button>
                </div>
              )}
              {approving && (
                <DecisionSheet title={`موافقة الجمعية على ميزانية ${plainYear(year)}`} changedAt={saved.changedAt} onSave={(r) => approveBudget(buildingId, saved, r)} onClose={() => setApproving(false)}>
                  <p className="small">الموافقة على إجمالي {money(report.planned)} في السنة بالبنود المكتوبة. أي تعديل بعد كده محتاج موافقة جديدة.</p>
                </DecisionSheet>
              )}
            </>
          ) : (
            <div className="empty-state">
              <p>لسه مفيش ميزانية لسنة {plainYear(year)}.</p>
              {isAdmin && (
                <button type="button" className="primary" onClick={startEditing}>
                  اعمل الميزانية
                </button>
              )}
            </div>
          )}
          {KINDS.map(([kind, title]) => {
            const lines = report.lines.filter((l) => itemInfo(l.item).kind === kind);
            if (!lines.length) return null;
            return (
              <div key={kind}>
                <h3>{title}</h3>
                <ul className="rows spend">
                  {lines.map((l) => (
                    <Line key={l.item} l={l} />
                  ))}
                </ul>
              </div>
            );
          })}
          {saved && monthlyFees !== null && coverage}
        </>
      )}
      <p className="muted small">
        الميزانية تتجهز قبل ما السنة تبدأ (<Link to="/law?m=reg-171">مادة 171 من اللائحة</Link>)، والجمعية العمومية هي اللي توافق عليها (
        <Link to="/law?m=reg-168">مادة 168</Link>). المصروفات اللي اتسجلت من غير بند بتتحسب على أقرب بند لوصفها.
      </p>
    </>
  );
}
