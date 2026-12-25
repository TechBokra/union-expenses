import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { ExtendedUnit } from '../hooks';
import { num } from '../lib/dates';
import { useToday } from '../lib/today';
import { money } from '../services/export';
import { feesFromBudget, useCityFees, type FeeRow, type FeeSplit } from '../services/fees';
import { inForce, landKnown } from '../services/shares';
import { useContent } from '../services/siteContent';
import { useBuildingOps } from '../services/unionOps';
import { useSession } from '../store/session';
import { UNIT_TYPE_LABEL, type FeeFund, type UnitType } from '../types';
import { Choice } from './Choice';

const FUND_LABEL: Record<FeeFund, string> = { residency: 'اشتراك الشاغل', owner: 'مساهمة المالك' };

/** Figures to start from when setting the monthly fees. They only fill the boxes; the admin reviews and saves. */
export function FeeGuide({ units, onFill }: { units: ExtendedUnit[]; onFill: (fees: Record<string, Partial<FeeRow>>) => void }) {
  const buildingId = useSession((s) => s.buildingId);
  const ops = useBuildingOps(buildingId);
  const year = Number(useToday().year);
  const city = useCityFees(buildingId, true);
  const site = useContent('fees');
  const [split, setSplit] = useState<FeeSplit>('equal');

  const types = (Object.keys(UNIT_TYPE_LABEL) as UnitType[]).filter((t) => units.some((u) => u.unitType === t));
  const guide = types.flatMap((type) =>
    (['residency', 'owner'] as const).flatMap((fund) => {
      const avg = city.find((c) => c.unitType === type && c.fund === fund);
      const fee = avg?.fee ?? site[type][fund];
      return fee > 0 ? [{ type, fund, fee, source: avg ? `متوسط ${num(avg.buildings)} عمارات في المدينة` : 'قيمة استرشادية من إدارة الموقع' }] : [];
    }),
  );

  const budget = ops.budgets.find((b) => b.year === year) ?? ops.budgets.find((b) => b.year === year + 1);
  const noArea = !landKnown(units) && units.some((u) => !u.areaM2);
  const byLaw = split === 'law' && !noArea;
  const needed = budget && feesFromBudget({ units, lines: budget.lines, otherIncome: budget.otherIncome, exemptions: ops.itemExemptions, split: byLaw ? 'law' : 'equal' });
  const range = (fund: FeeFund) => {
    const all = Object.values(needed ?? {}).map((f) => f[fund]);
    const [min, max] = [Math.min(...all), Math.max(...all)];
    return min === max ? money(min) : `من ${money(min)} لـ ${money(max)}`;
  };

  return (
    <details className="more panel fee-guide" open={units.every((u) => !u.monthlyFee && !u.ownerFee)}>
      <summary>قيم استرشادية للاشتراك الشهري</summary>
      <div className="two-col even">
        <div className="stack">
          <h4>العمارات التانية بتدفع كام؟</h4>
          {guide.length ? (
            <ul className="rows">
              {guide.map((g) => (
                <li key={g.type + g.fund}>
                  <div>
                    <strong>
                      {UNIT_TYPE_LABEL[g.type]}: {FUND_LABEL[g.fund]}
                    </strong>
                    <small>{g.source}</small>
                  </div>
                  <div className="end">
                    <strong className="num">{money(g.fee)}</strong>
                    <button type="button" className="link" onClick={() => onFill(Object.fromEntries(units.filter((u) => u.unitType === g.type).map((u) => [u.unitNumber, { [g.fund]: g.fee }])))}>
                      استخدمها
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">لسه مفيش عمارات كفاية مسجلة نحسب منها متوسط حقيقي للمدينة. هيظهر هنا لوحده أول ما يبقى فيه.</p>
          )}
        </div>
        <div className="stack">
          <h4>عمارتك محتاجة كام؟</h4>
          {needed ? (
            <>
              <Choice
                label="التقسيم على الوحدات"
                value={split}
                onChange={setSplit}
                options={[
                  { value: 'equal', label: 'بالتساوي' },
                  { value: 'law', label: 'زي القانون', hint: 'الأكبر يدفع أكتر' },
                ]}
              />
              {split === 'law' && noArea ? (
                <p className="warn-text small">اكتب مساحة كل الوحدات في الجدول الأول.</p>
              ) : (
                <>
                  <dl className="figures">
                    <div>
                      <dt>{FUND_LABEL.residency} في الشهر</dt>
                      <dd>{range('residency')}</dd>
                    </div>
                    <div>
                      <dt>{FUND_LABEL.owner} في الشهر</dt>
                      <dd>{range('owner')}</dd>
                    </div>
                  </dl>
                  <button type="button" onClick={() => onFill(needed)}>
                    املا الجدول بالأرقام دي
                  </button>
                </>
              )}
              <p className="muted small">
                محسوبة من ميزانية سنة {num(budget.year).replace(/٬/g, '')}
                {inForce(ops.itemExemptions).length > 0 && '، والوحدات المستثناة من بند مش داخلة فيه'}.
              </p>
            </>
          ) : (
            <p className="muted">
              <Link to="/fund?t=budget">اعمل ميزانية السنة</Link> الأول، وهنقولك كل وحدة تدفع كام عشان تغطيها.
            </p>
          )}
        </div>
      </div>
      <p className="muted small">
        دي أرقام تساعدك بس. القانون بيخلي الجمعية العمومية هي اللي تحدد الاشتراك، وبيقسمه بنصيب كل وحدة من الأرض والمتر التجاري أو الإداري بمترين (
        <Link to="/law?m=reg-157">مادة 157 من اللائحة</Link>). راجع الجدول واضغط حفظ.
      </p>
    </details>
  );
}
