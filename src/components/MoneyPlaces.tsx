import type { FundPosition } from '../services/fund';
import { money } from '../services/export';
import { VAULT_LABEL, type VaultType } from '../types';

/** Where the balance is. The lines always add up to the total. */
export function MoneyPlaces({ position, picked, onPick }: { position: FundPosition; picked?: VaultType; onPick?: (v?: VaultType) => void }) {
  return (
    <ul className="rows places">
      {position.places.map((p) => (
        <li key={p.vault}>
          <div>
            <strong>{VAULT_LABEL[p.vault]}</strong>
            <small>
              بداية {money(p.opening)}
              {p.inflow > 0 && ` · دخل ${money(p.inflow)}`}
              {p.outflow > 0 && ` · خرج ${money(p.outflow)}`}
              {p.moved !== 0 && ` · ${p.moved > 0 ? 'اتنقل له' : 'اتنقل منه'} ${money(Math.abs(p.moved))}`}
            </small>
          </div>
          <div className="end">
            <strong className={`num ${p.balance < 0 ? 'bad-text' : ''}`}>{money(p.balance)}</strong>
            {onPick && (
              <button type="button" className="quick-pay-btn" aria-pressed={picked === p.vault} onClick={() => onPick(picked === p.vault ? undefined : p.vault)}>
                {picked === p.vault ? 'الكل' : 'الحركة'}
              </button>
            )}
          </div>
        </li>
      ))}
      {position.unplaced !== 0 && (
        <li>
          <div>
            <strong>لسه مش محدد مكانه</strong>
            <small>رصيد البداية في الصناديق غير رصيد البداية في الأماكن</small>
          </div>
          <strong className="num warn-text">{money(position.unplaced)}</strong>
        </li>
      )}
      <li className="sum">
        <strong>الإجمالي</strong>
        <strong className={`num ${position.total < 0 ? 'bad-text' : ''}`}>{money(position.total)}</strong>
      </li>
    </ul>
  );
}
