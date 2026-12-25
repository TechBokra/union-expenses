import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AdminOnly } from '../components/Can';
import { UnionPapers } from '../components/UnionPapers';
import { api, useQuery } from '../data';
import { useBuilding, useOccupants } from '../hooks';
import { buildingUrl } from '../services/compounds';
import { supabase } from '../data/supabase';
import { linkOrigin } from '../demo/mode';
import {
  addBoardMember,
  deleteBoardMember,
  updateBoardMemberTitle,
  useAppLang,
  useBuildingOps,
} from '../services/unionOps';
import { useCanInspectAll, useIsAdmin, useSession } from '../store/session';
import { localDate } from '../lib/today';
import {
  BOARD_TITLE_LABEL,
  OCCUPANT_LABEL,
  ROLE_LABEL,
  type BoardTitle,
  type OccupantType,
  type Role,
} from '../types';
import { errorText } from '../lib/errors';

/** Service providers join from their own page, where their jobs and money are. */
const MEMBER_ROLES: Role[] = ['UnionAdmin', 'Resident'];

interface Member {
  user_id: string;
  role: Role;
  membership_units: { unit_number: string; occupant_type: OccupantType | null }[];
  is_auditor: boolean;
  profiles: { name: string } | null;
}

/** A member's units: more than one is allowed. Admins add and remove them here. */
function UnitsCell({ m, buildingId, canEdit, onChange, onError }: { m: Member; buildingId: string; canEdit: boolean; onChange: () => void; onError: (msg: string) => void }) {
  const [adding, setAdding] = useState(false);
  const [unit, setUnit] = useState('');
  const [occupant, setOccupant] = useState<OccupantType>('owner');
  const name = m.profiles?.name || 'العضو';
  const units = [...m.membership_units].sort((a, b) => a.unit_number.localeCompare(b.unit_number, 'en', { numeric: true }));

  async function add(e: FormEvent) {
    e.preventDefault();
    const n = unit.trim();
    if (!n) return;
    const { error } = await supabase!
      .from('membership_units')
      .insert({ user_id: m.user_id, building_id: buildingId, unit_number: n, occupant_type: occupant });
    if (error) return onError(error.message.includes('duplicate') ? `وحدة ${n} مضافة لـ ${name} قبل كده` : error.message);
    setUnit('');
    setAdding(false);
    onChange();
  }
  async function remove(n: string) {
    if (!confirm(`فصل وحدة ${n} عن ${name}؟ حسابات الوحدة مش هتتأثر.`)) return;
    const { error } = await supabase!
      .from('membership_units')
      .delete()
      .eq('user_id', m.user_id)
      .eq('building_id', buildingId)
      .eq('unit_number', n);
    if (error) return onError(error.message);
    onChange();
  }

  return (
    <>
      {units.map((u) => (
        <div key={u.unit_number} style={{ whiteSpace: 'nowrap' }}>
          <span className="num">{u.unit_number}</span>
          {u.occupant_type && <small className="muted"> · {OCCUPANT_LABEL[u.occupant_type]}</small>}
          {canEdit && (
            <button type="button" className="link danger" aria-label={`فصل وحدة ${u.unit_number} عن ${name}`} onClick={() => remove(u.unit_number)}>
              ×
            </button>
          )}
        </div>
      ))}
      {!units.length && !adding && '—'}
      {canEdit &&
        (adding ? (
          <form onSubmit={add} style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
            <input required autoFocus aria-label="رقم الوحدة" placeholder="رقم" style={{ width: '4.5rem' }} value={unit} onChange={(e) => setUnit(e.target.value)} />
            <select aria-label="الصفة" value={occupant} onChange={(e) => setOccupant(e.target.value as OccupantType)}>
              {(Object.keys(OCCUPANT_LABEL) as OccupantType[]).map((k) => (
                <option key={k} value={k}>
                  {OCCUPANT_LABEL[k]}
                </option>
              ))}
            </select>
            <button className="primary">إضافة</button>
            <button type="button" className="link" onClick={() => setAdding(false)}>
              إلغاء
            </button>
          </form>
        ) : (
          <div>
            <button type="button" className="link small" onClick={() => setAdding(true)}>
              + وحدة
            </button>
          </div>
        ))}
    </>
  );
}

function Members() {
  const { buildingId, userId, role: myRole } = useSession();
  const iAmAdmin = myRole === 'UnionAdmin';
  const [v, setV] = useState(0);
  const members = useQuery(
    async () => {
      const { data } = await supabase!
        .from('memberships')
        .select('user_id, role, is_auditor, profiles(name), membership_units(unit_number, occupant_type)')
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
  async function toggleAuditor(m: Member, on: boolean) {
    setMsg('');
    const { error } = await supabase!.from('memberships').update({ is_auditor: on }).eq('building_id', buildingId).eq('user_id', m.user_id);
    if (error) setMsg(error.message.includes('3') ? 'الحد الأقصى 3 مراجعين حسابات للعمارة' : error.message);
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
      <h3 style={{ marginTop: 0 }}>الأعضاء المسجّلون</h3>
      <p className="muted">
        لكل عمارة مديران اثنان كحد أقصى. «مراجع الحسابات» عضو يشوف كل الحسابات والسجل للاطلاع فقط (3 مراجعين كحد أقصى). لو حد عنده أكتر من
        وحدة، ضيفهم كلهم لنفس الاسم من «+ وحدة» من غير كود جديد.
      </p>
      {msg && <p className="error">{msg}</p>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>الاسم</th>
              <th>الوحدات والصفة</th>
              <th>الدور</th>
              <th>مراجع حسابات</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.user_id}>
                <td>{m.profiles?.name || '—'}</td>
                <td>
                  {m.role === 'Contractor' ? (
                    '—'
                  ) : (
                    <UnitsCell m={m} buildingId={buildingId} canEdit={iAmAdmin} onError={setMsg} onChange={() => { setMsg(''); setV(v + 1); }} />
                  )}
                </td>
                <td>
                  {m.user_id === userId || !iAmAdmin || m.role === 'Contractor' ? (
                    ROLE_LABEL[m.role]
                  ) : (
                    <select value={m.role} onChange={(e) => changeRole(m, e.target.value as Role)}>
                      {MEMBER_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </option>
                      ))}
                    </select>
                  )}
                </td>
                <td>
                  {m.role === 'UnionAdmin' || m.role === 'Contractor' ? (
                    '—'
                  ) : (
                    <input
                      type="checkbox"
                      aria-label="مراجع حسابات"
                      checked={m.is_auditor}
                      disabled={!iAmAdmin}
                      onChange={(e) => toggleAuditor(m, e.target.checked)}
                    />
                  )}
                </td>
                <td>
                  {iAmAdmin && m.user_id !== userId && (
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
  expires_at: string;
}

const expired = (i: Invite) => !i.used_at && new Date(i.expires_at) < new Date();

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
        .select('code, name, unit_number, occupant_type, role, used_at, expires_at')
        .eq('building_id', buildingId)
        .order('created_at', { ascending: false });
      return (data ?? []) as Invite[];
    },
    [buildingId, v],
    [],
  );
  const linkCode = useBuilding()?.linkCode;
  const link = (code: string) => (linkCode ? buildingUrl(linkCode, code) : `${linkOrigin(location.origin)}/login?code=${code}`);
  const share = (i: Invite) =>
    `أهلاً ${i.name}، هذا كود دخولك لتطبيق اتحاد الشاغلين لعمارة «${buildingName}»: ${i.code}\nافتح الرابط وأنشئ حسابك، أو ادخل بحسابك لو عندك حساب (الكود لمرة واحدة وشغال 30 يوم): ${link(i.code)}`;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    const { error } = await supabase!.from('invites').insert({
      building_id: buildingId,
      name: form.name.trim(),
      unit_number: form.unit.trim() || null,
      occupant_type: form.role === 'Resident' ? form.occupant : null,
      role: form.role,
    });
    if (error) return setMsg(error.message);
    setForm({ ...form, name: '', unit: '' });
    setV(v + 1);
  }
  async function remove(code: string) {
    if (!confirm('إلغاء هذا الكود؟')) return;
    setMsg('');
    const { error } = await supabase!.from('invites').delete().eq('code', code);
    if (error) setMsg(`الكود لسه شغال، ما اتلغاش: ${error.message}`);
    setV(v + 1);
  }

  return (
    <div className="panel inline">
      <h3 style={{ marginTop: 0 }}>تسجيل مالك أو مستأجر جديد (كود دعوة للوحدة)</h3>
      <p className="muted">
        الوحدة بتبقى مع المالك أو مع المستأجر. لما مستأجر يدخل بالكود، الوحدة بتتحول لـ«مع مستأجر» لوحدها: الاشتراك الشهري عليه، ومساهمة المالك تفضل على صاحبها. ابعت الكود على واتساب، وهو لمرة واحدة وشغال 30 يوم. كود شركة
        الصيانة أو فرد النضافة أو الأمن من <Link to="/maintenance?t=providers">مقدمي الخدمة</Link>.
      </p>
      <form className="grid4" onSubmit={submit}>
        <label>
          الاسم
          <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label>
          الدور
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
            {MEMBER_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <label>
          رقم الوحدة
          <input required={form.role === 'Resident'} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
        </label>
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
                <th className="num">الوحدة</th>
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
                  <td>{i.used_at ? <span className="tag Paid">تم الاستخدام</span> : expired(i) ? <span className="tag muted">انتهى</span> : <span className="tag Unpaid">بانتظار التفعيل</span>}</td>
                  <td className="actions">
                    {!i.used_at && (
                      <>
                        {!expired(i) && (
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
                          </>
                        )}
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

function BoardStructure() {
  const { buildingId, name: actorName } = useSession();
  const isAdmin = useIsAdmin();
  const ops = useBuildingOps(buildingId);
  const [form, setForm] = useState<{ name: string; title: BoardTitle; unitNumber: string; phone: string }>({
    name: '',
    title: 'board_member',
    unitNumber: '',
    phone: '',
  });
  const [err, setErr] = useState('');

  const auditorsCount = ops.boardMembers.filter((m) => m.title === 'auditor').length;

  function submit(e: FormEvent) {
    e.preventDefault();
    setErr('');
    if (!form.name.trim()) return;
    try {
      addBoardMember(
        buildingId,
        {
          name: form.name.trim(),
          title: form.title,
          unitNumber: form.unitNumber.trim() || undefined,
          phone: form.phone.trim() || undefined,
          sinceDate: localDate(),
        },
        { name: actorName || 'مدير الاتحاد', role: 'مدير الاتحاد' },
      );
      setForm({ name: '', title: 'board_member', unitNumber: '', phone: '' });
    } catch (e) {
      setErr(errorText(e, 'تعذّر الإضافة'));
    }
  }

  return (
    <div className="panel inline">
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <h3 style={{ margin: 0 }}>هيكل مجلس الإدارة ومراجعو الحسابات</h3>
          <p className="muted small" style={{ margin: '0.2rem 0 0' }}>
            تحديد رئيس الاتحاد ونائبه وأمين الصندوق وأعضاء المجلس، مع تعيين حتى 3 مراجعي حسابات ({auditorsCount}/3) للاطلاع على التقارير دون تعديل.
          </p>
        </div>
      </div>

      <AdminOnly>
        <form className="grid4" onSubmit={submit} style={{ marginTop: '0.9rem' }}>
          <label>
            الاسم
            <input required placeholder="الاسم الكامل" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label>
            المنصب / اللقب
            <select value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value as BoardTitle })}>
              {(Object.keys(BOARD_TITLE_LABEL) as BoardTitle[]).map((k) => (
                <option key={k} value={k}>
                  {BOARD_TITLE_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            رقم الوحدة
            <input placeholder="مثال: 5" value={form.unitNumber} onChange={(e) => setForm({ ...form, unitNumber: e.target.value })} />
          </label>
          <label>
            رقم الهاتف
            <input dir="ltr" placeholder="01xxxxxxxxx" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </label>
          <button type="submit" className="primary">
            إضافة للمجلس
          </button>
        </form>
      </AdminOnly>
      {err && <p className="error">{err}</p>}

      {ops.boardMembers.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الاسم</th>
                <th>المنصب / الصلاحية</th>
                <th className="num">الوحدة</th>
                <th>الهاتف</th>
                {isAdmin && <th></th>}
              </tr>
            </thead>
            <tbody>
              {ops.boardMembers.map((m) => (
                <tr key={m.id}>
                  <td>
                    <strong>{m.name}</strong>
                  </td>
                  <td>
                    {isAdmin ? (
                      <select
                        value={m.title}
                        onChange={(e) => {
                          setErr('');
                          try {
                            updateBoardMemberTitle(buildingId, m.id, e.target.value as BoardTitle);
                          } catch (ex) {
                            setErr(errorText(ex, 'تعذّر التعديل'));
                          }
                        }}
                      >
                        {(Object.keys(BOARD_TITLE_LABEL) as BoardTitle[]).map((k) => (
                          <option key={k} value={k}>
                            {BOARD_TITLE_LABEL[k]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      BOARD_TITLE_LABEL[m.title]
                    )}
                  </td>
                  <td className="num">{m.unitNumber ?? '—'}</td>
                  <td dir="ltr" style={{ textAlign: 'right' }}>
                    {m.phone || '—'}
                  </td>
                  {isAdmin && (
                    <td>
                      <button type="button" className="link danger" onClick={() => deleteBoardMember(buildingId, m.id)}>
                        إزالة
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted small">لم يُسجَّل أعضاء مجلس إدارة بعد.</p>
      )}
    </div>
  );
}

/** The demo has no accounts, so its people are listed without the buttons that change them. */
function DemoMembers() {
  const people = useOccupants();
  return (
    <div className="panel inline">
      <h3 style={{ marginTop: 0 }}>السكان ({people.length})</h3>
      <p className="muted">في عمارتك هتبعت من هنا كود دعوة لكل ساكن، وتضيف مدير تاني أو مراجع حسابات.</p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>الاسم</th>
              <th>الوحدة</th>
              <th>الصفة</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.unit}>
                <td>{p.name}</td>
                <td className="num">{p.unit}</td>
                <td>{p.type ? OCCUPANT_LABEL[p.type] : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Settings() {
  const isAdmin = useIsAdmin();
  const canInspect = useCanInspectAll();
  const [lang, setLang] = useAppLang();

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>المجلس والإعدادات</h1>
          <p className="page-head-sub">
            هيكل مجلس الإدارة والمراجعين ودعوات السكان
          </p>
        </div>
        <div className="tabs" role="group" aria-label="لغة القوائم">
          <button type="button" className={lang === 'ar' ? 'active' : ''} onClick={() => setLang('ar')}>
            العربية
          </button>
          <button type="button" className={lang === 'en' ? 'active' : ''} onClick={() => setLang('en')}>
            English (Labels)
          </button>
        </div>
      </header>
      {!canInspect && <p className="muted">الإعدادات متاحة لمدير الاتحاد أو مراجع الحسابات فقط.</p>}

      {canInspect && <UnionPapers />}
      {canInspect && <BoardStructure />}

      <AdminOnly>
        {api.mode === 'supabase' ? (
          <>
            <Invites />
            <Members />
          </>
        ) : (
          <DemoMembers />
        )}
      </AdminOnly>
      {!isAdmin && canInspect && (
        <p className="muted small">أنت في وضع «مراجع الحسابات» — يمكنك الاطلاع على كافة البيانات المالية والتقارير وسجل الأحداث دون تعديل.</p>
      )}
    </section>
  );
}
