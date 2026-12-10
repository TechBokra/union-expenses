import Papa from 'papaparse';
import { useState } from 'react';
import { api, mutate } from '../data';
import type { TxInput } from '../data/api';
import { useCategories } from '../hooks';
import { useSession } from '../store/session';

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const normDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d))).replace(/[٬,]/g, '');
const pick = (row: Record<string, string>, ...keys: string[]) => {
  for (const k of Object.keys(row)) if (keys.some((x) => k.trim().toLowerCase().startsWith(x))) return (row[k] ?? '').trim();
  return '';
};
function toIsoDate(s: string) {
  s = normDigits(s);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // dd/mm/yyyy
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
}

/** Imports transactions from a CSV (same columns as the CSV export; Excel: "Save as CSV UTF-8"). */
export function ImportCsv({ onClose }: { onClose: () => void }) {
  const { buildingId, userId } = useSession();
  const { idOf } = useCategories();
  const [rows, setRows] = useState<TxInput[]>([]);
  const [bad, setBad] = useState(0);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  function parse(file: File) {
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: ({ data }) => {
        const ok: TxInput[] = [];
        let skipped = 0;
        for (const r of data) {
          const date = toIsoDate(pick(r, 'التاريخ', 'date'));
          const description = pick(r, 'الوصف', 'description', 'البيان');
          const amount = Number(normDigits(pick(r, 'المبلغ', 'amount')));
          if (!date || !description || !(amount > 0)) {
            skipped++;
            continue;
          }
          const type = /إيراد|ايراد|income/i.test(pick(r, 'النوع', 'type')) ? 'income' : 'expense';
          const cat = pick(r, 'الفئة', 'category');
          ok.push({
            buildingId,
            categoryId: idOf(/داخلي|internal/i.test(cat) ? 'internal_residents' : 'building_obligations'),
            type,
            date,
            description,
            amount,
            status: /غير|unpaid/i.test(pick(r, 'الحالة', 'status')) ? 'Unpaid' : /مدفوع|paid/i.test(pick(r, 'الحالة', 'status')) ? 'Paid' : type === 'income' ? 'Paid' : 'Unpaid',
            unitNumber: normDigits(pick(r, 'الشقة', 'unit')) || undefined,
            createdBy: userId,
          });
        }
        setRows(ok);
        setBad(skipped);
      },
    });
  }

  async function run() {
    setBusy(true);
    setMsg('');
    let done = 0;
    try {
      for (const r of rows) {
        await api.addTransaction(r);
        done++;
      }
      setMsg(`تم استيراد ${done} معاملة`);
      setRows([]);
    } catch (e) {
      setMsg(`توقف الاستيراد بعد ${done} معاملة: ${(e as Error).message}`);
    } finally {
      setBusy(false);
      mutate(async () => undefined);
    }
  }

  return (
    <div className="modal" onClick={onClose}>
      <div className="panel" onClick={(e) => e.stopPropagation()}>
        <h2>استيراد معاملات من ملف</h2>
        <p className="muted">
          ملف CSV بنفس أعمدة التصدير: التاريخ، الوصف، النوع، الفئة، الشقة، المبلغ، الحالة. من Excel: «حفظ باسم» ثم اختر CSV UTF-8.
        </p>
        <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && parse(e.target.files[0])} />
        {rows.length > 0 && (
          <p>
            جاهز لاستيراد <strong>{rows.length}</strong> معاملة{bad ? ` (تم تجاهل ${bad} سطر ناقص)` : ''}.
          </p>
        )}
        {msg && <p className={msg.startsWith('تم') ? 'ok' : 'error'}>{msg}</p>}
        <div className="actions">
          <button className="primary" disabled={!rows.length || busy} onClick={run}>
            {busy ? 'جارٍ الاستيراد...' : 'استيراد'}
          </button>
          <button onClick={onClose}>إغلاق</button>
        </div>
      </div>
    </div>
  );
}
