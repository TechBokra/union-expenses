import { useState, type FormEvent } from 'react';
import { AdminOnly } from '../components/Can';
import { useCategories } from '../hooks';
import { fmtDay } from '../lib/dates';
import { money } from '../services/export';
import { addTransaction } from '../services/transactions';
import {
  addMaintenanceTicket,
  addServiceContact,
  deleteServiceContact,
  opsSaved,
  requireOps,
  pictureToDataUrl,
  updateMaintenanceTicket,
  useBuildingOps,
} from '../services/unionOps';
import { useIsAdmin, useMyUnits, useSession } from '../store/session';
import { localDate } from '../lib/today';
import {
  MAINT_CATEGORY_LABEL,
  MAINT_PRIORITY_LABEL,
  MAINT_STATUS_LABEL,
  type CategoryKey,
  type MaintenanceCategory,
  type MaintenancePriority,
  type MaintenanceStatus,
  type MaintenanceTicket,
} from '../types';
import { errorText } from '../lib/errors';

export function MaintenancePage() {
  const { buildingId, name: userName, role, userId } = useSession();
  const isAdmin = useIsAdmin();
  const isContractor = role === 'Contractor';
  const ops = useBuildingOps(buildingId);
  const { idOf } = useCategories();
  const myUnit = useMyUnits().unit ?? '';

  const [tab, setTab] = useState<'tickets' | 'directory'>('tickets');
  const [statusFilter, setStatusFilter] = useState<'all' | MaintenanceStatus>('all');
  const [showForm, setShowForm] = useState(false);

  const [ticketForm, setTicketForm] = useState<{
    title: string;
    category: MaintenanceCategory;
    priority: MaintenancePriority;
    unitNumber: string;
    description: string;
    photoDataUrl?: string;
  }>({
    title: '',
    category: 'plumbing',
    priority: 'normal',
    unitNumber: myUnit,
    description: '',
  });
  const [busy, setBusy] = useState<'' | 'picture' | 'sending'>('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  // Cost-to-expense modal state
  const [expenseTarget, setExpenseTarget] = useState<MaintenanceTicket | null>(null);
  const [expenseAmount, setExpenseAmount] = useState(0);
  const [expenseFund, setExpenseFund] = useState<CategoryKey>('building_obligations');
  const [expenseBusy, setExpenseBusy] = useState(false);

  // Directory form
  const [contactForm, setContactForm] = useState({
    name: '',
    specialty: '',
    phone: '',
    notes: '',
    isEmergency: false,
  });
  const [copiedId, setCopiedId] = useState('');

  async function onPickPhoto(file?: File) {
    setErr('');
    setTicketForm((f) => ({ ...f, photoDataUrl: undefined }));
    if (!file) return;
    setBusy('picture');
    try {
      const url = await pictureToDataUrl(file);
      setTicketForm((f) => ({ ...f, photoDataUrl: url }));
    } catch (e) {
      setErr(errorText(e, 'تعذّر قراءة الصورة'));
    } finally {
      setBusy('');
    }
  }

  async function submitTicket(e: FormEvent) {
    e.preventDefault();
    setErr('');
    setMsg('');
    if (!ticketForm.title.trim()) return setErr('عنوان البلاغ مطلوب');
    try {
      await requireOps(buildingId);
    } catch (x) {
      return setErr((x as Error).message);
    }
    addMaintenanceTicket(buildingId, {
      title: ticketForm.title.trim(),
      category: ticketForm.category,
      priority: ticketForm.priority,
      unitNumber: ticketForm.unitNumber.trim() || undefined,
      description: ticketForm.description.trim(),
      photoDataUrl: ticketForm.photoDataUrl,
      reportedBy: userName || (myUnit ? `وحدة ${myUnit}` : 'عضو'),
    });
    setBusy('sending');
    const saved = await opsSaved(buildingId);
    setBusy('');
    if (!saved) return setErr('البلاغ ما وصلش. حاول تاني.');
    setTicketForm({ title: '', category: 'plumbing', priority: 'normal', unitNumber: myUnit, description: '' });
    setShowForm(false);
    setMsg('تم تسجيل بلاغ الصيانة وإبلاغ الإدارة.');
  }

  async function postTicketAsExpense(e: FormEvent) {
    e.preventDefault();
    if (!expenseTarget || !(expenseAmount > 0)) return;
    setExpenseBusy(true);
    try {
      const { tx } = await addTransaction({
        buildingId,
        categoryId: idOf(expenseFund),
        type: 'expense',
        date: localDate(),
        description: `صيانة: ${expenseTarget.title}`,
        amount: expenseAmount,
        status: 'Paid',
        unitNumber: expenseTarget.unitNumber,
        createdBy: userId,
      }, [], { supplier: expenseTarget.contractorName });
      updateMaintenanceTicket(
        buildingId,
        expenseTarget.id,
        { status: 'resolved', estimatedCost: expenseAmount, expenseTxId: tx.id },
        { name: userName || 'مدير الاتحاد', role: 'مدير الاتحاد' },
      );
      setExpenseTarget(null);
      setExpenseAmount(0);
      setMsg('تم ترحيل تكلفة الصيانة كمصروف في السجل المالي.');
    } catch (x) {
      setErr(errorText(x, 'تعذّر الترحيل'));
    } finally {
      setExpenseBusy(false);
    }
  }

  function submitContact(e: FormEvent) {
    e.preventDefault();
    if (!contactForm.name.trim() || !contactForm.phone.trim()) return;
    addServiceContact(
      buildingId,
      {
        name: contactForm.name.trim(),
        specialty: contactForm.specialty.trim() || 'خدمات عامة',
        phone: contactForm.phone.trim(),
        notes: contactForm.notes.trim() || undefined,
        isEmergency: contactForm.isEmergency,
      },
      { name: userName || 'مدير الاتحاد', role: 'مدير الاتحاد' },
    );
    setContactForm({ name: '', specialty: '', phone: '', notes: '', isEmergency: false });
  }

  const tickets = ops.maintenanceTickets.filter((t) => statusFilter === 'all' || t.status === statusFilter);
  const openCount = ops.maintenanceTickets.filter((t) => t.status !== 'resolved').length;

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>الصيانة</h1>
          <p className="page-head-sub">
            بلاغات الأعطال ومتابعة الإصلاح ({openCount} مفتوحة) · دليل الصنايعية وأرقام الطوارئ للعمارة
          </p>
        </div>
        <div className="actions">
          <div className="tabs" role="tablist">
            <button type="button" className={tab === 'tickets' ? 'active' : ''} onClick={() => setTab('tickets')}>
              بلاغات الأعطال ({ops.maintenanceTickets.length})
            </button>
            <button type="button" className={tab === 'directory' ? 'active' : ''} onClick={() => setTab('directory')}>
              دليل الصنايعية والطوارئ ({ops.serviceContacts.length})
            </button>
          </div>
          {tab === 'tickets' && !isContractor && (
            <button type="button" className="primary" onClick={() => setShowForm((v) => !v)}>
              {showForm ? 'إخفاء النموذج' : '+ بلاغ عطل جديد'}
            </button>
          )}
        </div>
      </header>

      {msg && <p className="ok">{msg}</p>}

      {tab === 'tickets' ? (
        <>
          {showForm && (
            <form className="panel inline" onSubmit={submitTicket}>
              <h3 style={{ marginTop: 0 }}>فتح بلاغ صيانة أو عطل</h3>
              <div className="grid4">
                <label className="span2">
                  عنوان العطل / المشكلة
                  <input
                    required
                    placeholder="مثال: تسريب مياه في المنور أو عطل بالمصعد"
                    value={ticketForm.title}
                    onChange={(e) => setTicketForm({ ...ticketForm, title: e.target.value })}
                  />
                </label>
                <label>
                  التصنيف
                  <select
                    value={ticketForm.category}
                    onChange={(e) => setTicketForm({ ...ticketForm, category: e.target.value as MaintenanceCategory })}
                  >
                    {(Object.keys(MAINT_CATEGORY_LABEL) as MaintenanceCategory[]).map((k) => (
                      <option key={k} value={k}>
                        {MAINT_CATEGORY_LABEL[k]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  الأولوية
                  <select
                    value={ticketForm.priority}
                    onChange={(e) => setTicketForm({ ...ticketForm, priority: e.target.value as MaintenancePriority })}
                  >
                    {(Object.keys(MAINT_PRIORITY_LABEL) as MaintenancePriority[]).map((k) => (
                      <option key={k} value={k}>
                        {MAINT_PRIORITY_LABEL[k]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  رقم الوحدة (اختياري)
                  <input
                    placeholder="عام أو رقم الوحدة"
                    value={ticketForm.unitNumber}
                    onChange={(e) => setTicketForm({ ...ticketForm, unitNumber: e.target.value })}
                  />
                </label>
                <label>
                  صورة العطل (اختياري)
                  <input type="file" accept="image/*" onChange={(e) => onPickPhoto(e.target.files?.[0])} />
                </label>
                <label className="span2">
                  تفاصيل إضافية
                  <textarea
                    placeholder="اشرح مكان العطل أو التوقيت..."
                    value={ticketForm.description}
                    onChange={(e) => setTicketForm({ ...ticketForm, description: e.target.value })}
                  />
                </label>
              </div>
              {err && <p className="error">{err}</p>}
              <div className="actions">
                <button type="submit" className="primary" disabled={!!busy}>
                  {busy === 'picture' ? 'بنجهّز الصورة...' : busy === 'sending' ? 'جارٍ الإرسال...' : 'إرسال البلاغ'}
                </button>
                <button type="button" onClick={() => setShowForm(false)}>
                  إلغاء
                </button>
              </div>
            </form>
          )}

          <div className="section-head">
            <h3>قائمة البلاغات</h3>
            <div className="tabs">
              {(['all', 'new', 'in_progress', 'resolved'] as const).map((s) => (
                <button key={s} type="button" className={statusFilter === s ? 'active' : ''} onClick={() => setStatusFilter(s)}>
                  {s === 'all' ? 'الكل' : MAINT_STATUS_LABEL[s]}
                </button>
              ))}
            </div>
          </div>

          {tickets.length ? (
            <div className="stack">
              {tickets.map((t) => (
                <article key={t.id} className="panel">
                  <div className="proof-card" style={{ border: 0, padding: 0 }}>
                    <div className="proof-main">
                      <div className="actions" style={{ marginBottom: '0.35rem' }}>
                        <strong>{t.title}</strong>
                        <span className="muted small">· {MAINT_CATEGORY_LABEL[t.category]}</span>
                        {t.priority === 'urgent' && <span className="bad-text small">· عاجل</span>}
                        <span
                          className={`tag ${
                            t.status === 'resolved' ? 'Paid' : t.status === 'in_progress' ? 'Partial' : 'Unpaid'
                          }`}
                        >
                          {MAINT_STATUS_LABEL[t.status]}
                        </span>
                      </div>
                      <p className="small muted" style={{ margin: '0.2rem 0' }}>
                        المُبلّغ: {t.reportedBy} {t.unitNumber ? `(وحدة ${t.unitNumber})` : ''} · {fmtDay(t.createdAt)}
                        {t.contractorName && ` · الفني/المقاول: ${t.contractorName}`}
                        {t.estimatedCost ? ` · التكلفة: ${money(t.estimatedCost)}` : ''}
                      </p>
                      {t.description && <p style={{ margin: '0.35rem 0' }}>{t.description}</p>}
                      {t.expenseTxId && <p className="small ok">✓ تم ترحيل التكلفة كمصروف في السجل المالي</p>}

                      {(isAdmin || isContractor) && (
                        <div className="actions" style={{ marginTop: '0.65rem' }}>
                          {t.status !== 'in_progress' && t.status !== 'resolved' && (
                            <button
                              type="button"
                              className="quick-pay-btn"
                              onClick={() =>
                                updateMaintenanceTicket(
                                  buildingId,
                                  t.id,
                                  { status: 'in_progress' },
                                  { name: userName || 'الإدارة', role: role },
                                )
                              }
                            >
                              بدء التنفيذ
                            </button>
                          )}
                          {t.status !== 'resolved' && (
                            <button
                              type="button"
                              className="quick-pay-btn"
                              onClick={() =>
                                updateMaintenanceTicket(
                                  buildingId,
                                  t.id,
                                  { status: 'resolved' },
                                  { name: userName || 'الإدارة', role: role },
                                )
                              }
                            >
                              تم الإصلاح
                            </button>
                          )}
                          {isAdmin && (
                            <>
                              <input
                                style={{ maxWidth: 200 }}
                                placeholder="اسم المقاول / الفني..."
                                defaultValue={t.contractorName ?? ''}
                                onBlur={(e) => {
                                  if (e.target.value !== (t.contractorName ?? '')) {
                                    updateMaintenanceTicket(
                                      buildingId,
                                      t.id,
                                      { contractorName: e.target.value.trim() || undefined },
                                      { name: userName || 'مدير الاتحاد', role: 'مدير الاتحاد' },
                                    );
                                  }
                                }}
                              />
                              {!t.expenseTxId && (
                                <button
                                  type="button"
                                  className="primary"
                                  onClick={() => {
                                    setExpenseTarget(t);
                                    setExpenseAmount(t.estimatedCost ?? 0);
                                    setExpenseFund(
                                      t.category === 'cleaning' ? 'internal_residents' : 'building_obligations',
                                    );
                                  }}
                                >
                                  ترحيل التكلفة كمصروف
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                    {t.photoDataUrl && (
                      <a href={t.photoDataUrl} target="_blank" rel="noreferrer" className="proof-thumb">
                        <img src={t.photoDataUrl} alt={t.title} />
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <p>لا توجد بلاغات صيانة مطابقة حالياً.</p>
            </div>
          )}
        </>
      ) : (
        <>
          <AdminOnly>
            <form className="panel inline" onSubmit={submitContact}>
              <h3 style={{ marginTop: 0 }}>إضافة فني أو رقم طوارئ للدليل</h3>
              <div className="grid4">
                <label>
                  الاسم / الجهة
                  <input
                    required
                    placeholder="مثال: الأسطى محمد — كهربائي"
                    value={contactForm.name}
                    onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                  />
                </label>
                <label>
                  التخصص
                  <input
                    placeholder="سباكة / كهرباء / مصعد / طوارئ"
                    value={contactForm.specialty}
                    onChange={(e) => setContactForm({ ...contactForm, specialty: e.target.value })}
                  />
                </label>
                <label>
                  رقم الهاتف
                  <input
                    required
                    dir="ltr"
                    type="tel"
                    placeholder="01xxxxxxxxx"
                    value={contactForm.phone}
                    onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                  />
                </label>
                <label>
                  ملاحظات (اختياري)
                  <input
                    placeholder="ساعات العمل أو الملاحظات"
                    value={contactForm.notes}
                    onChange={(e) => setContactForm({ ...contactForm, notes: e.target.value })}
                  />
                </label>
              </div>
              <div className="actions">
                <label style={{ flexDirection: 'row', alignItems: 'center', width: 'auto', marginInlineEnd: '0.5rem' }}>
                  <input
                    type="checkbox"
                    style={{ width: 'auto', minHeight: 'auto' }}
                    checked={contactForm.isEmergency}
                    onChange={(e) => setContactForm({ ...contactForm, isEmergency: e.target.checked })}
                  />
                  رقم طوارئ عاجل
                </label>
                <button type="submit" className="primary">
                  إضافة للدليل
                </button>
              </div>
            </form>
          </AdminOnly>

          {ops.serviceContacts.length ? (
            <div className="two-col even">
              {ops.serviceContacts.map((c) => (
                <article key={c.id} className="panel">
                  <div className="section-head" style={{ margin: '0 0 0.35rem' }}>
                    <strong>{c.name}</strong>
                    <span className={`small ${c.isEmergency ? 'bad-text' : 'muted'}`}>{c.specialty}</span>
                  </div>
                  <p dir="ltr" className="mono" style={{ textAlign: 'right', margin: '0.35rem 0' }}>
                    {c.phone}
                  </p>
                  {c.notes && <p className="small muted">{c.notes}</p>}
                  <div className="actions" style={{ marginTop: '0.65rem' }}>
                    <a className="quick-pay-btn" href={`tel:${c.phone}`}>
                      اتصال مباشر
                    </a>
                    <button
                      type="button"
                      className="link"
                      onClick={async () => {
                        await navigator.clipboard?.writeText(c.phone);
                        setCopiedId(c.id);
                        setTimeout(() => setCopiedId(''), 1500);
                      }}
                    >
                      {copiedId === c.id ? 'تم النسخ ✓' : 'نسخ الرقم'}
                    </button>
                    <AdminOnly>
                      <button
                        type="button"
                        className="link danger"
                        style={{ marginInlineStart: 'auto' }}
                        onClick={() => deleteServiceContact(buildingId, c.id)}
                      >
                        حذف
                      </button>
                    </AdminOnly>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <p>دليل الصنايعية والطوارئ فارغ حالياً.</p>
            </div>
          )}
        </>
      )}

      {expenseTarget && (
        <div className="modal" role="dialog" aria-modal="true" onClick={() => setExpenseTarget(null)}>
          <form className="panel" onClick={(e) => e.stopPropagation()} onSubmit={postTicketAsExpense}>
            <h3 style={{ marginTop: 0 }}>ترحيل تكلفة الصيانة إلى المصروفات</h3>
            <p className="muted small">البلاغ: {expenseTarget.title}</p>
            <div className="grid2">
              <label>
                التكلفة الفعلية (ج.م)
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={expenseAmount || ''}
                  onChange={(e) => setExpenseAmount(Number(e.target.value))}
                />
              </label>
              <label>
                الصندوق المحاسبي
                <select value={expenseFund} onChange={(e) => setExpenseFund(e.target.value as CategoryKey)}>
                  <option value="internal_residents">صندوق الإقامة والتشغيل (على الشاغل)</option>
                  <option value="building_obligations">صندوق العمارة والأصول (على المالك)</option>
                </select>
              </label>
            </div>
            <div className="actions">
              <button type="submit" className="primary" disabled={expenseBusy}>
                {expenseBusy ? 'جارٍ الترحيل...' : 'تسجيل المصروف وإغلاق البلاغ'}
              </button>
              <button type="button" onClick={() => setExpenseTarget(null)}>
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
