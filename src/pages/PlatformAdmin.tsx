import { useEffect, useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { supabase } from '../data/supabase';
import { PLAN_LABEL, type Plan } from '../services/plans';

interface Account {
  user_id: string;
  email: string;
  name: string;
  plan: Plan['plan'];
  max_buildings: number;
  active_until: string | null;
  buildings_used: number;
  notes: string;
}

const DEFAULT_MAX: Record<Plan['plan'], number> = { free: 1, pro: 5, company: 50 };

/** TechBokra staff only: activate a customer's plan after they pay by transfer. */
export function PlatformAdmin() {
  const [allowed, setAllowed] = useState<boolean | null>(supabase ? null : false);
  const [email, setEmail] = useState('');
  const [acc, setAcc] = useState<Account | null>(null);
  const [form, setForm] = useState({ plan: 'pro' as Plan['plan'], max: 5, until: '', notes: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase?.rpc('is_platform_admin').then(({ data }) => setAllowed(!!data));
  }, []);

  if (allowed === null) return <p className="center">جارٍ التحميل...</p>;
  if (!allowed) return <Navigate to="/" replace />;

  async function lookup(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    setAcc(null);
    const { data, error } = await supabase!.rpc('plan_lookup', { p_email: email });
    if (error) return setMsg(error.message);
    const a = (data as Account[])?.[0];
    if (!a) return setMsg('مفيش حساب بالإيميل ده. لازم العميل يسجّل الأول.');
    setAcc(a);
    const nextYear = new Date();
    nextYear.setFullYear(nextYear.getFullYear() + 1);
    setForm({
      plan: a.plan === 'free' ? 'pro' : a.plan,
      max: a.plan === 'free' ? DEFAULT_MAX.pro : a.max_buildings,
      until: a.active_until ?? nextYear.toISOString().slice(0, 10),
      notes: a.notes,
    });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!acc) return;
    setBusy(true);
    setMsg('');
    const { error } = await supabase!.rpc('set_plan', {
      p_email: acc.email,
      p_plan: form.plan,
      p_max_buildings: form.plan === 'free' ? 1 : form.max,
      p_until: form.plan === 'free' || !form.until ? null : form.until,
      p_notes: form.notes,
    });
    setBusy(false);
    if (error) return setMsg(error.message);
    setMsg(`تم: ${acc.email} على باقة ${PLAN_LABEL[form.plan]}.`);
    const { data } = await supabase!.rpc('plan_lookup', { p_email: acc.email });
    setAcc((data as Account[])?.[0] ?? acc);
  }

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>تفعيل الباقات</h1>
          <p className="page-head-sub">لفريق تيك بكرة فقط. فعّل الباقة بعد ما يوصلك التحويل.</p>
        </div>
      </header>

      <form onSubmit={lookup} className="actions" style={{ alignItems: 'flex-end', marginBottom: '1rem' }}>
        <label style={{ flex: 1 }}>
          إيميل العميل
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" />
        </label>
        <button type="submit">بحث</button>
      </form>
      {msg && <p className={msg.startsWith('تم') ? 'success' : 'error'}>{msg}</p>}

      {acc && (
        <form onSubmit={save} className="panel" style={{ display: 'grid', gap: '0.75rem', maxWidth: 520 }}>
          <p style={{ margin: 0 }}>
            <strong>{acc.name || acc.email}</strong> <span className="muted" dir="ltr">{acc.email}</span>
            <br />
            <small className="muted num">
              الباقة الحالية: {PLAN_LABEL[acc.plan]} · {acc.buildings_used} من {acc.max_buildings} عمارة
              {acc.active_until ? ` · حتى ${acc.active_until}` : ''}
            </small>
          </p>
          <label>
            الباقة
            <select
              value={form.plan}
              onChange={(e) => {
                const plan = e.target.value as Plan['plan'];
                setForm({ ...form, plan, max: DEFAULT_MAX[plan] });
              }}
            >
              <option value="free">المجانية (عمارة واحدة)</option>
              <option value="pro">المميزة</option>
              <option value="company">الشركات</option>
            </select>
          </label>
          {form.plan !== 'free' && (
            <>
              <label>
                أقصى عدد عمارات
                <input type="number" min={1} value={form.max} onChange={(e) => setForm({ ...form, max: Math.max(1, +e.target.value) })} />
              </label>
              <label>
                سارية حتى
                <input type="date" value={form.until} onChange={(e) => setForm({ ...form, until: e.target.value })} />
              </label>
            </>
          )}
          <label>
            ملاحظات (رقم التحويل، المبلغ...)
            <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </label>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'جارٍ الحفظ...' : 'حفظ الباقة'}
          </button>
        </form>
      )}

      <FeedbackInbox />
    </section>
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
