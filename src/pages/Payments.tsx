import { useState, type FormEvent } from 'react';
import { AdminOnly } from '../components/Can';
import { TxTable } from '../components/TxTable';
import { useCategories, useTransactions, useUnits } from '../hooks';
import { money } from '../services/export';
import { addPayment } from '../services/transactions';
import { useSession } from '../store/session';

export function Payments() {
  const { list, idOf } = useCategories();
  const { buildingId, userId } = useSession();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const unitRows = useUnits();
  const feeOf = (u: string) => unitRows.find((r) => r.unitNumber === u)?.monthlyFee ?? 0;
  const [form, setForm] = useState({ unitNumber: '1', amount: 0, categoryId: '' });
  const [receipt, setReceipt] = useState<File | undefined>();
  const [msg, setMsg] = useState('');
  const incomes = useTransactions({ from: `${month}-01`, to: `${month}-31`, type: 'income' });
  const paid = new Map<string, number>();
  for (const t of incomes) if (t.unitNumber && t.status === 'Paid') paid.set(t.unitNumber, (paid.get(t.unitNumber) ?? 0) + t.amount);
  const defaultCat = idOf('internal_residents');
  const units = unitRows.map((r) => r.unitNumber);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    try {
      await addPayment({ ...form, amount: form.amount || feeOf(form.unitNumber), categoryId: form.categoryId || defaultCat, buildingId, month, userId }, receipt);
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
              <select value={form.unitNumber} onChange={(e) => setForm({ ...form, unitNumber: e.target.value, amount: 0 })}>
                {units.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>
            <label>
              المبلغ (ج.م)
              <input type="number" min="1" value={form.amount || feeOf(form.unitNumber) || ''} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} />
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
        حالة الشقق في {month}: دفعت {paid.size} من {units.length}، المحصّل {money([...paid.values()].reduce((a, b) => a + b, 0))} من {money(unitRows.reduce((a, r) => a + r.monthlyFee, 0))}
      </h3>
      <table className="units-table">
        <thead>
          <tr>
            <th>الشقة</th>
            <th>الاشتراك</th>
            <th>المدفوع هذا الشهر</th>
            <th>المتبقي</th>
            <th>الحالة</th>
          </tr>
        </thead>
        <tbody>
          {units.map((u) => {
            const fee = feeOf(u);
            const got = paid.get(u) ?? 0;
            const state = got === 0 ? 'لم يدفع' : fee > 0 && got < fee ? 'دفع جزئياً' : 'مدفوع';
            return (
              <tr key={u}>
                <td>{u}</td>
                <td className="num">{fee ? money(fee) : '—'}</td>
                <td className="num">{got ? money(got) : '—'}</td>
                <td className="num">{fee > got ? money(fee - got) : '—'}</td>
                <td>
                  <span className={`tag ${state === 'مدفوع' ? 'Paid' : 'Unpaid'}`}>{state}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h3>إيرادات الشهر</h3>
      <TxTable rows={incomes} />
    </section>
  );
}
