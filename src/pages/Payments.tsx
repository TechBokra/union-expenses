import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { AdminOnly } from '../components/Can';
import { TxTable } from '../components/TxTable';
import { db } from '../db';
import { useBuilding, useCategories } from '../hooks';
import { addPayment } from '../services/transactions';
import { useSession } from '../store/session';

export function Payments() {
  const building = useBuilding();
  const { list } = useCategories();
  const { buildingId, userId } = useSession();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [form, setForm] = useState({ unitNumber: '1', amount: 300, categoryId: '' });
  const [receipt, setReceipt] = useState<File | undefined>();
  const [msg, setMsg] = useState('');
  const incomes =
    useLiveQuery(
      () =>
        db.transactions
          .where('[buildingId+date]')
          .between([buildingId, `${month}-01`], [buildingId, `${month}-31`], true, true)
          .filter((t) => t.type === 'income')
          .toArray(),
      [buildingId, month],
    ) ?? [];
  const paid = new Map<string, number>();
  for (const t of incomes) if (t.unitNumber && t.status === 'Paid') paid.set(t.unitNumber, (paid.get(t.unitNumber) ?? 0) + t.amount);
  const defaultCat = list.find((c) => c.key === 'internal_residents')?.id ?? list[0]?.id ?? '';
  const units = Array.from({ length: building?.unitCount ?? 0 }, (_, i) => String(i + 1));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    try {
      await addPayment({ ...form, categoryId: form.categoryId || defaultCat, buildingId, month, userId }, receipt);
      setMsg(`تم تسجيل دفعة شقة ${form.unitNumber}`);
      setReceipt(undefined);
      (e.target as HTMLFormElement).reset();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'حدث خطأ');
    }
  }

  return (
    <section>
      <header className="page-head">
        <h1>المدفوعات</h1>
        <label>
          الشهر <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
      </header>

      <AdminOnly>
        <form className="panel inline" onSubmit={submit}>
          <h3>تسجيل دفعة من شقة</h3>
          <div className="grid4">
            <label>
              الشقة
              <select value={form.unitNumber} onChange={(e) => setForm({ ...form, unitNumber: e.target.value })}>
                {units.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>
            <label>
              المبلغ (ج.م)
              <input type="number" min="1" value={form.amount} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} />
            </label>
            <label>
              الفئة
              <select value={form.categoryId || defaultCat} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                {list.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              إيصال (اختياري)
              <input type="file" accept="image/*,application/pdf" onChange={(e) => setReceipt(e.target.files?.[0])} />
            </label>
          </div>
          <button className="primary">تسجيل الدفعة</button> {msg && <span className="ok">{msg}</span>}
        </form>
      </AdminOnly>

      <h3>
        حالة الشقق في {month}: دفعت {paid.size} من {units.length}
      </h3>
      <table className="units-table">
        <thead>
          <tr>
            <th>الشقة</th>
            <th>المدفوع هذا الشهر</th>
            <th>الحالة</th>
          </tr>
        </thead>
        <tbody>
          {units.map((u) => (
            <tr key={u}>
              <td>{u}</td>
              <td className="num">{paid.has(u) ? `${paid.get(u)!.toLocaleString('ar-EG')} ج.م` : '—'}</td>
              <td>
                <span className={`tag ${paid.has(u) ? 'Paid' : 'Unpaid'}`}>{paid.has(u) ? 'مدفوع' : 'لم يدفع'}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>إيرادات الشهر</h3>
      <TxTable rows={incomes.sort((a, b) => b.date.localeCompare(a.date))} />
    </section>
  );
}
