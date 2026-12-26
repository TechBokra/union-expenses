import { useState } from 'react';
import { AdminOnly } from '../components/Can';
import { CollectSheet } from '../components/CollectSheet';
import { ReceiptModal } from '../components/ReceiptModal';
import { SummaryCards } from '../components/SummaryCards';
import { TxTable } from '../components/TxTable';
import { UnitStatementModal } from '../components/UnitStatementModal';
import { useBuilding, useCategories, useTransactions, useUnits } from '../hooks';
import {
  computeUnitArrears,
  getBillingStartMonth,
  getUnitPhones,
  setBillingStartMonth,
  unitReminders,
  type UnitArrearsRow,
} from '../services/arrears';
import { money } from '../services/export';
import { addPayment } from '../services/transactions';
import {
  claimPaymentRequest,
  hasDuplicateReference,
  markPaymentRequestApproved,
  opsSaved,
  rejectPaymentRequest,
  releasePaymentRequest,
  useBuildingOps,
  sendArrearsReminders,
} from '../services/unionOps';
import { useSession } from '../store/session';
import {
  PAYMENT_METHOD_LABEL,
  PAYMENT_REQ_STATUS_LABEL,
  UNIT_OCCUPANCY_LABEL,
  UNIT_TYPE_LABEL,
  type CategoryKey,
  type PaymentRequest,
  type Transaction,
} from '../types';
import { fmtMonth, num } from '../lib/dates';
import { localDate } from '../lib/today';
import { errorText } from '../lib/errors';
import { ask } from '../services/ask';
import { MonthInput } from '../components/DateInput';
import { receiptLabel } from '../types';

type ArrearsFilter = 'all' | 'delinquent' | 'paid';

export function Payments() {
  const { list, idOf, name: catName } = useCategories();
  const { buildingId, userId, name: actorName } = useSession();
  const building = useBuilding();
  const ops = useBuildingOps(buildingId);
  const [month, setMonth] = useState(() => localDate().slice(0, 7));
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
    feeHistory: ops.feeHistory,
    targetMonth: month,
    startMonth: startOverride,
  });
  const phones = getUnitPhones(buildingId);

  const residencyCatId = idOf('internal_residents');
  const ownerCatId = idOf('building_obligations');

  /** null = closed; an empty unit asks which unit is paying. */
  const [collect, setCollect] = useState<null | { unit?: string; fund?: CategoryKey }>(null);
  const [msg, setMsg] = useState('');
  const [lastCreatedTx, setLastCreatedTx] = useState<Transaction | null>(null);
  const [errMsg, setErrMsg] = useState('');
  const [statementRow, setStatementRow] = useState<UnitArrearsRow | null>(null);
  const [receiptModalTx, setReceiptModalTx] = useState<Transaction | null>(null);
  const [rejectId, setRejectId] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  /** The request being approved or refused now, so a second tap does nothing. */
  const [reviewing, setReviewing] = useState('');
  const [showAllRequests, setShowAllRequests] = useState(false);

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
    if (!(await ask(`إرسال تذكير داخل التطبيق لـ ${late.length} وحدة عليها متأخرات؟`))) return;
    setReminding(true);
    setReminderMsg('');
    try {
      const n = await sendArrearsReminders(buildingId, late);
      setReminderMsg(`اتبعت ${num(n)} تذكير`);
    } catch (e) {
      setReminderMsg(`تعذّر الإرسال: ${errorText(e)}`);
    } finally {
      setReminding(false);
    }
  }

  async function approveRequest(req: PaymentRequest) {
    if (reviewing) return;
    setErrMsg('');
    setMsg('');
    setReviewing(req.id);
    let recorded = '';
    let claimed = false;
    try {
      await claimPaymentRequest(buildingId, req.id);
      claimed = true;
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
      recorded = created.receiptNumber;
      markPaymentRequestApproved(buildingId, req.id, created.receiptNumber, created.id, {
        name: actorName || 'مدير الاتحاد',
        role: 'مدير الاتحاد',
      });
      setLastCreatedTx(created);
      if (!(await opsSaved(buildingId))) throw new Error('');
      setMsg(`تم اعتماد تحويل وحدة ${req.unitNumber} وإصدار إيصال ${receiptLabel(created.receiptNumber)}`);
    } catch (err) {
      if (recorded) setErrMsg(`الدفعة اتسجلت بإيصال ${recorded}، بس التحويل لسه ظاهر إنه مستني. ما توافقش عليه تاني: ارفضه أو كلّم المدير التاني.`);
      else {
        if (claimed) await releasePaymentRequest(req.id).catch(() => undefined);
        setErrMsg(errorText(err, 'تعذّر اعتماد الطلب'));
      }
    } finally {
      setReviewing('');
    }
  }

  async function rejectRequest(req: PaymentRequest) {
    if (reviewing) return;
    setErrMsg('');
    setReviewing(req.id);
    try {
      await claimPaymentRequest(buildingId, req.id);
      rejectPaymentRequest(buildingId, req.id, rejectReason, { name: actorName || 'مدير الاتحاد', role: 'مدير الاتحاد' });
      setRejectId('');
      setRejectReason('');
    } catch (err) {
      setErrMsg(errorText(err));
    } finally {
      setReviewing('');
    }
  }

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>التحصيل</h1>
          <p className="page-head-sub">
            محسوب من {fmtMonth(arrears.startMonth)} لحد {fmtMonth(month)}
          </p>
        </div>
        <AdminOnly>
          <button type="button" className="primary large" onClick={() => setCollect({})}>
            سجّل تحصيل
          </button>
        </AdminOnly>
      </header>

      <details className="more period">
        <summary>تغيير الشهر أو بداية الحساب</summary>
        <div className="actions">
          <label>
            الشهر
            <MonthInput required value={month} onChange={setMonth} />
          </label>
          <label>
            بداية الحساب
            <MonthInput
              required
              value={startOverride || arrears.startMonth}
              max={month}
              onChange={(v) => setBillingStartMonth(buildingId, v)}
            />
          </label>
          {startOverride && (
            <button type="button" className="link" onClick={() => setBillingStartMonth(buildingId, '')}>
              رجّعها تلقائي
            </button>
          )}
        </div>
      </details>

      <SummaryCards
        itemsOverride={[
          {
            label: `اتحصّل في ${fmtMonth(month, false)}`,
            value: money(arrears.collectedThisMonth),
            hint: `من أصل ${money(arrears.expectedThisMonth)} (${num(arrears.collectionRateThisMonth)}٪)`,
            tone: arrears.collectionRateThisMonth >= 80 ? 'good' : 'warn',
          },
          {
            label: 'متأخر على السكان',
            value: money(arrears.totalResidencyArrears),
            hint: 'الاشتراك الشهري',
            tone: arrears.totalResidencyArrears > 0 ? 'bad' : 'good',
          },
          {
            label: 'متأخر على الملاك',
            value: money(arrears.totalOwnerArrears),
            hint: 'مساهمات الصيانة والمبنى',
            tone: arrears.totalOwnerArrears > 0 ? 'warn' : 'good',
          },
          {
            label: 'تحويلات مستنية مراجعة',
            value: num(pendingRequests.length),
            hint:
              arrears.delinquentUnitsCount > 0
                ? `${num(arrears.delinquentUnitsCount)} وحدة عليها متأخرات`
                : 'كل الوحدات مسددة بالكامل',
            tone: pendingRequests.length > 0 ? 'warn' : 'good',
          },
        ]}
      />

      {(pendingRequests.length > 0 || ops.paymentRequests.length > 0) && (
        <div className="panel inline" style={{ marginTop: '1.25rem' }}>
          <div className="section-head" style={{ marginTop: 0 }}>
            <h3 style={{ margin: 0 }}>تحويلات مستنية موافقتك ({num(pendingRequests.length)})</h3>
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
                        <strong className="proof-amount">{money(req.amount)}</strong> ·{' '}
                        {req.fundKey === 'building_obligations' ? 'مساهمة المالك' : 'الاشتراك الشهري'} · {fmtMonth(req.month)}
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
                          تم الاعتماد برقم إيصال: <span dir="ltr" className="mono">{receiptLabel(req.receiptNumber)}</span>
                        </p>
                      )}
                      {req.rejectionReason && <p className="small bad-text">سبب الرفض: {req.rejectionReason}</p>}
                      <AdminOnly>
                        {req.status === 'pending' && (
                          <div className="actions" style={{ marginTop: '0.6rem' }}>
                            <button type="button" className="primary" disabled={!!reviewing} onClick={() => approveRequest(req)}>
                              {reviewing === req.id ? 'جارٍ الحفظ...' : 'موافقة وإصدار إيصال'}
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
                                  disabled={!!reviewing}
                                  onClick={() => rejectRequest(req)}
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

      {(msg || errMsg) && (
        <div className="notice" role="status">
          {msg && <span className="ok">{msg}</span>}
          {errMsg && <span className="error">{errMsg}</span>}
          {lastCreatedTx && (
            <button type="button" className="quick-pay-btn" onClick={() => setReceiptModalTx(lastCreatedTx)}>
              عرض الإيصال
            </button>
          )}
        </div>
      )}

      <div className="section-head">
        <h3>الوحدات</h3>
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
      {arrears.rows.some((r) => r.cumulativeArrears > 0) && (
        <AdminOnly>
          <p style={{ margin: '0.5rem 0' }}>
            <button type="button" disabled={reminding} onClick={remindLate}>
              تذكير كل المتأخرين داخل التطبيق ({arrears.rows.filter((r) => r.cumulativeArrears > 0).length})
            </button>{' '}
            {reminderMsg && <span className="muted">{reminderMsg}</span>}
          </p>
        </AdminOnly>
      )}

      {visibleRows.length ? (
        <div className="table-wrap">
          <table className="units-table dues-table">
            <thead>
              <tr>
                <th>الوحدة</th>
                <th className="num">دفع الشهر ده</th>
                <th className="num">على الساكن</th>
                <th className="num">على المالك</th>
                <th className="num">الإجمالي</th>
                <th>الحالة</th>
                <th className="no-print">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((r) => {
                const statusLabel =
                  r.cumulativeArrears === 0 && r.monthState === 'paid'
                    ? 'خالصة'
                    : r.monthState === 'paid'
                      ? 'دفع الشهر وعليه قديم'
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

                return (
                  <tr key={r.unitNumber}>
                    <td className="c-unit">
                      <strong>وحدة {r.unitNumber}</strong>
                      <small>
                        {UNIT_TYPE_LABEL[r.unitType]} · {UNIT_OCCUPANCY_LABEL[r.occupancy]}
                      </small>
                    </td>
                    <td className="num c-paid">{r.paidThisMonth ? money(r.paidThisMonth) : '—'}</td>
                    <td className={`num c-res ${r.residencyArrears > 0 ? 'bad-text' : 'muted'}`}>
                      {r.residencyArrears > 0 ? money(r.residencyArrears) : '٠ ج.م'}
                    </td>
                    <td className={`num c-own ${r.ownerArrears > 0 ? 'warn-text' : 'muted'}`}>
                      {r.ownerArrears > 0 ? money(r.ownerArrears) : '٠ ج.م'}
                    </td>
                    <td className={`num c-total ${r.cumulativeArrears > 0 ? 'bad-text' : 'ok'}`}>
                      {r.cumulativeArrears > 0 ? (
                        <>
                          {money(r.cumulativeArrears)}
                          <small>
                            {num(r.overdueMonths)} {r.overdueMonths === 1 ? 'شهر' : 'شهور'}
                          </small>
                        </>
                      ) : (
                        '٠ ج.م'
                      )}
                    </td>
                    <td className="c-status">
                      <span className={`tag ${statusClass}`}>{statusLabel}</span>
                    </td>
                    <td className="no-print row-actions c-actions">
                      <div className="actions">
                        <button type="button" className="link" onClick={() => setStatementRow(r)}>
                          كشف حساب
                        </button>
                        <AdminOnly>
                          <button type="button" className="quick-pay-btn" onClick={() => setCollect({ unit: r.unitNumber })}>
                            تحصيل
                          </button>
                          {unitReminders(r, building, month, phones[r.unitNumber]).map((w) => (
                            <a key={w.who} className="wa-btn" href={w.url} target="_blank" rel="noreferrer">
                              {w.who ? `تذكير ${w.who}` : 'تذكير واتساب'}
                            </a>
                          ))}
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

      <h3>اللي اتحصّل في {fmtMonth(month)}</h3>
      <TxTable rows={incomesThisMonth} />

      {collect && (
        <CollectSheet rows={arrears.rows} month={month} unit={collect.unit} fund={collect.fund} onClose={() => setCollect(null)} />
      )}

      {statementRow && (
        <UnitStatementModal
          row={statementRow}
          building={building}
          transactions={allTransactions}
          categories={list}
          txMeta={ops.txMeta}
          specialAssessments={ops.specialAssessments}
          exemptions={ops.itemExemptions}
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
