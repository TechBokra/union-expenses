import { useState, type FormEvent } from 'react';
import { AdminOnly } from '../components/Can';
import { api, useQuery } from '../data';
import { supabase } from '../data/supabase';
import { exportJsonBackup } from '../services/export';
import { resetData } from '../seed';
import { useIsAdmin, useSession } from '../store/session';
import type { Role } from '../types';
import { ROLE_LABEL } from '../types';

interface Member {
  id: string;
  name: string;
  role: Role;
  unit_number: string | null;
}

function Members() {
  const buildingId = useSession((s) => s.buildingId);
  const [v, setV] = useState(0);
  const members = useQuery(
    async () => {
      const { data } = await supabase!.from('profiles').select('id, name, role, unit_number').eq('building_id', buildingId).order('role');
      return (data ?? []) as Member[];
    },
    [buildingId, v],
    [],
  );
  const [form, setForm] = useState({ email: '', role: 'Resident' as Role, unit: '' });
  const [msg, setMsg] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    const { error } = await supabase!.rpc('assign_member', { p_email: form.email, p_role: form.role, p_unit: form.unit });
    if (error) setMsg(error.message);
    else {
      setMsg('تمت الإضافة');
      setForm({ email: '', role: 'Resident', unit: '' });
      setV(v + 1);
    }
  }
  return (
    <div className="panel inline">
      <h3>الأعضاء</h3>
      <p className="muted">يسجّل الساكن حساباً أولاً من صفحة الدخول، ثم تضيفه هنا ببريده.</p>
      <form className="grid4" onSubmit={submit}>
        <label>
          البريد الإلكتروني
          <input type="email" dir="ltr" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </label>
        <label>
          الدور
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
            {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <label>
          رقم الشقة
          <input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
        </label>
        <button className="primary">إضافة عضو</button>
      </form>
      {msg && <p className={msg === 'تمت الإضافة' ? 'ok' : 'error'}>{msg}</p>}
      <table>
        <thead>
          <tr>
            <th>الاسم</th>
            <th>الدور</th>
            <th>الشقة</th>
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.id}>
              <td>{m.name || '—'}</td>
              <td>{ROLE_LABEL[m.role]}</td>
              <td>{m.unit_number ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Settings() {
  const isAdmin = useIsAdmin();
  return (
    <section>
      <header className="page-head">
        <h1>الإعدادات</h1>
      </header>
      {!isAdmin && <p className="muted">الإعدادات متاحة لمدير الاتحاد فقط.</p>}
      <AdminOnly>
        {api.mode === 'supabase' ? (
          <Members />
        ) : (
          <>
            <div className="panel inline">
              <h3>نسخة احتياطية</h3>
              <p className="muted">البيانات محفوظة في هذا المتصفح فقط (الوضع المحلي). نزّل نسخة JSON بانتظام.</p>
              <button onClick={exportJsonBackup}>تنزيل نسخة JSON</button>
            </div>
            <div className="panel inline">
              <h3>إعادة ضبط البيانات</h3>
              <p className="muted">يحذف كل المعاملات والمرفقات ويعيد البيانات التجريبية.</p>
              <button
                className="danger"
                onClick={async () => {
                  if (confirm('سيتم حذف كل البيانات في هذا المتصفح. متابعة؟')) {
                    await resetData();
                    location.reload();
                  }
                }}
              >
                إعادة ضبط
              </button>
            </div>
          </>
        )}
      </AdminOnly>
    </section>
  );
}
