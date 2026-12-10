import { useState, type FormEvent } from 'react';
import { AdminOnly } from '../components/Can';
import { api, invalidate, useQuery } from '../data';
import { supabase } from '../data/supabase';
import { resetData } from '../seed';
import { exportJsonBackup, importJsonBackup } from '../services/export';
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
  const [msg, setMsg] = useState('');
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
      <h3 style={{ marginTop: 0 }}>الأعضاء</h3>
      <p className="muted">لكل عمارة مديران اثنان كحد أقصى. يمكنك تعديل دور أي عضو من هنا.</p>
      {msg && <p className="error">{msg}</p>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>الاسم</th>
              <th className="num">الشقة</th>
              <th>الصفة</th>
              <th>الدور</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.user_id}>
                <td>{m.profiles?.name || '—'}</td>
                <td className="num">{m.unit_number ?? '—'}</td>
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
    </div>
  );
}

interface Invite {
  code: string;
  name: string;
  unit_number: string | null;
  occupant_type: OccupantType | null;
  role: Role;
  used_at: string | null;
}

function Invites() {
  const buildingId = useSession((s) => s.buildingId);
  const buildingName = useSession((s) => s.buildings.find((b) => b.id === s.buildingId)?.name ?? '');
  const [v, setV] = useState(0);
  const [form, setForm] = useState({ name: '', unit: '', occupant: 'resident' as OccupantType, role: 'Resident' as Role });
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState('');
  const invites = useQuery(
    async () => {
      const { data } = await supabase!
        .from('invites')
        .select('code, name, unit_number, occupant_type, role, used_at')
        .eq('building_id', buildingId)
        .order('created_at', { ascending: false });
      return (data ?? []) as Invite[];
    },
    [buildingId, v],
    [],
  );
  const link = (code: string) => `${location.origin}/login?code=${code}`;
  const share = (i: Invite) =>
    `أهلاً ${i.name}، هذا كود دخولك لتطبيق اتحاد الشاغلين لعمارة «${buildingName}»: ${i.code}\nافتح الرابط وأنشئ حسابك (الكود يُستخدم مرة واحدة): ${link(i.code)}`;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    const needsUnit = form.role !== 'Contractor';
    const { error } = await supabase!.from('invites').insert({
      building_id: buildingId,
      name: form.name.trim(),
      unit_number: needsUnit ? form.unit.trim() || null : null,
      occupant_type: needsUnit && form.role === 'Resident' ? form.occupant : null,
      role: form.role,
    });
    if (error) return setMsg(error.message);
    setForm({ ...form, name: '', unit: '' });
    setV(v + 1);
  }
  async function remove(code: string) {
    if (!confirm('إلغاء هذا الكود؟')) return;
    await supabase!.from('invites').delete().eq('code', code);
    setV(v + 1);
  }

  return (
    <div className="panel inline">
      <h3 style={{ marginTop: 0 }}>تسجيل ساكن جديد (كود دعوة)</h3>
      <p className="muted">
        التسجيل يتم عن طريق الإدارة فقط. اكتب بيانات الساكن ليصدر له كود شخصي يُستخدم مرة واحدة ويمكن إرساله عبر واتساب.
      </p>
      <form className="grid4" onSubmit={submit}>
        <label>
          اسم الساكن
          <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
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
        {form.role !== 'Contractor' && (
          <label>
            رقم الشقة
            <input required={form.role === 'Resident'} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
          </label>
        )}
        {form.role === 'Resident' && (
          <label>
            الصفة
            <select value={form.occupant} onChange={(e) => setForm({ ...form, occupant: e.target.value as OccupantType })}>
              {(Object.keys(OCCUPANT_LABEL) as OccupantType[]).map((k) => (
                <option key={k} value={k}>
                  {OCCUPANT_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="primary">إنشاء كود</button>
      </form>
      {msg && <p className="error">{msg}</p>}
      {invites.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الاسم</th>
                <th className="num">الشقة</th>
                <th>الصفة / الدور</th>
                <th>الكود</th>
                <th>الحالة</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {invites.map((i) => (
                <tr key={i.code}>
                  <td>{i.name || '—'}</td>
                  <td className="num">{i.unit_number ?? '—'}</td>
                  <td>{i.occupant_type ? OCCUPANT_LABEL[i.occupant_type] : ROLE_LABEL[i.role]}</td>
                  <td dir="ltr" className="mono">
                    {i.code}
                  </td>
                  <td>{i.used_at ? <span className="tag Paid">تم الاستخدام</span> : <span className="tag Unpaid">بانتظار التفعيل</span>}</td>
                  <td className="actions">
                    {!i.used_at && (
                      <>
                        <button
                          className="link"
                          onClick={async () => {
                            await navigator.clipboard?.writeText(share(i));
                            setCopied(i.code);
                            setTimeout(() => setCopied(''), 1500);
                          }}
                        >
                          {copied === i.code ? 'تم النسخ ✓' : 'نسخ'}
                        </button>
                        <a className="wa-btn" href={`https://wa.me/?text=${encodeURIComponent(share(i))}`} target="_blank" rel="noreferrer">
                          واتساب
                        </a>
                        <button className="link danger" onClick={() => remove(i.code)}>
                          إلغاء
                        </button>
                      </>
                    )}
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

export function Settings() {
  const isAdmin = useIsAdmin();
  const [restoreMsg, setRestoreMsg] = useState('');
  const [restoreErr, setRestoreErr] = useState('');

  async function onRestoreFile(file?: File) {
    if (!file) return;
    setRestoreMsg('');
    setRestoreErr('');
    try {
      const res = await importJsonBackup(file);
      invalidate();
      setRestoreMsg(`تمت استعادة ${res.transactions} معاملة و${res.units} شقة بنجاح.`);
    } catch (err) {
      setRestoreErr(err instanceof Error ? err.message : 'تعذّر استيراد الملف');
    }
  }

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>الأعضاء والكود والنسخ الاحتياطي</h1>
          <p className="page-head-sub">
            {api.mode === 'supabase' ? 'إدارة دعوات السكان وأدوار الأعضاء' : 'إدارة النسخ الاحتياطي وإعادة ضبط البيانات المحلية'}
          </p>
        </div>
      </header>
      {!isAdmin && <p className="muted">الإعدادات متاحة لمدير الاتحاد فقط.</p>}
      <AdminOnly>
        {api.mode === 'supabase' ? (
          <>
            <Invites />
            <Members />
          </>
        ) : (
          <div className="two-col even">
            <div className="panel">
              <h3 style={{ marginTop: 0 }}>النسخة الاحتياطية (JSON)</h3>
              <p className="muted">
                البيانات محفوظة في متصفحك بالوضع المحلي. يمكنك تنزيل نسخة كاملة أو استعادة نسخة سابقة في أي وقت.
              </p>
              <div className="actions" style={{ marginTop: '1rem' }}>
                <button type="button" className="primary" onClick={exportJsonBackup}>
                  تنزيل نسخة JSON
                </button>
                <label style={{ width: 'auto', margin: 0 }}>
                  <input
                    type="file"
                    accept="application/json,.json"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      onRestoreFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <span
                    role="button"
                    tabIndex={0}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      minHeight: 40,
                      padding: '0.45rem 1rem',
                      border: '1px solid var(--line-strong)',
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
                      fontWeight: 600,
                      fontSize: '0.9rem',
                      color: 'var(--ink)',
                      background: 'var(--panel)',
                    }}
                  >
                    استعادة نسخة JSON
                  </span>
                </label>
              </div>
              {restoreMsg && <p className="ok" style={{ marginTop: '0.75rem' }}>{restoreMsg}</p>}
              {restoreErr && <p className="error" style={{ marginTop: '0.75rem' }}>{restoreErr}</p>}
            </div>
            <div className="panel">
              <h3 style={{ marginTop: 0 }}>إعادة ضبط البيانات التجريبية</h3>
              <p className="muted">يحذف كل المعاملات والمرفقات المسجلة في هذا المتصفح ويعيد بيانات العمارة الافتراضية.</p>
              <div className="actions" style={{ marginTop: '1rem' }}>
                <button
                  type="button"
                  className="danger"
                  onClick={async () => {
                    if (confirm('سيتم حذف كل البيانات في هذا المتصفح. متابعة؟')) {
                      await resetData();
                      location.reload();
                    }
                  }}
                >
                  إعادة ضبط البيانات
                </button>
              </div>
            </div>
          </div>
        )}
      </AdminOnly>
    </section>
  );
}
