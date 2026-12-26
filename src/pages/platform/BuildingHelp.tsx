import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { FilePick } from '../../components/Choice';
import { useSomeRows } from '../../components/MoreRows';
import { SiteWorkList } from '../../components/SiteWork';
import { fmtDay, num } from '../../lib/dates';
import { errorText } from '../../lib/errors';
import { ask } from '../../services/ask';
import { inviteMessage } from '../../services/compounds';
import {
  cancelInviteFor,
  helpBuilding,
  inviteAllFor,
  inviteFor,
  remindAdmins,
  saveUnitsFor,
  siteUsers,
  unitChanges,
  type HelpBuilding,
  type HelpInvite,
  type HelpUnit,
  type SiteUser,
} from '../../services/platform';
import { stepsFromMissing, type SetupStep } from '../../services/setup';
import { readRows } from '../../services/sheet';
import { parseUnitRows } from '../../services/unitsImport';
import {
  OCCUPANT_LABEL,
  ROLE_LABEL,
  UNIT_OCCUPANCY_LABEL,
  UNIT_TYPE_LABEL,
  type OccupantType,
  type Role,
  type UnitOccupancy,
  type UnitType,
} from '../../types';
import { UserSheet } from './UserSheet';

type Run = (work: () => Promise<unknown>, done: string) => Promise<boolean>;

/** One building, for staff helping its admin with the setup. Its money is not here. */
export function BuildingHelp({ id, onDirty }: { id: string; onDirty: (dirty: boolean) => void }) {
  const [b, setB] = useState<HelpBuilding | null>(null);
  const [user, setUser] = useState<SiteUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(async () => {
    try {
      const got = await helpBuilding(id);
      if (!got) throw new Error('العمارة دي مش موجودة.');
      setB(got);
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const run: Run = async (work, done) => {
    setBusy(true);
    setMsg(null);
    try {
      await work();
      setMsg({ ok: true, text: done });
      await load();
      return true;
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };
  async function manage(m: HelpBuilding['members'][number]) {
    setMsg(null);
    try {
      const found = (await siteUsers(m.email)).find((u) => u.id === m.id);
      if (!found) throw new Error('الحساب ده مش موجود.');
      setUser(found);
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    }
  }

  const status = msg && (
    <p className={msg.ok ? 'ok' : 'error'} role="status">
      {msg.text}
    </p>
  );
  if (!b) return <div className="panel inline">{status ?? <p className="muted">جارٍ التحميل...</p>}</div>;
  const steps = stepsFromMissing(b.missing);
  const hasAdmin = b.members.some((m) => m.role === 'UnionAdmin');

  return (
    <>
      <div className="panel inline stack">
        <div>
          <h2>مساعدة عمارة {b.name}</h2>
          <p className="muted">
            اللي بيتحفظ من هنا بيتسجل في سجل العمارة باسم «إدارة الموقع»، ومدير الاتحاد بيوصله إشعار. لو قفلت من غير حفظ مفيش حاجة بتتسجل. حسابات العمارة ومدفوعات سكانها مش ظاهرة هنا.
          </p>
        </div>
        <h3 style={{ margin: 0 }}>
          خلص {num(steps.filter((s) => s.done).length)} من {num(steps.length)} خطوات
        </h3>
        <ul className="place-list">
          {steps.map((s) => (
            <li key={s.id}>
              <div>
                <span aria-hidden>{s.done ? '✓' : '○'}</span> <strong>{s.title}</strong>
                <small className={s.done ? '' : 'warn-text'}>{s.done ? 'خلصت' : HOW[s.id]}</small>
              </div>
              {!s.done && hasAdmin && (
                <div className="actions">
                  <button type="button" disabled={busy} onClick={() => run(() => remindAdmins(b.id, s.id), 'التذكير وصل لمدير الاتحاد.')}>
                    فكّر المدير
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {!hasAdmin && <p className="warn-text">العمارة من غير مدير. اعمل كود دعوة بدور «{ROLE_LABEL.UnionAdmin}» وابعته له.</p>}
      </div>

      <Units b={b} busy={busy} run={run} onDirty={onDirty} />
      <Invites b={b} busy={busy} run={run} />

      <div className="panel inline stack">
        <h2>أعضاء العمارة ({num(b.members.length)})</h2>
        <ul className="place-list">
          {b.members.map((m) => (
            <li key={m.id}>
              <div>
                <strong>{m.name || m.email}</strong>
                <small>{[ROLE_LABEL[m.role], m.units.length ? `وحدة ${m.units.join('، ')}` : m.role === 'Resident' ? 'من غير وحدة' : ''].filter(Boolean).join(' · ')}</small>
                <small>
                  انضم {fmtDay(m.joined)} · {m.last_seen ? `آخر دخول ${fmtDay(m.last_seen)}` : 'لسه مدخلش'}
                </small>
              </div>
              <div className="actions">
                <button type="button" onClick={() => manage(m)}>
                  بياناته ومساعدته
                </button>
              </div>
            </li>
          ))}
        </ul>
        {!b.members.length && <p className="muted">لسه محدش انضم.</p>}
      </div>

      <div className="panel inline stack">
        <h2>شغل إدارة الموقع في العمارة</h2>
        {b.log.length ? <SiteWorkList rows={b.log} /> : <p className="muted">لسه معملناش حاجة هنا.</p>}
      </div>
      {msg && <div className="save-bar">{status}</div>}
      {user && (
        <UserSheet
          user={user}
          onClose={() => setUser(null)}
          onDone={() => {
            setUser(null);
            load();
          }}
        />
      )}
    </>
  );
}

const HOW: Record<SetupStep, string> = {
  photo: 'المدير بيرفعها من صفحة العمارة',
  units: 'تقدر تملاها له من تحت',
  fees: 'المدير بيحددها بقرار الجمعية',
  invite: 'تقدر تعمل الأكواد من تحت',
  first: 'المدير بيسجلها بنفسه',
};

function Units({ b, busy, run, onDirty }: { b: HelpBuilding; busy: boolean; run: Run; onDirty: (dirty: boolean) => void }) {
  const [draft, setDraft] = useState(b.units);
  const [file, setFile] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  // Only when the saved figures changed: a new invite code must not wipe what is being typed here.
  const saved = JSON.stringify(b.units.map((u) => [u.unit, u.area, u.type, u.occupancy]));
  useEffect(() => setDraft(b.units), [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const changes = unitChanges(b.units, draft);
  const dirty = changes.length > 0;
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  const { shown, more } = useSomeRows(draft);
  const set = (unit: string, patch: Partial<HelpUnit>) => setDraft((d) => d.map((u) => (u.unit === unit ? { ...u, ...patch } : u)));

  async function importFile(file: File) {
    setNote(null);
    setFile(file.name);
    try {
      const { patches, unknown } = parseUnitRows(await readRows(file), draft.map((u) => u.unit));
      setDraft((d) =>
        d.map((u) => {
          const p = patches[u.unit];
          return p ? { ...u, area: p.areaM2 ?? u.area, type: p.unitType ?? u.type, occupancy: p.occupancy ?? u.occupancy } : u;
        }),
      );
      setNote({
        ok: true,
        text:
          `قرينا ${num(Object.keys(patches).length)} وحدة من الملف. راجعها واضغط حفظ.` +
          (unknown.length ? ` وحدات مش موجودة في العمارة اتجاهلت: ${unknown.join('، ')}` : ''),
      });
    } catch (e) {
      setNote({ ok: false, text: `تعذّر قراءة الملف: ${errorText(e)}` });
    }
  }

  return (
    <div className="panel inline stack">
      <div>
        <h2>بيانات الوحدات</h2>
        <p className="muted">لو المدير بعتلك جدول الوحدات في ملف إكسل ارفعه هنا. بناخد منه المساحة والنوع والوحدة مع مين بس، ومش بناخد الاشتراكات ولا التليفونات.</p>
      </div>
      <FilePick label="ارفع ملف الوحدات (إكسل)" accept=".xlsx,.csv" fileNames={file ? [file] : []} onPick={([f]) => f && importFile(f)} />
      {note && (
        <p className={note.ok ? 'ok' : 'error'} role="status">
          {note.text}
        </p>
      )}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>الوحدة</th>
              <th className="num">المساحة (م²)</th>
              <th>النوع</th>
              <th>الوحدة مع مين</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((u) => (
              <tr key={u.unit}>
                <td className="num">{u.unit}</td>
                <td className="num">
                  <input
                    type="number"
                    min="0"
                    max="99999"
                    step="any"
                    style={{ minWidth: 90 }}
                    aria-label={`مساحة وحدة ${u.unit}`}
                    value={u.area || ''}
                    onChange={(e) => set(u.unit, { area: Number(e.target.value) })}
                  />
                </td>
                <td>
                  <select aria-label={`نوع وحدة ${u.unit}`} value={u.type} onChange={(e) => set(u.unit, { type: e.target.value as UnitType })}>
                    {(Object.keys(UNIT_TYPE_LABEL) as UnitType[]).map((k) => (
                      <option key={k} value={k}>
                        {UNIT_TYPE_LABEL[k]}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select aria-label={`وحدة ${u.unit} مع مين`} value={u.occupancy} onChange={(e) => set(u.unit, { occupancy: e.target.value as UnitOccupancy })}>
                    {(Object.keys(UNIT_OCCUPANCY_LABEL) as UnitOccupancy[]).map((k) => (
                      <option key={k} value={k}>
                        {UNIT_OCCUPANCY_LABEL[k]}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {more}
      </div>
      <div className="actions">
        <button type="button" className="primary" disabled={busy || !dirty} onClick={() => run(() => saveUnitsFor(b.id, changes), 'بيانات الوحدات اتحفظت واتسجلت باسم إدارة الموقع.')}>
          {dirty ? `حفظ ${num(changes.length)} وحدة` : 'حفظ'}
        </button>
        {dirty && (
          <button type="button" disabled={busy} onClick={() => setDraft(b.units)}>
            رجوع عن التعديل
          </button>
        )}
      </div>
    </div>
  );
}

const NEW_INVITE = { name: '', unit: '', role: 'Resident' as Role, occupant: 'resident' as OccupantType };

function Invites({ b, busy, run }: { b: HelpBuilding; busy: boolean; run: Run }) {
  const [form, setForm] = useState(NEW_INVITE);
  const [copied, setCopied] = useState('');
  const { shown, more } = useSomeRows(b.invites);
  const uncovered = b.units.filter((u) => !u.people && !u.invited).length;
  const text = (i: HelpInvite) => inviteMessage(i, b.name, b.link_code);
  const resident = form.role === 'Resident';

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (await run(() => inviteFor(b.id, { ...form, occupant: resident ? form.occupant : null }), 'الكود اتعمل، وهتلاقيه في القائمة.')) setForm({ ...form, name: '', unit: '' });
  }

  return (
    <div className="panel inline stack">
      <div>
        <h2>دعوة السكان</h2>
        <p className="muted">ابعت الأكواد لمدير الاتحاد يوزعها، أو للساكن نفسه لو متأكد منه. اللي معاه الكود بيشوف حسابات العمارة.</p>
      </div>
      {uncovered > 0 && (
        <button
          type="button"
          disabled={busy}
          onClick={() => ask(`تعمل كود لكل وحدة مالهاش حساب ولا كود شغال؟ العدد: ${num(uncovered)}`, () => run(() => inviteAllFor(b.id), 'الأكواد اتعملت، وهتلاقيها في القائمة.'))}
        >
          كود لكل وحدة ناقصة ({num(uncovered)})
        </button>
      )}
      <form className="grid4" onSubmit={submit}>
        <label>
          الاسم (اختياري)
          <input maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label>
          الدور
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
            {(['Resident', 'UnionAdmin'] as const).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <label>
          الوحدة
          <select required={resident} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
            <option value="">{resident ? 'اختار الوحدة' : 'من غير وحدة'}</option>
            {b.units.map((u) => (
              <option key={u.unit} value={u.unit}>
                {u.unit}
              </option>
            ))}
          </select>
        </label>
        {resident && (
          <label>
            الصفة
            <select value={form.occupant} onChange={(e) => setForm({ ...form, occupant: e.target.value as OccupantType })}>
              {(Object.keys(OCCUPANT_LABEL) as OccupantType[]).map((o) => (
                <option key={o} value={o}>
                  {OCCUPANT_LABEL[o]}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="primary" disabled={busy}>
          إنشاء كود
        </button>
      </form>
      {b.invites.length > 0 && (
        <>
          <h3 style={{ margin: 0 }}>أكواد لسه متستخدمتش ({num(b.invites.length)})</h3>
          <ul className="place-list">
            {shown.map((i) => (
              <li key={i.code}>
                <div>
                  <strong>{[i.unit && `وحدة ${i.unit}`, i.name].filter(Boolean).join(' · ') || ROLE_LABEL[i.role]}</strong>
                  <small>
                    {i.role === 'UnionAdmin' ? ROLE_LABEL.UnionAdmin : i.occupant ? OCCUPANT_LABEL[i.occupant] : ROLE_LABEL[i.role]} · شغال لحد {fmtDay(i.expires_at)}
                  </small>
                  <small dir="ltr" className="mono" style={{ textAlign: 'right' }}>
                    {i.code}
                  </small>
                </div>
                <div className="actions">
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(text(i));
                      setCopied(i.code);
                      setTimeout(() => setCopied(''), 1500);
                    }}
                  >
                    {copied === i.code ? 'تم النسخ ✓' : 'نسخ'}
                  </button>
                  <a className="wa-btn" href={`https://wa.me/?text=${encodeURIComponent(text(i))}`} target="_blank" rel="noreferrer">
                    واتساب
                  </a>
                  <button type="button" className="danger" disabled={busy} onClick={() => ask('تلغي الكود ده؟', () => run(() => cancelInviteFor(i.code), 'الكود اتلغى.'))}>
                    إلغاء
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {more}
        </>
      )}
      <p className="muted small">
        نقل عضو أو تغيير دوره من زرار «بياناته ومساعدته» تحت، واسم العمارة وعنوانها من <Link to="/platform?tab=places">العمارات المسجلة</Link>.
      </p>
    </div>
  );
}
