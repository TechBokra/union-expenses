import type { UnitArrearsRow } from '../services/arrears';
import { money } from '../services/export';

const STATE: Record<UnitArrearsRow['monthState'], string> = {
  paid: 'خالصة',
  partial: 'دفعت جزء',
  unpaid: 'لم تدفع',
  unset: 'بدون اشتراك',
};

/** The building as a facade: a unit's window is lit when it owes nothing. Tapping a window opens that unit. */
export function UnitWindows({ rows, onPick }: { rows: UnitArrearsRow[]; onPick?: (unitNumber: string) => void }) {
  return (
    <div className="windows">
      {rows.map((r) => {
        const body = (
          <>
            <b>{r.unitNumber}</b>
            <small>{STATE[r.monthState]}</small>
          </>
        );
        const title = `وحدة ${r.unitNumber}: ${r.cumulativeArrears > 0 ? `عليها ${money(r.cumulativeArrears)}` : STATE[r.monthState]}`;
        return onPick ? (
          <button key={r.unitNumber} type="button" className={`window ${r.monthState}`} title={title} onClick={() => onPick(r.unitNumber)}>
            {body}
          </button>
        ) : (
          <div key={r.unitNumber} className={`window ${r.monthState}`} title={title}>
            {body}
          </div>
        );
      })}
    </div>
  );
}
