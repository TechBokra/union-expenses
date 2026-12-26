import Papa from 'papaparse';
import { useState } from 'react';
import { api, invalidate } from '../data';
import type { TxInput } from '../data/api';
import { useCategories } from '../hooks';
import { useSession } from '../store/session';
import { normDigits, pick, readXlsxRows } from '../services/sheet';
import { errorText } from '../lib/errors';
import { FilePick } from './Choice';

/** Sent together: each group goes in whole or not at all. */
const CHUNK = 200;

function toIsoDate(s: string) {
  s = normDigits(s);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // dd/mm/yyyy
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
}

/** Imports transactions from .xlsx or CSV (same columns as the CSV export). */
export function ImportCsv({ onClose }: { onClose: () => void }) {
  const { buildingId, userId } = useSession();
  const { idOf } = useCategories();
  const [rows, setRows] = useState<TxInput[]>([]);
  const [bad, setBad] = useState(0);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  function load(data: Record<string, string>[]) {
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
        unitNumber: normDigits(pick(r, 'الشقة', 'الوحدة', 'unit')) || undefined,
        createdBy: userId,
      });
    }
    setRows(ok);
    setBad(skipped);
  }

  async function parse(file: File) {
    setMsg('');
    setBad(0);
    setRows([]);
    if (/\.xlsx$/i.test(file.name)) {
      try {
        load(await readXlsxRows(file));
      } catch (e) {
        setMsg(`تعذّر قراءة ملف إكسل: ${errorText(e)}`);
      }
      return;
    }
    Papa.parse<Record<string, string>>(file, { header: true, skipEmptyLines: true, complete: ({ data }) => load(data) });
  }

  async function run() {
    setBusy(true);
    setMsg('');
    let done = 0;
    try {
      while (done < rows.length) {
        const part = rows.slice(done, done + CHUNK);
        await api.addTransactions(part);
        done += part.length;
      }
      setMsg(`تم استيراد ${done} معاملة`);
    } catch (e) {
      setMsg(`توقف الاستيراد بعد ${done} معاملة: ${errorText(e)}`);
    } finally {
      // What went in is taken off the list, so trying again never records it twice.
      setRows(rows.slice(done));
      setBusy(false);
      invalidate();
    }
  }

  return (
    <div className="modal" onClick={onClose}>
      <div className="panel" onClick={(e) => e.stopPropagation()}>
        <h2>استيراد معاملات من ملف</h2>
        <p className="muted">
          ملف إكسل، أول صف فيه أسماء الأعمدة: التاريخ، الوصف، النوع، الفئة، الشقة، المبلغ، الحالة. الصفوف الناقصة بتتجاهل.
        </p>
        <FilePick label="اختار الملف" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" fileNames={[]} onPick={([f]) => parse(f)} />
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
