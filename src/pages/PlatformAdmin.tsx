import { useEffect, useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { CityPhotosEditor } from '../components/CityPhotosEditor';
import { supabase } from '../data/supabase';


interface Account {
  email: string;
  name: string;
  max_buildings: number;
  buildings_used: number;
  notes: string;
}

/** Every account gets this many; it only stops abuse. */
const DEFAULT_MAX = 20;

/** Site staff only: city pictures, users' notes, and a higher building cap for an account that needs it. */
export function PlatformAdmin() {
  const [allowed, setAllowed] = useState<boolean | null>(supabase ? null : false);
  useEffect(() => {
    supabase?.rpc('is_platform_admin').then(({ data }) => setAllowed(!!data));
  }, []);

  if (allowed === null) return <p className="center">جارٍ التحميل...</p>;
  if (!allowed) return <Navigate to="/" replace />;
  return (
    <section>
      <header className="page-head">
        <div>
          <h1>إدارة الموقع</h1>
          <p className="page-head-sub">الصفحة دي بتظهر لفريق الأداة بس.</p>
        </div>
      </header>
      <CityPhotosEditor />
      <FeedbackInbox />
      <BuildingCap />
    </section>
  );
}

function BuildingCap() {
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
    if (error) return setMsg({ ok: false, text: error.message });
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
    if (error) return setMsg({ ok: false, text: error.message });
    setAcc({ ...acc, max_buildings: max });
    setMsg({ ok: true, text: `تم: ${acc.email} يقدر يسجل لحد ${max} عمارة.` });
  }

  return (
    <div className="panel inline" style={{ marginTop: '1.5rem' }}>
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
function FeedbackInbox() {
  const [rows, setRows] = useState<FeedbackRow[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    supabase?.rpc('feedback_list', { p_limit: 50 }).then(({ data, error }) => {
      if (error) setErr(error.message);
      else setRows((data ?? []) as FeedbackRow[]);
    });
  }, []);
  return (
    <div className="panel inline" style={{ marginTop: '1.5rem' }}>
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
