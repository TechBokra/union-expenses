import { useRef, useState, type FormEvent } from 'react';
import { AdminOnly } from '../components/Can';
import { ReceiptModal } from '../components/ReceiptModal';
import { SummaryCards } from '../components/SummaryCards';
import { TxTable } from '../components/TxTable';
import { UnitStatementModal } from '../components/UnitStatementModal';
import { useBuilding, useCategories, useTransactions, useUnits } from '../hooks';
import {
  buildWhatsAppReminderUrl,
  computeUnitArrears,
  getBillingStartMonth,
  getUnitPhones,
  setBillingStartMonth,
  unitPublicUrl,
  type UnitArrearsRow,
} from '../services/arrears';
import { money } from '../services/export';
import { addPayment } from '../services/transactions';
import {
  defaultVaultForMethod,
  hasDuplicateReference,
  markPaymentRequestApproved,
  rejectPaymentRequest,
  useBuildingOps,
  opsAreRemote,
  sendArrearsReminders,
} from '../services/unionOps';
import { useSession } from '../store/session';
import {
  PAYMENT_METHOD_LABEL,
  PAYMENT_REQ_STATUS_LABEL,
  UNIT_OCCUPANCY_LABEL,
  UNIT_TYPE_LABEL,
  VAULT_LABEL,
  type PaymentMethod,
  type PaymentRequest,
  type Transaction,
  type VaultType,
} from '../types';
import { localDate } from '../lib/today';

type ArrearsFilter = 'all' | 'delinquent' | 'paid';

export function Payments() {
  const { list, idOf, name: catName } = useCategories();
  const { buildingId, userId, name: actorName } = useSession();
  const building = useBuilding();
  const ops = useBuildingOps(buildingId);
  const [month, setMonth] = useState(() => localDate().slice(0, 7));
  // Read on every render: on Supabase the saved start month arrives with the building's ops data.
  const [, bumpStart] = useState(0);
  const startOverride = getBillingStartMonth(buildingId);
  const [filterTab, setFilterTab] = useState<ArrearsFilter>('all');

  const unitRows = useUnits();
  const allTransactions = useTransactions();
  const incomesThisMonth = allTransactions.filter((t) => t.type === 'income' && t.date.startsWith(month));

  const arrears = computeUnitArrears({
    units: unitRows,
    transactions: allTransactions,
    categories: list,
    specialAssessments: ops.specialAssessments,
    targetMonth: month,
    startMonth: startOverride,
  });
  const phones = getUnitPhones(buildingId);

  const residencyCatId = idOf('internal_residents');
  const ownerCatId = idOf('building_obligations');

  const [form, setForm] = useState<{
    unitNumber: string;
    amount: number;
    categoryId: string;
    paymentMethod: PaymentMethod;
    vault: VaultType;
    referenceCode: string;
  }>({
    unitNumber: '1',
    amount: 0,
    categoryId: '',
    paymentMethod: 'cash',
    vault: 'cash_drawer',
    referenceCode: '',
  });
  const [receipt, setReceipt] = useState<File | undefined>();
  const [msg, setMsg] = useState('');
  const [lastCreatedTx, setLastCreatedTx] = useState<Transaction | null>(null);
  const [errMsg, setErrMsg] = useState('');
  const [statementRow, setStatementRow] = useState<UnitArrearsRow | null>(null);
  const [receiptModalTx, setReceiptModalTx] = useState<Transaction | null>(null);
  const [rejectId, setRejectId] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [showAllRequests, setShowAllRequests] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const selectedCatId = form.categoryId || residencyCatId;
  const isOwnerSelected = selectedCatId === ownerCatId;
  const selectedUnit = unitRows.find((r) => r.unitNumber === form.unitNumber);
  const defaultUnitFee = isOwnerSelected ? (selectedUnit?.ownerFee ?? 0) : (selectedUnit?.monthlyFee ?? 0);

  const units = unitRows.map((r) => r.unitNumber);

  const visibleRows = arrears.rows.filter((r) => {
    if (filterTab === 'delinquent') return r.cumulativeArrears > 0 || r.monthState === 'unpaid' || r.monthState === 'partial';
    if (filterTab === 'paid') return r.cumulativeArrears === 0 && r.monthState === 'paid';
    return true;
  });

  const pendingRequests = ops.paymentRequests.filter((r) => r.status === 'pending');
  const shownRequests = showAllRequests ? ops.paymentRequests : pendingRequests;

  const [reminding, setReminding] = useState(false);
  const [reminderMsg, setReminderMsg] = useState('');
  async function remindLate() {
    const late = arrears.rows.filter((r) => r.cumulativeArrears > 0);
    if (!confirm(`إرسال تذكير داخل التطبيق لـ ${late.length} وحدة عليها متأخرات؟`)) return;
    setReminding(true);
    setReminderMsg('');
    try {
      const n = await sendArrearsReminders(buildingId, late);
      setReminderMsg(`تم إرسال ${n} تذكير ✅`);
    } catch (e) {
      setReminderMsg(`تعذّر الإرسال: ${(e as Error).message}`);
    } finally {
      setReminding(false);
    }
  }

  function handleStartChange(val: string) {
    setBillingStartMonth(buildingId, val);
    bumpStart((n) => n + 1);
  }

  function quickFillPayment(unitNumber: string, suggestedAmount: number, categoryId: string) {
    setForm((f) => ({ ...f, unitNumber, amount: suggestedAmount, categoryId }));
    setMsg('');
    setErrMsg('');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    setErrMsg('');
    setLastCreatedTx(null);
    if (form.referenceCode && hasDuplicateReference(buildingId, form.referenceCode)) {
      setErrMsg('تنبيه: رقم المرجع مسجّل بالفعل في عملية سابقة. يرجى التحقق من عدم التكرار.');
      return;
    }
    try {
      const created = await addPayment(
        {
          unitNumber: form.unitNumber,
          amount: form.amount || defaultUnitFee,
          categoryId: selectedCatId,
          buildingId,
          month,
          userId,
          paymentMethod: form.paymentMethod,
          vault: form.vault,
          referenceCode: form.referenceCode.trim() || undefined,
        },
        receipt,
      );
      setLastCreatedTx(created);
      setMsg(`تم تسجيل ${isOwnerSelected ? 'مساهمة ملاك' : 'دفعة إقامة'} وحدة ${form.unitNumber} · إيصال ${created.receiptNumber}`);
      setForm((f) => ({ ...f, amount: 0, referenceCode: '' }));
      setReceipt(undefined);
      (e.target as HTMLFormElement).reset();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'حدث خطأ');
    }
  }

  async function approveRequest(req: PaymentRequest) {
    setErrMsg('');
    try {
      const catId = req.fundKey === 'building_obligations' ? ownerCatId : residencyCatId;
      const created = await addPayment({
        buildingId,
        unitNumber: req.unitNumber,
        amount: req.amount,
        month: req.month || month,
        categoryId: catId,
        userId,
        paymentMethod: req.paymentMethod,
        vault: req.vault,
        referenceCode: req.referenceCode || undefined,
        paidByName: req.submittedBy,
        descriptionOverride: `سداد معتمد لوحدة ${req.unitNumber} (${PAYMENT_METHOD_LABEL[req.paymentMethod]})`,
      });
      markPaymentRequestApproved(buildingId, req.id, created.receiptNumber, created.id, {
        name: actorName || 'مدير الاتحاد',
        role: 'مدير الاتحاد',
      });
      setLastCreatedTx(created);
      setMsg(`تم اعتماد تحويل وحدة ${req.unitNumber} وإصدار إيصال ${created.receiptNumber}`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'تعذّر اعتماد الطلب');
    }
  }

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>المدفوعات والمتأخرات</h1>
          <p className="page-head-sub">
            احتساب تراكمي من {arrears.startMonth} إلى {month} ({arrears.monthsCount}{' '}
            {arrears.monthsCount === 1 ? 'شهر' : 'شهور'}) · فصل متأخرات الإقامة عن التزامات الملاك
          </p>
        </div>
        <div className="actions">
          <label>
            الشهر <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          </label>
          <label>
            بداية الاحتساب
            <input
              type="month"
              value={startOverride || arrears.startMonth}
              max={month}
              onChange={(e) => handleStartChange(e.target.value)}
            />
          </label>
          {startOverride && (
            <button type="button" className="link" onClick={() => handleStartChange('')}>
              تلقائي
            </button>
          )}
        </div>
      </header>

      <SummaryCards
        itemsOverride={[
          {
            label: `المحصّل في ${month}`,
            value: money(arrears.collectedThisMonth),
            hint: `من أصل ${money(arrears.expectedThisMonth)} (${arrears.collectionRateThisMonth}%)`,
            tone: arrears.collectionRateThisMonth >= 80 ? 'good' : 'warn',
          },
          {
            label: 'متأخرات الإقامة (الشاغلين)',
            value: money(arrears.totalResidencyArrears),
            hint: 'تخص المقيم أو المستأجر',
            tone: arrears.totalResidencyArrears > 0 ? 'bad' : 'good',
          },
          {
            label: 'متأخرات العمارة (الملاك)',
            value: money(arrears.totalOwnerArrears),
            hint: 'تشمل الافتتاحي والمطالبات الطارئة',
            tone: arrears.totalOwnerArrears > 0 ? 'warn' : 'good',
          },
          {
            label: 'طلبات تحويل بانتظار المراجعة',
            value: `${pendingRequests.length}`,
            hint:
              arrears.delinquentUnitsCount > 0
                ? `${arrears.delinquentUnitsCount} وحدة عليها متأخرات`
                : 'كل الوحدات مسددة بالكامل',
            tone: pendingRequests.length > 0 ? 'warn' : 'good',
          },
        ]}
      />

      {(pendingRequests.length > 0 || ops.paymentRequests.length > 0) && (
        <div className="panel inline" style={{ marginTop: '1.25rem' }}>
          <div className="section-head" style={{ marginTop: 0 }}>
            <h3 style={{ margin: 0 }}>تحويلات وإيصالات السكان بانتظار الاعتماد ({pendingRequests.length})</h3>
            <button type="button" className="link" onClick={() => setShowAllRequests((v) => !v)}>
              {showAllRequests ? 'عرض المعلقة فقط' : `عرض السجل الكامل (${ops.paymentRequests.length})`}
            </button>
          </div>
          {shownRequests.length ? (
            <div className="stack">
              {shownRequests.map((req) => {
                const isDup = req.referenceCode && hasDuplicateReference(buildingId, req.referenceCode, req.id);
                return (
                  <div key={req.id} className="proof-card">
                    <div className="proof-main">
                      <div className="actions" style={{ marginBottom: '0.35rem' }}>
                        <strong>وحدة {req.unitNumber}</strong>
                        <span className="muted small">· {req.submittedBy}</span>
                        <span className="muted small">· {PAYMENT_METHOD_LABEL[req.paymentMethod]}</span>
                        <span
                          className={`tag ${
                            req.status === 'approved' ? 'Paid' : req.status === 'rejected' ? 'Unpaid' : 'Partial'
                          }`}
                        >
                          {PAYMENT_REQ_STATUS_LABEL[req.status]}
                        </span>
                      </div>
                      <p className="num" style={{ margin: '0.2rem 0' }}>
                        المبلغ: <strong>{money(req.amount)}</strong> · الصندوق:{' '}
                        {req.fundKey === 'building_obligations' ? 'العمارة والملاك' : 'الإقامة والتشغيل'} · شهر{' '}
                        <span className="num">{req.month}</span>
                      </p>
                      {req.referenceCode && (
                        <p className="small" style={{ margin: '0.2rem 0' }}>
                          رقم العملية المرجعي:{' '}
                          <span dir="ltr" className="mono">
                            {req.referenceCode}
                          </span>
                          {isDup && <span className="bad-text"> · تنبيه: رقم مرجع مكرر!</span>}
                        </p>
                      )}
                      {req.notes && <p className="small muted">{req.notes}</p>}
                      {req.receiptNumber && (
                        <p className="small ok">
                          تم الاعتماد برقم إيصال: <span dir="ltr" className="mono">{req.receiptNumber}</span>
                        </p>
                      )}
                      {req.rejectionReason && <p className="small bad-text">سبب الرفض: {req.rejectionReason}</p>}
                      <AdminOnly>
                        {req.status === 'pending' && (
                          <div className="actions" style={{ marginTop: '0.6rem' }}>
                            <button type="button" className="primary" onClick={() => approveRequest(req)}>
                              اعتماد وإصدار إيصال QR
                            </button>
                            {rejectId === req.id ? (
                              <>
                                <input
                                  style={{ maxWidth: 220 }}
                                  placeholder="سبب الرفض..."
                                  value={rejectReason}
                                  onChange={(e) => setRejectReason(e.target.value)}
                                />
                                <button
                                  type="button"
                                  className="danger"
                                  onClick={() => {
                                    rejectPaymentRequest(buildingId, req.id, rejectReason, {
                                      name: actorName || 'مدير الاتحاد',
                                      role: 'مدير الاتحاد',
                                    });
                                    setRejectId('');
                                    setRejectReason('');
                                  }}
                                >
                                  تأكيد الرفض
                                </button>
                                <button type="button" className="link" onClick={() => setRejectId('')}>
                                  إلغاء
                                </button>
                              </>
                            ) : (
                              <button type="button" className="danger" onClick={() => setRejectId(req.id)}>
                                رفض
                              </button>
                            )}
                          </div>
                        )}
                      </AdminOnly>
                    </div>
                    {req.proofDataUrl && (
                      <a href={req.proofDataUrl} target="_blank" rel="noreferrer" className="proof-thumb" title="فتح صورة الإيصال">
                        <img src={req.proofDataUrl} alt={req.proofName || 'إيصال تحويل'} />
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="muted small">لا توجد طلبات تحويل معلقة حالياً.</p>
          )}
        </div>
      )}

      <AdminOnly>
        <form ref={formRef} className="panel inline" onSubmit={submit} style={{ marginTop: '1.25rem' }}>
          <h3 style={{ marginTop: 0 }}>تسجيل دفعة مباشرة وإصدار إيصال QR</h3>
          <div className="grid4">
            <label>
              الوحدة
              <select value={form.unitNumber} onChange={(e) => setForm({ ...form, unitNumber: e.target.value, amount: 0 })}>
                {units.map((u) => (
                  <option key={u} value={u}>
                    وحدة {u}
                  </option>
                ))}
              </select>
            </label>
            <label>
              نوع الصندوق / الفئة
              <select value={selectedCatId} onChange={(e) => setForm({ ...form, categoryId: e.target.value, amount: 0 })}>
                {list.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.key === 'internal_residents' ? 'إقامة وتشغيل (شاغل)' : 'صيانة والتزامات عمارة (مالك)'}
                  </option>
                ))}
              </select>
            </label>
            <label>
              طريقة الدفع
              <select
                value={form.paymentMethod}
                onChange={(e) => {
                  const m = e.target.value as PaymentMethod;
                  setForm({ ...form, paymentMethod: m, vault: defaultVaultForMethod(m) });
                }}
              >
                {(Object.keys(PAYMENT_METHOD_LABEL) as PaymentMethod[]).map((k) => (
                  <option key={k} value={k}>
                    {PAYMENT_METHOD_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              الخزينة / الوعاء
              <select value={form.vault} onChange={(e) => setForm({ ...form, vault: e.target.value as VaultType })}>
                {(Object.keys(VAULT_LABEL) as VaultType[]).map((k) => (
                  <option key={k} value={k}>
                    {VAULT_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              المبلغ (ج.م)
              <input
                type="number"
                min="1"
                step="0.01"
                value={form.amount || defaultUnitFee || ''}
                onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
              />
            </label>
            <label>
              رقم المرجع (اختياري)
              <input
                dir="ltr"
                placeholder="مثال: IP-45201"
                value={form.referenceCode}
                onChange={(e) => setForm({ ...form, referenceCode: e.target.value })}
              />
            </label>
            <label>
              إيصال مرفق (اختياري)
              <input type="file" accept="image/*,application/pdf" onChange={(e) => setReceipt(e.target.files?.[0])} />
            </label>
          </div>
          <div className="actions">
            <button className="primary">تسجيل الدفعة وإصدار الإيصال</button>
            {msg && <span className="ok">{msg}</span>}
            {lastCreatedTx && (
              <button type="button" className="quick-pay-btn" onClick={() => setReceiptModalTx(lastCreatedTx)}>
                عرض إيصال QR
              </button>
            )}
            {errMsg && <span className="error">{errMsg}</span>}
          </div>
        </form>
      </AdminOnly>

      <div className="section-head">
        <h3>موقف الوحدات والمتأخرات التراكمية</h3>
        <div className="tabs" role="tablist" aria-label="تصفية الوحدات">
          <button type="button" className={filterTab === 'all' ? 'active' : ''} onClick={() => setFilterTab('all')}>
            الكل ({arrears.rows.length})
          </button>
          <button
            type="button"
            className={filterTab === 'delinquent' ? 'active' : ''}
            onClick={() => setFilterTab('delinquent')}
          >
            المتأخرة ({arrears.delinquentUnitsCount})
          </button>
          <button type="button" className={filterTab === 'paid' ? 'active' : ''} onClick={() => setFilterTab('paid')}>
            المسددة ({arrears.paidThisMonthCount})
          </button>
        </div>
      </div>
      {opsAreRemote && arrears.rows.some((r) => r.cumulativeArrears > 0) && (
        <AdminOnly>
          <p style={{ margin: '0.5rem 0' }}>
            <button type="button" disabled={reminding} onClick={remindLate}>
              🔔 إرسال تذكير داخل التطبيق لكل الوحدات المتأخرة ({arrears.rows.filter((r) => r.cumulativeArrears > 0).length})
            </button>{' '}
            {reminderMsg && <span className="muted">{reminderMsg}</span>}
          </p>
        </AdminOnly>
      )}

      {visibleRows.length ? (
        <div className="table-wrap">
          <table className="units-table">
            <thead>
              <tr>
                <th>الوحدة</th>
                <th>التصنيف والإشغال</th>
                <th className="num">المدفوع ({month})</th>
                <th className="num">متأخر الإقامة (الشاغل)</th>
                <th className="num">متأخر العمارة (المالك)</th>
                <th className="num">الإجمالي المتراكم</th>
                <th>الحالة</th>
                <th className="no-print">إجراءات وكشف حساب</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((r) => {
                const statusLabel =
                  r.cumulativeArrears === 0 && r.monthState === 'paid'
                    ? 'مسددة بالكامل'
                    : r.monthState === 'paid'
                      ? 'دفع الشهر (عليه متأخر سابق)'
                      : r.monthState === 'partial'
                        ? 'مدفوع جزئياً'
                        : r.monthlyFee + r.ownerFee + r.cumulativeArrears === 0
                          ? 'غير محدد'
                          : 'لم يدفع';
                const statusClass =
                  r.cumulativeArrears === 0 && r.monthState === 'paid'
                    ? 'Paid'
                    : r.monthState === 'partial' || r.monthState === 'paid'
                      ? 'Partial'
                      : 'Unpaid';
                const payLink = building ? unitPublicUrl(building.id, r.unitNumber, r.accessCode) : '';
                const waUrl =
                  r.cumulativeArrears > 0
                    ? buildWhatsAppReminderUrl({
                        buildingName: building?.name ?? 'العمارة',
                        unitNumber: r.unitNumber,
                        month,
                        monthlyFee: r.monthlyFee,
                        ownerFee: r.ownerFee,
                        paidThisMonth: r.paidThisMonth,
                        residencyArrears: r.residencyArrears,
                        ownerArrears: r.ownerArrears,
                        cumulativeArrears: r.cumulativeArrears,
                        overdueMonths: r.overdueMonths,
                        phone: phones[r.unitNumber] || r.tenantPhone || r.ownerPhone,
                        paymentLink: payLink,
                      })
                    : '';

                return (
                  <tr key={r.unitNumber}>
                    <td className="num">وحدة {r.unitNumber}</td>
                    <td className="small muted">
                      {UNIT_TYPE_LABEL[r.unitType]} · {UNIT_OCCUPANCY_LABEL[r.occupancy]}
                    </td>
                    <td className="num">{r.paidThisMonth ? money(r.paidThisMonth) : '—'}</td>
                    <td className={`num ${r.residencyArrears > 0 ? 'bad-text' : 'muted'}`}>
                      {r.residencyArrears > 0 ? money(r.residencyArrears) : '٠ ج.م'}
                    </td>
                    <td className={`num ${r.ownerArrears > 0 ? 'warn-text' : 'muted'}`}>
                      {r.ownerArrears > 0 ? money(r.ownerArrears) : '٠ ج.م'}
                    </td>
                    <td className={`num ${r.cumulativeArrears > 0 ? 'bad-text' : 'ok'}`}>
                      {r.cumulativeArrears > 0 ? (
                        <>
                          {money(r.cumulativeArrears)}
                          <span className="muted small">
                            {' '}
                            · {r.overdueMonths} {r.overdueMonths === 1 ? 'شهر' : 'شهور'}
                          </span>
                        </>
                      ) : (
                        '٠ ج.م'
                      )}
                    </td>
                    <td>
                      <span className={`tag ${statusClass}`}>{statusLabel}</span>
                    </td>
                    <td className="no-print row-actions">
                      <div className="actions">
                        <button type="button" className="quick-pay-btn" onClick={() => setStatementRow(r)}>
                          كشف حساب
                        </button>
                        <AdminOnly>
                          {r.residencyArrears > 0 && (
                            <button
                              type="button"
                              className="quick-pay-btn"
                              onClick={() => quickFillPayment(r.unitNumber, r.residencyArrears, residencyCatId)}
                            >
                              سداد إقامة
                            </button>
                          )}
                          {r.ownerArrears > 0 && (
                            <button
                              type="button"
                              className="quick-pay-btn"
                              onClick={() => quickFillPayment(r.unitNumber, r.ownerArrears, ownerCatId)}
                            >
                              سداد ملاك
                            </button>
                          )}
                          {r.cumulativeArrears > 0 && (
                            <a className="wa-btn" href={waUrl} target="_blank" rel="noreferrer">
                              تذكير واتساب
                            </a>
                          )}
                        </AdminOnly>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty-state">
          <p>لا توجد وحدات مطابقة لهذا التصنيف.</p>
        </div>
      )}

      <h3>إيرادات شهر {month}</h3>
      <TxTable rows={incomesThisMonth} />

      {statementRow && (
        <UnitStatementModal
          row={statementRow}
          building={building}
          transactions={allTransactions}
          categories={list}
          txMeta={ops.txMeta}
          specialAssessments={ops.specialAssessments}
          startMonth={arrears.startMonth}
          targetMonth={month}
          monthsCount={arrears.monthsCount}
          onOpenReceipt={(tx) => setReceiptModalTx(tx)}
          onClose={() => setStatementRow(null)}
        />
      )}

      {receiptModalTx && (
        <ReceiptModal
          tx={receiptModalTx}
          meta={ops.txMeta[receiptModalTx.id]}
          building={building}
          categoryName={catName(receiptModalTx.categoryId)}
          unitAccessCode={unitRows.find((u) => u.unitNumber === receiptModalTx.unitNumber)?.accessCode}
          onClose={() => setReceiptModalTx(null)}
        />
      )}
    </section>
  );
}
