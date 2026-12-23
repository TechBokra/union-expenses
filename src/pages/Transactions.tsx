import { useState } from 'react';
import { AdminOnly } from '../components/Can';
import { FilterBar } from '../components/FilterBar';
import { ImportCsv } from '../components/ImportCsv';
import { TxForm } from '../components/TxForm';
import { TxTable } from '../components/TxTable';
import { isDemo } from '../demo/mode';
import { num } from '../lib/dates';
import { useTransactions } from '../hooks';
import { useFilters } from '../store/filters';
import { useSession } from '../store/session';

export function Transactions() {
  const filters = useFilters((s) => s.filters);
  const { role, userId } = useSession();
  const rawRows = useTransactions(filters);
  const rows =
    role === 'Contractor' && isDemo // the server leaves these out by itself
      ? rawRows.filter((t) => t.contractorId === userId)
      : rawRows;
  const [adding, setAdding] = useState<null | 'expense' | 'income'>(null);
  const [importing, setImporting] = useState(false);

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>{role === 'Contractor' ? 'أعمالي المكلف بها' : role === 'Resident' ? 'مصروفات العمارة' : 'المعاملات'}</h1>
          <p className="page-head-sub num">{num(rows.length)} معاملة</p>
        </div>
        <AdminOnly>
          <div className="actions">
            <button className="primary" onClick={() => setAdding('expense')}>
              + مصروف
            </button>
            <button onClick={() => setAdding('income')}>+ إيراد</button>
            <button onClick={() => setImporting(true)}>استيراد من ملف</button>
          </div>
        </AdminOnly>
      </header>
      <FilterBar />
      <TxTable rows={rows} />
      {adding && <TxForm defaultType={adding} onClose={() => setAdding(null)} />}
      {importing && <ImportCsv onClose={() => setImporting(false)} />}
    </section>
  );
}
