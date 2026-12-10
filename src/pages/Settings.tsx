import { useState, type FormEvent } from 'react';
import { AdminOnly } from '../components/Can';
import { api, useQuery } from '../data';
import { supabase } from '../data/supabase';
import { exportJsonBackup } from '../services/export';
import { resetData } from '../seed';
import { useIsAdmin, useSession } from '../store/session';
import type { OccupantType, Role } from '../types';
import { OCCUPANT_LABEL, ROLE_LABEL } from '../types';

interface Member {
  user_id: string;
  role: Role;
  unit_number: string | null;
  occupant_type: OccupantType | null;
  profiles: { name: string } | null;
}

function Members() {
  const { buildingId, userId } = useSession();
  const [v, setV] = useState(0);
  const members = useQuery(
    async () => {
      const { data } = await supabase!
        .from('memberships')
        .select('user_id, role, unit_number, occupant_type, profiles(name)')
        .eq('building_id', buildingId)
        .order('role');
      return (data ?? []) as unknown as Member[];
    },
    [buildingId, v],
    [],
  );
  const [form, setForm] = useState({ email: '', role: 'Resident' as Role, unit: '' });
  const [msg, setMsg] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    const { error } = await supabase!.rpc('assign_member', {
      p_building: buildingId,
      p_email: form.email,
      p_role: form.role,
      p_unit: form.unit,
    });
    if (error) setMsg(error.message);
    else {
      setMsg('تمت الإضافة');
      setForm({ email: '', role: 'Resident', unit: '' });
      setV(v + 1);
    }
  }
  async function changeRole(m: Member, role: Role) {
    setMsg('');
    const { error } = await supabase!.from('memberships').update({ role }).eq('building_id', buildingId).eq('user_id', m.user_id);
    if (error) setMsg(error.message);
    setV(v + 1);
  }
  async function remove(m: Member) {
    if (!confirm(`إزالة ${m.profiles?.name || 'العضو'} من المبنى؟`)) return;
    const { error } = await supabase!.from('memberships').delete().eq('building_id', buildingId).eq('user_id', m.user_id);
    if (error) setMsg(error.message);
    setV(v + 1);
  }
  return (
    <div className="panel inline">
      <h3>الأعضاء</h3>
      <p className="muted">الأسهل: ابعت كود العمارة للسكان وهم ينضموا بنفسهم. أو أضف شخص عنده حساب ببريده. لكل عمارة مديرين اثنين بحد أقصى.</p>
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
            <th>الشقة</th>
            <th>الصفة</th>
            <th>الدور</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.user_id}>
              <td>{m.profiles?.name || '—'}</td>
              <td>{m.unit_number ?? '—'}</td>
              <td>{m.occupant_type ? OCCUPANT_LABEL[m.occupant_type] : '—'}</td>
              <td>
                {m.user_id === userId ? (
                  ROLE_LABEL[m.role]
                ) : (
                  <select value={m.role} onChange={(e) => changeRole(m, e.target.value as Role)}>
                    {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                )}
              </td>
              <td>
                {m.user_id !== userId && (
                  <button className="link danger" onClick={() => remove(m)}>
                    إزالة
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function JoinCode() {
  const buildingId = useSession((s) => s.buildingId);
  const name = useSession((s) => s.buildings.find((b) => b.id === s.buildingId)?.name ?? '');
  const [v, setV] = useState(0);
  const [copied, setCopied] = useState(false);
  const code = useQuery(
    async () => {
      const { data } = await supabase!.rpc('building_join_code', { p_building: buildingId });
      return (data as string) ?? '';
    },
    [buildingId, v],
    '',
  );
  const link = `${location.origin}/`;
  const text = `انضم لعمارة «${name}» على تطبيق اتحاد الشاغلين: ${link}\nسجّل حساب ثم اختار «انضم لعمارتك بالكود» واكتب الكود: ${code}`;
  return (
    <div className="panel inline">
      <h3>كود الانضمام للعمارة</h3>
      <p className="muted">ابعت الكود ده للسكان بس. أي حد معاه الكود يقدر ينضم كعضو، فلو اتسرّب غيّره.</p>
      <div className="code-box" dir="ltr">{code || '...'}</div>
      <div className="actions">
        <button
          onClick={async () => {
            await navigator.clipboard?.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? 'اتنسخ ✓' : 'نسخ الكود'}
        </button>
        <a className="button" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
          مشاركة على واتساب
        </a>
        <button
          className="danger"
          onClick={async () => {
            if (!confirm('الكود القديم هيبطل يشتغل. متابعة؟')) return;
            await supabase!.rpc('regenerate_join_code', { p_building: buildingId });
            setV(v + 1);
          }}
        >
          تغيير الكود
        </button>
      </div>
    </div>
  );
}

export function Settings() {
  const isAdmin = useIsAdmin();
  return (
    <section>
      <header className="page-head">
        <h1>الأعضاء والكود</h1>
      </header>
      {!isAdmin && <p className="muted">الإعدادات متاحة لمدير الاتحاد فقط.</p>}
      <AdminOnly>
        {api.mode === 'supabase' ? (
          <>
            <JoinCode />
            <Members />
          </>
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
