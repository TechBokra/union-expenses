import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AccountRequests } from '../components/AccountRequests';
import { AreaPicker } from '../components/AreaPicker';
import { refreshMemberships } from '../components/AuthGate';
import { api, invalidate, useQuery } from '../data';
import { supabase } from '../data/supabase';
import { appUrl, isDemo } from '../demo/mode';
import { localDate } from '../lib/today';
import {
  addExpense,
  attachBuilding,
  bookCharge,
  buildingCharges,
  buildingUrl,
  compoundBuildings,
  compoundJoinCode,
  createBuilding,
  createCompound,
  deleteCompound,
  deleteExpense,
  deleteService,
  detachBuilding,
  listCharges,
  inviteUrl,
  listCompoundAdmins,
  newCompoundInvite,
  listCompounds,
  listExpenses,
  listServices,
  removeCompoundAdmin,
  saveService,
  setChargePaid,
  updateCompound,
  type Compound as CompoundInfo,
  type CompoundBuilding,
  type CompoundService,
} from '../services/compounds';
import { money } from '../services/export';
import { SPLIT_LABEL, splitShares, type SplitMode } from '../services/split';
import { appendAuditLog } from '../services/unionOps';
import { useSession } from '../store/session';
import type { CategoryKey } from '../types';
import { errorText } from '../lib/errors';
import { ask } from '../services/ask';
import { DateInput } from '../components/DateInput';

/** Runs an action, refreshes the page's data and keeps the error text to show. */
function useAction() {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(work: () => Promise<unknown>): Promise<boolean> {
    setMsg('');
    setBusy(true);
    try {
      await work();
      return true;
    } catch (e) {
      setMsg(errorText(e));
      return false;
    } finally {
      setBusy(false);
      invalidate();
    }
  }
  return { msg, busy, run };
}

function CopyButton({ text, children }: { text: string; children: ReactNode }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard?.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? 'تم النسخ ✓' : children}
    </button>
  );
}

/** Compounds: a group of buildings with its own services and expenses, apart from each building's accounts. */
export function Compound() {
  const compounds = useQuery<CompoundInfo[] | null>(listCompounds, [], null);
  const active = useSession((s) => (s.buildings.some((b) => b.id === s.buildingId) ? s.buildingId : ''));
  const inBuilding = useQuery(
    async () => (active ? ((await api.getBuilding(active))?.compoundId ?? '') : ''),
    [active],
    '',
  );
  const [picked, setPicked] = useState('');
  const [creating, setCreating] = useState(false);

  if (!compounds) return <p className="center">جارٍ التحميل...</p>;
  const current = compounds.find((c) => c.id === picked) ?? compounds.find((c) => c.id === inBuilding) ?? compounds[0];

  return (
    <section>
      {!current || creating ? (
        <>
          <header className="page-head">
            <div>
              <h1>الكمبوند</h1>
              <p className="page-head-sub">خدمات ومصروفات مشتركة بين كذا عمارة، بعيد عن حسابات كل عمارة</p>
            </div>
          </header>
          <CreateCompound
            onDone={(id) => {
              setPicked(id);
              setCreating(false);
            }}
            onCancel={current ? () => setCreating(false) : undefined}
          />
        </>
      ) : (
        <>
          {(compounds.length > 1 || current.is_admin) && (
            <div className="actions no-print" style={{ marginBottom: '0.75rem' }}>
              {compounds.length > 1 &&
                compounds.map((c) => (
                  <button key={c.id} type="button" className={c.id === current.id ? 'primary' : ''} onClick={() => setPicked(c.id)}>
                    {c.name}
                  </button>
                ))}
              {current.is_admin && !isDemo && (
                <button type="button" className="link" onClick={() => setCreating(true)}>
                  + كمبوند تاني
                </button>
              )}
            </div>
          )}
          <CompoundView key={current.id} c={current} />
        </>
      )}
    </section>
  );
}

/** Someone who manages a compound but isn't in any building yet: only this page, without the building menus. */
export function CompoundOnly() {
  return (
    <main style={{ maxWidth: 1100, margin: '0 auto', padding: '1.25rem' }}>
      <div className="actions" style={{ justifyContent: 'space-between', marginBottom: '1rem' }}>
        <strong>اتحاد الشاغلين</strong>
        <div className="actions">
          <Link to="/account">حسابي</Link>
          <AccountRequests />
          <button type="button" className="link" onClick={() => supabase!.auth.signOut()}>
            تسجيل الخروج
          </button>
        </div>
      </div>
      <Compound />
    </main>
  );
}

function CreateCompound({ onDone, onCancel }: { onDone: (id: string) => void; onCancel?: () => void }) {
  const [form, setForm] = useState({ name: '', area: '', address: '', contact: '' });
  const { msg, busy, run } = useAction();
  return (
    <form
      className="panel inline"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const id = await createCompound(form);
          await refreshMemberships();
          onDone(id);
        });
      }}
    >
      <h3 style={{ marginTop: 0 }}>تسجيل كمبوند</h3>
      <p className="muted">بعد التسجيل هتضيف عماراته وخدماته. العمارات اللي ليها مدير تاني بينضم مديرها بكود الكمبوند.</p>
      <div className="grid4">
        <label>
          اسم الكمبوند
          <input required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <AreaPicker value={form.area} onChange={(area) => setForm({ ...form, area })} />
        <label>
          العنوان
          <input maxLength={300} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
        </label>
        <label>
          رقم إدارة الكمبوند
          <input maxLength={120} dir="ltr" value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
        </label>
      </div>
      {msg && <p className="error">{msg}</p>}
      <div className="actions">
        <button className="primary" disabled={busy}>
          تسجيل الكمبوند وأكون مديره
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            إلغاء
          </button>
        )}
      </div>
    </form>
  );
}

type Tab = 'services' | 'expenses' | 'buildings' | 'settings';

function CompoundView({ c }: { c: CompoundInfo }) {
  const [tab, setTab] = useState<Tab>('services');
  const [draftService, setDraftService] = useState('');
  const buildings = useQuery(() => compoundBuildings(c.id), [c.id], [] as CompoundBuilding[]);
  const services = useQuery(() => listServices(c.id), [c.id], [] as CompoundService[]);
  const units = buildings.reduce((a, b) => a + b.unit_count, 0);
  const monthly = services.filter((s) => s.active).reduce((a, s) => a + s.monthly_cost, 0);
  const due = buildings.reduce((a, b) => a + (b.charged ?? 0) - (b.paid ?? 0), 0);
  const tabs: [Tab, string][] = [
    ['services', 'الخدمات'],
    ['expenses', c.is_admin ? 'المصروفات' : 'نصيب عمارتي'],
    ['buildings', 'العمارات'],
    ...(c.is_admin ? ([['settings', 'الإعدادات']] as [Tab, string][]) : []),
  ];

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{c.name}</h1>
          <p className="page-head-sub">{[c.area, c.address, c.contact].filter(Boolean).join(' · ') || 'كمبوند'}</p>
        </div>
      </header>
      <div className="cards" style={{ marginBottom: '1.25rem' }}>
        <div className="card">
          <span>العمارات</span>
          <strong className="num">{buildings.length}</strong>
        </div>
        <div className="card">
          <span>الوحدات</span>
          <strong className="num">{units}</strong>
        </div>
        <div className="card">
          <span>تكلفة الخدمات في الشهر</span>
          <strong className="num">{money(monthly)}</strong>
        </div>
        {c.is_admin && (
          <div className={`card ${due > 0 ? 'bad' : ''}`}>
            <span>لسه على العمارات</span>
            <strong className="num">{money(due)}</strong>
          </div>
        )}
      </div>
      <div className="tabs" style={{ marginBottom: '1rem', overflowX: 'auto' }}>
        {tabs.map(([k, label]) => (
          <button key={k} type="button" className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'services' && (
        <Services
          c={c}
          services={services}
          onRecord={(id) => {
            setDraftService(id);
            setTab('expenses');
          }}
        />
      )}
      {tab === 'expenses' && (
        <>
          {c.is_admin && <Expenses c={c} services={services} buildings={buildings} initialService={draftService} />}
          <MyShares c={c} buildings={buildings} />
        </>
      )}
      {tab === 'buildings' && <Buildings c={c} buildings={buildings} />}
      {tab === 'settings' && c.is_admin && <CompoundSettings c={c} />}
    </>
  );
}

const EMPTY_SERVICE = { name: '', provider: '', phone: '', monthly_cost: 0, notes: '', active: true };

function Services({ c, services, onRecord }: { c: CompoundInfo; services: CompoundService[]; onRecord: (id: string) => void }) {
  const [form, setForm] = useState<(Omit<CompoundService, 'id'> & { id?: string }) | null>(null);
  const { msg, busy, run } = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (form && (await run(() => saveService(c.id, form)))) setForm(null);
  }

  return (
    <>
      {c.is_admin && !form && (
        <div className="actions" style={{ marginBottom: '1rem' }}>
          <button type="button" className="primary" onClick={() => setForm(EMPTY_SERVICE)}>
            + إضافة خدمة
          </button>
        </div>
      )}
      {form && (
        <form className="panel inline" onSubmit={submit}>
          <h3 style={{ marginTop: 0 }}>{form.id ? 'تعديل الخدمة' : 'خدمة جديدة للكمبوند'}</h3>
          <div className="grid4">
            <label>
              اسم الخدمة
              <input required maxLength={120} list="compound-services" placeholder="مثال: أمن وحراسة" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <datalist id="compound-services">
                {['أمن وحراسة', 'جناين ومساحات خضراء', 'بوابات وكاميرات', 'إنارة الشوارع', 'نظافة الكمبوند', 'حمام سباحة', 'نادي وملاعب'].map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </label>
            <label>
              التكلفة في الشهر (ج.م)
              <input type="number" min={0} step="0.01" value={form.monthly_cost || ''} placeholder="0" onChange={(e) => setForm({ ...form, monthly_cost: Number(e.target.value) })} />
            </label>
            <label>
              الشركة أو المسؤول
              <input maxLength={120} value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} />
            </label>
            <label>
              التليفون
              <input maxLength={40} dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </label>
            <label>
              ملاحظات
              <input maxLength={1000} placeholder="مثال: 24 ساعة" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </label>
            <label>
              الحالة
              <select value={form.active ? '1' : ''} onChange={(e) => setForm({ ...form, active: !!e.target.value })}>
                <option value="1">شغالة</option>
                <option value="">متوقفة</option>
              </select>
            </label>
          </div>
          <div className="actions">
            <button className="primary" disabled={busy}>
              حفظ
            </button>
            <button type="button" onClick={() => setForm(null)}>
              إلغاء
            </button>
          </div>
        </form>
      )}
      {msg && <p className="error">{msg}</p>}
      {services.length ? (
        <div className="portfolio-grid">
          {services.map((s) => (
            <div key={s.id} className="portfolio-card">
              <h3>
                {s.name} {!s.active && <span className="tag Unpaid">متوقفة</span>}
              </h3>
              {s.monthly_cost > 0 && (
                <div className="row">
                  <span>في الشهر</span>
                  <strong className="num">{money(s.monthly_cost)}</strong>
                </div>
              )}
              {s.provider && (
                <div className="row">
                  <span>المسؤول</span>
                  <span>{s.provider}</span>
                </div>
              )}
              {s.phone && (
                <div className="row">
                  <span>التليفون</span>
                  <a dir="ltr" href={`tel:${s.phone}`}>
                    {s.phone}
                  </a>
                </div>
              )}
              {s.notes && <p className="muted small">{s.notes}</p>}
              {c.is_admin && (
                <div className="actions">
                  <button type="button" onClick={() => onRecord(s.id)}>
                    تسجيل مصروف
                  </button>
                  <button type="button" className="link" onClick={() => setForm(s)}>
                    تعديل
                  </button>
                  <button
                    type="button"
                    className="link danger"
                    onClick={() => ask(`حذف خدمة «${s.name}»؟ المصروفات المسجلة عليها بتفضل موجودة.`, () => run(() => deleteService(s.id)))}
                  >
                    حذف
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <p>{c.is_admin ? 'ضيف أول خدمة للكمبوند، زي الأمن أو الجناين أو البوابات.' : 'إدارة الكمبوند لسه مضافتش خدمات.'}</p>
        </div>
      )}
    </>
  );
}

function Expenses({ c, services, buildings, initialService }: { c: CompoundInfo; services: CompoundService[]; buildings: CompoundBuilding[]; initialService: string }) {
  const describe = (id: string) => {
    const s = services.find((x) => x.id === id);
    return s ? { service: id, description: `${s.name} عن شهر ${localDate().slice(0, 7)}`, amount: s.monthly_cost } : { service: '', description: '', amount: 0 };
  };
  const [form, setForm] = useState(() => ({ ...describe(initialService), date: localDate(), split: c.default_split as SplitMode }));
  const [sent, setSent] = useState('');
  const { msg, busy, run } = useAction();
  const expenses = useQuery(() => listExpenses(c.id), [c.id], []);
  const charges = useQuery(() => listCharges(c.id), [c.id], []);
  const shares = splitShares(form.amount, buildings.map((b) => b.unit_count), form.split);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSent('');
    if (await run(() => addExpense(c.id, form))) {
      setSent(`اتسجل المصروف واتوزع على ${buildings.length} عمارة، ووصل إشعار لكل عمارة بنصيبها.`);
      setForm({ ...form, ...describe('') });
    }
  }

  return (
    <>
      <form className="panel inline" onSubmit={submit}>
        <h3 style={{ marginTop: 0 }}>تسجيل مصروف للكمبوند</h3>
        <div className="grid4">
          <label>
            الخدمة
            <select value={form.service} onChange={(e) => setForm({ ...form, ...describe(e.target.value) })}>
              <option value="">مصروف عام</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            البيان
            <input required maxLength={300} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
          <label>
            المبلغ (ج.م)
            <input required type="number" min="0.01" step="0.01" value={form.amount || ''} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} />
          </label>
          <label>
            التاريخ
            <DateInput required value={form.date} onChange={(v) => setForm({ ...form, date: v })} />
          </label>
          <label>
            التوزيع على العمارات
            <select value={form.split} onChange={(e) => setForm({ ...form, split: e.target.value as SplitMode })}>
              {(Object.keys(SPLIT_LABEL) as SplitMode[]).map((k) => (
                <option key={k} value={k}>
                  {SPLIT_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
        </div>
        {!buildings.length && <p className="warn-text">ضيف عمارة واحدة على الأقل من تبويب «العمارات» قبل تسجيل المصروفات.</p>}
        {form.amount > 0 && buildings.length > 0 && (
          <p className="small muted">
            نصيب كل عمارة:{' '}
            {buildings.map((b, i) => (
              <span key={b.id}>
                {i > 0 && ' · '}
                {b.name} <strong className="num">{money(shares[i])}</strong>
              </span>
            ))}
          </p>
        )}
        {msg && <p className="error">{msg}</p>}
        {sent && <p className="ok">{sent}</p>}
        <button className="primary" disabled={busy || !buildings.length}>
          تسجيل وتوزيع
        </button>
      </form>

      <h3>مصروفات الكمبوند</h3>
      {expenses.map((x) => {
        const rows = charges.filter((r) => r.expense_id === x.id);
        return (
          <div key={x.id} className="panel inline">
            <div className="section-head" style={{ margin: '0 0 0.5rem' }}>
              <div>
                <strong>{x.description}</strong>
                <p className="small muted" style={{ margin: 0 }}>
                  <span className="num">{x.date}</span> · {SPLIT_LABEL[x.split]}
                </p>
              </div>
              <div className="actions">
                <strong className="num">{money(x.amount)}</strong>
                <button type="button" className="link danger" onClick={() => ask(`حذف «${x.description}» وأنصبة العمارات فيه؟`, () => run(() => deleteExpense(x.id)))}>
                  حذف
                </button>
              </div>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>العمارة</th>
                    <th className="num">النصيب</th>
                    <th>الحالة</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>{r.building_name}</td>
                      <td className="num">{money(r.amount)}</td>
                      <td>
                        <span className={`tag ${r.paid_at ? 'Paid' : 'Unpaid'}`}>{r.paid_at ? 'وصل' : 'لسه'}</span>
                      </td>
                      <td>
                        <button type="button" className="link" onClick={() => run(() => setChargePaid(r.id, !r.paid_at))}>
                          {r.paid_at ? 'إلغاء التأكيد' : 'تأكيد استلام المبلغ'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
      {!expenses.length && (
        <div className="empty-state">
          <p>مفيش مصروفات متسجلة للكمبوند لسه.</p>
        </div>
      )}
    </>
  );
}

/** The share of each building this person belongs to. Building admins copy it into the building's accounts. */
function MyShares({ c, buildings }: { c: CompoundInfo; buildings: CompoundBuilding[] }) {
  const refs = useSession((s) => s.buildings);
  const actorName = useSession((s) => s.name);
  const mine = buildings.filter((b) => refs.some((r) => r.id === b.id && r.role !== 'Contractor'));
  const ids = mine.map((b) => b.id).join(',');
  const charges = useQuery(async () => (ids ? (await Promise.all(ids.split(',').map(buildingCharges))).flat() : []), [ids, c.id], []);
  const [fund, setFund] = useState<CategoryKey>('internal_residents');
  const { msg, busy, run } = useAction();
  if (!mine.length) return null;

  return (
    <>
      {mine.map((b) => {
        const rows = charges.filter((r) => r.building_id === b.id);
        const canBook = b.i_manage && rows.some((r) => !r.transaction_id);
        return (
          <div key={b.id} className="panel inline">
            <h3 style={{ marginTop: 0 }}>نصيب {b.name}</h3>
            {canBook && (
              <label style={{ maxWidth: 340, marginBottom: '0.75rem' }}>
                النصيب يتسجل على صندوق
                <select value={fund} onChange={(e) => setFund(e.target.value as CategoryKey)}>
                  <option value="internal_residents">الإقامة والتشغيل (الشاغل)</option>
                  <option value="building_obligations">العمارة والأصول (المالك)</option>
                </select>
              </label>
            )}
            {rows.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>البيان</th>
                      <th className="num">نصيب العمارة</th>
                      <th>الحالة</th>
                      <th className="num">إجمالي الكمبوند</th>
                      {b.i_manage && <th></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td>
                          {r.expense.description}
                          <br />
                          <small className="muted num">{r.expense.date}</small>
                        </td>
                        <td className="num">
                          <strong>{money(r.amount)}</strong>
                        </td>
                        <td>
                          <span className={`tag ${r.paid_at ? 'Paid' : 'Unpaid'}`}>{r.paid_at ? 'اتدفع' : 'لسه متدفعش'}</span>
                        </td>
                        <td className="num">{money(r.expense.amount)}</td>
                        {b.i_manage && (
                          <td>
                            {r.transaction_id ? (
                              <span className="ok small">متسجل في حسابات العمارة ✓</span>
                            ) : (
                              <button
                                type="button"
                                className="link"
                                disabled={busy}
                                onClick={() =>
                                  run(async () => {
                                    await bookCharge(r.id, fund);
                                    appendAuditLog(b.id, {
                                      actorName: actorName || 'مدير الاتحاد',
                                      actorRole: 'مدير الاتحاد',
                                      action: 'تسجيل نصيب من الكمبوند',
                                      target: r.expense.description,
                                      details: money(r.amount),
                                    });
                                  })
                                }
                              >
                                تسجيل كمصروف في العمارة
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">مفيش مصروفات كمبوند على العمارة لسه.</p>
            )}
          </div>
        );
      })}
      {msg && <p className="error">{msg}</p>}
    </>
  );
}

function Buildings({ c, buildings }: { c: CompoundInfo; buildings: CompoundBuilding[] }) {
  const refs = useSession((s) => s.buildings);
  const code = useQuery(() => (c.is_admin ? compoundJoinCode(c.id) : Promise.resolve('')), [c.id, c.is_admin], '');
  const free = useQuery(
    async () => {
      const ids = refs.filter((r) => r.role === 'UnionAdmin').map((r) => r.id);
      if (!c.is_admin || !ids.length) return [];
      const own = await Promise.all(ids.map((id) => api.getBuilding(id)));
      return own.filter((b) => !!b && !b.compoundId).map((b) => ({ id: b!.id, name: b!.name }));
    },
    [refs.map((r) => r.id).join(), c.is_admin],
    [],
  );
  const [form, setForm] = useState({ name: '', units: 12 });
  const [creating, setCreating] = useState(false);
  const { msg, busy, run } = useAction();

  return (
    <>
      <div className="portfolio-grid" style={{ marginBottom: '1.25rem' }}>
        {buildings.map((b) => (
          <div key={b.id} className="portfolio-card">
            <h3>{b.name}</h3>
            <div className="row">
              <span>الوحدات</span>
              <span className="num">{b.unit_count}</span>
            </div>
            {c.is_admin && (
              <>
                <div className="row">
                  <span>عليها للكمبوند</span>
                  <strong className={`num ${(b.charged ?? 0) > (b.paid ?? 0) ? 'warn-text' : ''}`}>{money((b.charged ?? 0) - (b.paid ?? 0))}</strong>
                </div>
                <div className="actions">
                  {b.link_code && <CopyButton text={buildingUrl(b.link_code)}>نسخ رابط العمارة</CopyButton>}
                  <button
                    type="button"
                    className="link danger"
                    onClick={() => ask(`إخراج «${b.name}» من الكمبوند؟ حسابات العمارة مش هتتأثر.`, () => run(() => detachBuilding(b.id)))}
                  >
                    إخراج
                  </button>
                </div>
              </>
            )}
          </div>
        ))}
      </div>
      {!buildings.length && (
        <div className="empty-state">
          <p>لسه مفيش عمارات في الكمبوند.</p>
        </div>
      )}
      {msg && <p className="error">{msg}</p>}
      {c.is_admin && (
        <div className="two-col even">
          <div className="panel">
            <h3 style={{ marginTop: 0 }}>عمارة ليها مدير تاني</h3>
            <p className="muted">ابعت الكود ده لمدير العمارة، يكتبه في صفحة «العمارة والوحدات» عنده.</p>
            <div className="code-box">{code || '...'}</div>
            <div className="actions" style={{ marginTop: '0.75rem' }}>
              <CopyButton text={code}>نسخ الكود</CopyButton>
              <a
                className="button"
                target="_blank"
                rel="noreferrer"
                href={`https://wa.me/?text=${encodeURIComponent(`كود الانضمام لكمبوند «${c.name}» على اتحاد الشاغلين: ${code}\nاكتبه في صفحة «العمارة والوحدات» في خانة كود الكمبوند: ${appUrl('/building')}`)}`}
              >
                واتساب
              </a>
            </div>
          </div>
          <div className="panel">
            <h3 style={{ marginTop: 0 }}>عمارة إنت مديرها</h3>
            {free.length > 0 && (
              <div className="actions">
                {free.map((b) => (
                  <button key={b.id} type="button" disabled={busy} onClick={() => run(() => attachBuilding(b.id, { compound: c.id }))}>
                    + {b.name}
                  </button>
                ))}
              </div>
            )}
            {creating ? (
              <form
                className="stack"
                style={{ marginTop: '0.75rem' }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  const done = await run(async () => {
                    const id = await createBuilding({ name: form.name, area: c.area, address: c.address, units: form.units, contact: c.contact });
                    await attachBuilding(id, { compound: c.id });
                    await refreshMemberships();
                  });
                  if (done) {
                    setForm({ name: '', units: 12 });
                    setCreating(false);
                  }
                }}
              >
                <label>
                  اسم أو رقم العمارة
                  <input required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </label>
                <label>
                  عدد الوحدات
                  <input required type="number" min={1} value={form.units} onChange={(e) => setForm({ ...form, units: Number(e.target.value) })} />
                </label>
                <div className="actions">
                  <button className="primary" disabled={busy}>
                    إنشاء العمارة
                  </button>
                  <button type="button" onClick={() => setCreating(false)}>
                    إلغاء
                  </button>
                </div>
              </form>
            ) : (
              <div className="actions" style={{ marginTop: '0.75rem' }}>
                <button type="button" onClick={() => setCreating(true)}>
                  + عمارة جديدة في الكمبوند
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function CompoundSettings({ c }: { c: CompoundInfo }) {
  const [form, setForm] = useState({ name: c.name, area: c.area, address: c.address, contact: c.contact, default_split: c.default_split });
  const [saved, setSaved] = useState(false);
  const [invite, setInvite] = useState('');
  const [copied, setCopied] = useState(false);
  const { msg, busy, run } = useAction();
  const admins = useQuery(() => listCompoundAdmins(c.id), [c.id], []);
  const inviteText = `أهلاً، دي دعوة لإدارة كمبوند «${c.name}» على تطبيق اتحاد الشاغلين. الكود: ${invite}\nافتح الرابط وادخل بحسابك أو اعمل حساب جديد (الكود لمرة واحدة وشغال 7 أيام): ${inviteUrl(invite)}`;

  return (
    <>
      {msg && <p className="error">{msg}</p>}
      <form
        className="panel inline"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => updateCompound(c.id, form))) {
            setSaved(true);
            setTimeout(() => setSaved(false), 2000);
          }
        }}
      >
        <h3 style={{ marginTop: 0 }}>بيانات الكمبوند</h3>
        <div className="grid4">
          <label>
            الاسم
            <input required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <AreaPicker value={form.area} onChange={(area) => setForm({ ...form, area })} />
          <label>
            العنوان
            <input maxLength={300} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </label>
          <label>
            رقم الإدارة
            <input maxLength={120} dir="ltr" value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
          </label>
          <label>
            توزيع المصروفات الافتراضي
            <select value={form.default_split} onChange={(e) => setForm({ ...form, default_split: e.target.value as SplitMode })}>
              {(Object.keys(SPLIT_LABEL) as SplitMode[]).map((k) => (
                <option key={k} value={k}>
                  {SPLIT_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="actions">
          <button className="primary" disabled={busy}>
            حفظ
          </button>
          {saved && <span className="ok">تم الحفظ</span>}
        </div>
      </form>

      <div className="panel inline">
        <h3 style={{ marginTop: 0 }}>مديرو الكمبوند</h3>
        <p className="muted">مديرين اتنين بالكتير. مدير الكمبوند مش بيشوف حسابات العمارات ولا سكانها.</p>
        {admins.map((a) => (
          <div key={a.user_id} className="actions">
            <span>
              {a.name || 'مدير'} {a.is_me && <small className="muted">(إنت)</small>}
            </span>
            {!a.is_me && (
              <button type="button" className="link danger" onClick={() => ask(`إزالة ${a.name || 'المدير'} من إدارة الكمبوند؟`, () => run(() => removeCompoundAdmin(c.id, a.user_id)))}>
                إزالة
              </button>
            )}
          </div>
        ))}
        {admins.length === 1 && (
          <div className="stack" style={{ marginTop: '0.75rem' }}>
            <p className="muted">عشان تضيف مدير تاني، اعمل كود وابعتهوله. الكود لمرة واحدة وشغال 7 أيام، والكود الجديد بيلغي اللي قبله.</p>
            {invite && (
              <p>
                الكود: <b dir="ltr" className="mono">{invite}</b>
              </p>
            )}
            <div className="actions">
              <button type="button" disabled={busy} onClick={() => run(async () => setInvite(await newCompoundInvite(c.id)))}>
                {invite ? 'كود جديد' : 'اعمل كود دعوة'}
              </button>
              {invite && (
                <>
                  <button
                    type="button"
                    className="link"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(inviteText);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                  >
                    {copied ? 'تم النسخ ✓' : 'نسخ الدعوة'}
                  </button>
                  <a className="wa-btn" href={`https://wa.me/?text=${encodeURIComponent(inviteText)}`} target="_blank" rel="noreferrer">
                    واتساب
                  </a>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="panel inline">
        <h3 style={{ marginTop: 0 }}>حذف الكمبوند</h3>
        <p className="muted">بيتحذف الكمبوند وخدماته ومصروفاته نهائي. العمارات وحساباتها بتفضل زي ما هي.</p>
        <button
          type="button"
          className="danger"
          disabled={busy}
          onClick={() => ask(`حذف كمبوند «${c.name}» وكل خدماته ومصروفاته نهائي؟ مش هينفع ترجع فيها.`, () => run(() => deleteCompound(c.id).then(() => refreshMemberships())))}
        >
          حذف الكمبوند
        </button>
      </div>
    </>
  );
}
