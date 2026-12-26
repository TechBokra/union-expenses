import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../../data/supabase';
import { errorText } from '../../lib/errors';
import { ask } from '../../services/ask';

interface Account {
  email: string;
  name: string;
  max_buildings: number;
  buildings_used: number;
  notes: string;
}

/** Every account gets this many; it only stops abuse. */
const DEFAULT_MAX = 20;

/** A higher building cap for an account that needs it. */
export function BuildingCap() {
  const [email, setEmail] = useState('');
  const [acc, setAcc] = useState<Account | null>(null);
  const [max, setMax] = useState(DEFAULT_MAX);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function lookup(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    setAcc(null);
    const { data, error } = await supabase!.rpc('plan_lookup', { p_email: email });
    if (error) return setMsg({ ok: false, text: errorText(error) });
    const a = (data as Account[])?.[0];
    if (!a) return setMsg({ ok: false, text: 'مفيش حساب بالإيميل ده.' });
    setAcc(a);
    setMax(a.max_buildings);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!acc) return;
    setBusy(true);
    const { error } = await supabase!.rpc('set_plan', {
      p_email: acc.email,
      p_plan: max > DEFAULT_MAX ? 'company' : 'free',
      p_max_buildings: max,
      p_until: null,
      p_notes: acc.notes,
    });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: errorText(error) });
    setAcc({ ...acc, max_buildings: max });
    setMsg({ ok: true, text: `تم: ${acc.email} يقدر يسجل لحد ${max} عمارة.` });
  }

  return (
    <div className="panel inline">
      <h2 style={{ marginTop: 0 }}>زيادة عدد العمارات لحساب</h2>
      <p className="muted">كل حساب يقدر يسجل {DEFAULT_MAX} عمارة مجاناً. زوّد الرقم لو حد محتاج أكتر.</p>
      <form onSubmit={lookup} className="actions" style={{ alignItems: 'flex-end' }}>
        <label style={{ flex: 1 }}>
          إيميل الحساب
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" />
        </label>
        <button type="submit">بحث</button>
      </form>
      {msg && <p className={msg.ok ? 'success' : 'error'} role="status">{msg.text}</p>}
      {acc && (
        <form onSubmit={save} className="actions" style={{ alignItems: 'flex-end' }}>
          <label>
            {acc.name || acc.email}: مسجل {acc.buildings_used}، والحد الأقصى
            <input type="number" min={DEFAULT_MAX} max={1000} required value={max} onChange={(e) => setMax(Number(e.target.value))} />
          </label>
          <button type="submit" className="primary" disabled={busy}>
            حفظ
          </button>
        </form>
      )}
    </div>
  );
}

interface FeedbackRow {
  id: string;
  created_at: string;
  name: string;
  email: string;
  building: string;
  page: string;
  message: string;
}

/** Latest notes users sent from the "ملاحظاتك" button. */
export function FeedbackInbox() {
  const [rows, setRows] = useState<FeedbackRow[] | null>(null);
  const [err, setErr] = useState('');
  async function remove(r: FeedbackRow) {
    if (!(await ask('تمسح الملاحظة دي نهائي؟'))) return;
    setErr('');
    const { data, error } = await supabase!.from('feedback').delete().eq('id', r.id).select('id');
    if (error || !data?.length) return setErr(error ? errorText(error) : 'الملاحظة ما اتمسحتش، حاول تاني.');
    setRows((old) => old!.filter((x) => x.id !== r.id));
  }
  useEffect(() => {
    supabase?.rpc('feedback_list', { p_limit: 50 }).then(({ data, error }) => {
      if (error) setErr(errorText(error));
      else setRows((data ?? []) as FeedbackRow[]);
    });
  }, []);
  return (
    <div className="panel inline">
      <h2 style={{ marginTop: 0 }}>ملاحظات المستخدمين</h2>
      {err && <p className="error">{err}</p>}
      {rows && rows.length === 0 && <p className="muted">لسه مفيش ملاحظات.</p>}
      {rows && rows.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الوقت</th>
                <th>المرسل</th>
                <th>العمارة</th>
                <th>الصفحة</th>
                <th>الملاحظة</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="small num">{new Date(r.created_at).toLocaleString('ar-EG')}</td>
                  <td className="small">
                    {r.name || '—'}
                    <br />
                    <span className="muted">{r.email}</span>
                  </td>
                  <td className="small">{r.building || '—'}</td>
                  <td className="small muted">{r.page}</td>
                  <td style={{ whiteSpace: 'pre-wrap' }}>{r.message}</td>
                  <td>
                    <button type="button" className="danger" onClick={() => remove(r)}>
                      مسح
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
