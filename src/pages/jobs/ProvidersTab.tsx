import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Choice } from '../../components/Choice';
import { Foot, useSave } from '../../components/MoneyFields';
import { Sheet } from '../../components/Sheet';
import { useTransactions } from '../../hooks';
import { fmtDay } from '../../lib/dates';
import { money } from '../../services/export';
import { endProvider, makeProviderCode, moneyByProvider, useCodeMessage, useProviderCodes } from '../../services/jobs';
import { addServiceContact, deleteServiceContact, opsSaved, requireOps, updateServiceContact, useBuildingOps } from '../../services/unionOps';
import { useCanInspectAll, useIsAdmin, useSession } from '../../store/session';
import { PROVIDER_KIND_LABEL, type ProviderKind, type ServiceContact } from '../../types';
import { ask } from '../../services/ask';

const KINDS = Object.keys(PROVIDER_KIND_LABEL) as ProviderKind[];
const NOT_SAVED = 'ما اتحفظش. حاول تاني.';

/** Companies and people who serve the building. Admins give them accounts; residents see whom to call. */
export function ProvidersTab() {
  const { buildingId } = useSession();
  const isAdmin = useIsAdmin();
  const canInspect = useCanInspectAll();
  const ops = useBuildingOps(buildingId);
  const transactions = useTransactions();
  const sums = useMemo(() => moneyByProvider(transactions), [transactions]);
  const codes = useProviderCodes(isAdmin);
  const [editing, setEditing] = useState<ServiceContact | 'new' | null>(null);
  const [inviting, setInviting] = useState('');
  const { busy, err, save } = useSave(() => {});

  const now = ops.serviceContacts.filter((c) => !c.endedOn);
  const ended = ops.serviceContacts.filter((c) => c.endedOn);
  const invited = now.find((c) => c.id === inviting);

  const change = (c: ServiceContact, patch: Partial<ServiceContact>) =>
    save(async () => {
      await requireOps(buildingId);
      updateServiceContact(buildingId, c.id, patch);
      if (!(await opsSaved(buildingId))) throw new Error(NOT_SAVED);
    });
  const account = (c: ServiceContact) =>
    c.userId ? <span className="ok small">ليه حساب وبيتابع شغله</span> : codes.some((x) => x.providerId === c.id) ? <span className="warn-text small">الكود لسه ما اتستخدمش</span> : null;
  const sum = (c: ServiceContact) => {
    const s = sums.get(c.id);
    return canInspect && s ? (
      <p className="small num">
        {s.owed > 0 ? <strong className="bad-text">ليه {money(s.owed)}</strong> : 'مالوش حاجة متأخرة'} · خد قبل كده {money(s.paid)}
      </p>
    ) : null;
  };

  return (
    <>
      {isAdmin && (
        <>
          <p className="muted">
            سجّل شركة الصيانة أو فرد النضافة أو الأمن، واديله كود يدخل بيه. هيشوف شغله وحسابه مع العمارة بس، ومش هيشوف اشتراكات السكان ولا أرقامهم.
          </p>
          <button type="button" className="primary" onClick={() => setEditing('new')}>
            + مقدم خدمة
          </button>
        </>
      )}
      {err && <p className="error" role="alert">{err}</p>}

      {now.length ? (
        <div className="provider-list">
          {now.map((c) => (
            <article key={c.id} className="panel">
              <div className="section-head" style={{ margin: 0 }}>
                <strong>{c.name}</strong>
                <span className={`small ${c.isEmergency ? 'bad-text' : 'muted'}`}>
                  {c.specialty || PROVIDER_KIND_LABEL[c.kind]}
                  {c.isEmergency && ' · طوارئ'}
                </span>
              </div>
              {c.notes && <p className="small muted">{c.notes}</p>}
              {sum(c)}
              {isAdmin && account(c)}
              <div className="actions">
                {c.phone && (
                  <a className="quick-pay-btn num" dir="ltr" href={`tel:${c.phone}`} aria-label={`اتصل بـ ${c.name}`}>
                    {c.phone}
                  </a>
                )}
                {isAdmin && (
                  <>
                    {!c.userId && (
                      <button type="button" className="quick-pay-btn" onClick={() => setInviting(c.id)}>
                        كود الدخول
                      </button>
                    )}
                    <button type="button" className="link" onClick={() => setEditing(c)}>
                      تعديل
                    </button>
                    <button
                      type="button"
                      className="link danger"
                      disabled={busy}
                      onClick={() =>
                        ask(`إنهاء التعامل مع «${c.name}»؟ حسابه هيتقفل عن العمارة فورًا، وشغله والمدفوعات القديمة هتفضل متسجلة.`, () => save(() => endProvider(c)))}
                    >
                      إنهاء التعامل
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <p>لسه مفيش مقدمي خدمة متسجلين.</p>
        </div>
      )}

      {canInspect && ended.length > 0 && (
        <details className="more panel job-more">
          <summary>خلص التعامل معاهم</summary>
          <ul className="rows flat">
            {ended.map((c) => (
              <li key={c.id}>
                <div>
                  <strong>{c.name}</strong>
                  <small>لحد {fmtDay(c.endedOn!)}</small>
                  {sum(c)}
                </div>
                {isAdmin && (
                  <div className="end">
                    <button type="button" className="link" disabled={busy} onClick={() => void change(c, { endedOn: undefined })}>
                      رجّعه
                    </button>
                    {!c.userId && !sums.has(c.id) && !ops.maintenanceTickets.some((t) => t.providerId === c.id) && (
                      <button type="button" className="link danger" onClick={() => ask(`حذف «${c.name}» نهائي؟`, () => deleteServiceContact(buildingId, c.id))}>
                        حذف
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      {isAdmin && (
        <details className="more panel job-more">
          <summary>القانون بيقول إيه؟</summary>
          <ul className="law-points">
            <li>
              لو كل الأعضاء ملاك، تعيين الحارس والعمال وأجورهم وإنهاء شغلهم للجمعية العمومية (<Link to="/law?m=reg-168">لائحة، مادة 168</Link>).
            </li>
            <li>
              الاتحاد يقدر يتعاقد مع شركات صيانة مقيدة في الاتحاد المصري لمقاولي التشييد والبناء (<Link to="/law?m=law-75">القانون، مادة 75</Link>).
            </li>
            <li>
              أجر الحارس والنضافة وصيانة الأسانسير الدورية من المصروفات الثابتة في الميزانية (<Link to="/law?m=reg-171">لائحة، مادة 171</Link>).
            </li>
          </ul>
        </details>
      )}

      {editing && <ProviderSheet initial={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {invited && <CodeSheet provider={invited} code={codes.find((x) => x.providerId === invited.id)?.code} onClose={() => setInviting('')} />}
    </>
  );
}

function ProviderSheet({ initial, onClose }: { initial?: ServiceContact; onClose: () => void }) {
  const { buildingId, name: myName } = useSession();
  const [f, setF] = useState({
    name: initial?.name ?? '',
    kind: initial?.kind ?? ('maintenance' as ProviderKind),
    specialty: initial?.specialty ?? '',
    phone: initial?.phone ?? '',
    notes: initial?.notes ?? '',
    isEmergency: initial?.isEmergency ?? false,
  });
  const patch = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const { busy, err, save } = useSave(onClose);
  return (
    <Sheet title={initial ? 'تعديل البيانات' : 'مقدم خدمة جديد'} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save(async () => {
            const c = { ...f, name: f.name.trim(), specialty: f.specialty.trim(), phone: f.phone.trim(), notes: f.notes.trim() || undefined };
            if (!c.name) throw new Error('اكتب الاسم');
            await requireOps(buildingId);
            if (initial) updateServiceContact(buildingId, initial.id, c);
            else addServiceContact(buildingId, c, { name: myName || 'مدير الاتحاد', role: 'مدير الاتحاد' });
            if (!(await opsSaved(buildingId))) throw new Error(NOT_SAVED);
          });
        }}
      >
        <Choice label="بيعمل إيه؟" value={f.kind} onChange={(kind) => patch({ kind })} options={KINDS.map((k) => ({ value: k, label: PROVIDER_KIND_LABEL[k] }))} />
        <label>
          اسم الشركة أو الشخص
          <input required maxLength={120} value={f.name} onChange={(e) => patch({ name: e.target.value })} />
        </label>
        <div className="grid2">
          <label>
            التخصص (اختياري)
            <input maxLength={120} placeholder="أسانسير، سباكة، كهرباء" value={f.specialty} onChange={(e) => patch({ specialty: e.target.value })} />
          </label>
          <label>
            التليفون (اختياري)
            <input dir="ltr" type="tel" maxLength={40} value={f.phone} onChange={(e) => patch({ phone: e.target.value })} />
          </label>
        </div>
        <label>
          ملاحظات للسكان (اختياري)
          <input maxLength={500} placeholder="مواعيد الشغل مثلاً" value={f.notes} onChange={(e) => patch({ notes: e.target.value })} />
        </label>
        <label className="check">
          <input type="checkbox" checked={f.isEmergency} onChange={(e) => patch({ isEmergency: e.target.checked })} />
          السكان يكلموه في الطوارئ
        </label>
        <Foot err={err} busy={busy} label="حفظ" />
      </form>
    </Sheet>
  );
}

/** The one-time code that opens the provider's account. */
function CodeSheet({ provider, code, onClose }: { provider: ServiceContact; code?: string; onClose: () => void }) {
  const message = useCodeMessage();
  const [copied, setCopied] = useState(false);
  const { busy, err, save } = useSave(() => {});
  return (
    <Sheet title={`كود دخول ${provider.name}`} onClose={onClose}>
      <div className="stack">
        {code ? (
          <>
            <p className="code-box">{code}</p>
            <p className="muted">الكود لمرة واحدة وشغال 30 يوم. ابعته لمقدم الخدمة بنفسك، والتطبيق مش بيبعت إيميلات.</p>
            <div className="actions stretch">
              <a className="button primary" href={`https://wa.me/?text=${encodeURIComponent(message(provider, code))}`} target="_blank" rel="noreferrer">
                ابعته واتساب
              </a>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard?.writeText(message(provider, code));
                  setCopied(true);
                }}
              >
                {copied ? 'اتنسخ ✓' : 'انسخ الرسالة'}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="muted">هيدخل بالكود ده على شغله وحسابه مع العمارة بس. لو شغال مع عمارة تانية، هيستخدم نفس حسابه ويضيف الكود.</p>
            <button type="button" className="primary large" disabled={busy} onClick={() => void save(() => makeProviderCode(provider))}>
              {busy ? 'لحظة...' : 'اعمل الكود'}
            </button>
          </>
        )}
        {err && <p className="error" role="alert">{err}</p>}
      </div>
    </Sheet>
  );
}
