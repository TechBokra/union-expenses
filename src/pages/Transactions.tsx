import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { AdminOnly } from '../components/Can';
import { FilterBar } from '../components/FilterBar';
import { TxForm } from '../components/TxForm';
import { TxTable } from '../components/TxTable';
import { filterTransactions } from '../services/reports';
import { useFilters } from '../store/filters';
import { useSession } from '../store/session';

export function Transactions() {
  const buildingId = useSession((s) => s.buildingId);
  const filters = useFilters((s) => s.filters);
  const rows = useLiveQuery(() => filterTransactions(buildingId, filters), [buildingId, filters]) ?? [];
  const [adding, setAdding] = useState<null | 'expense' | 'income'>(null);
  return (
    <section>
      <header className="page-head">
        <h1>المعاملات</h1>
        <AdminOnly>
          <div className="actions">
            <button className="primary" onClick={() => setAdding('expense')}>
              + مصروف
            </button>
            <button onClick={() => setAdding('income')}>+ إيراد</button>
          </div>
        </AdminOnly>
      </header>
      <FilterBar />
      <p className="muted">{rows.length} معاملة</p>
      <TxTable rows={rows} />
      {adding && <TxForm defaultType={adding} onClose={() => setAdding(null)} />}
    </section>
  );
}
