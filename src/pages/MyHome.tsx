import { useState, type FormEvent } from 'react';
import buildingFacadeImg from '../assets/images/building_facade_default_1796933964826.jpg';
import { ReceiptModal } from '../components/ReceiptModal';
import { SummaryCards } from '../components/SummaryCards';
import { UnitStatementModal } from '../components/UnitStatementModal';
import { api, useQuery } from '../data';
import { useBuilding, useBuildingPhoto, useCategories, useTransactions, useUnits } from '../hooks';
import { computeUnitArrears, getBillingStartMonth, unitPublicUrl } from '../services/arrears';
import { money } from '../services/export';
import { summarize, summarizeByFund } from '../services/reports';
import {
  defaultVaultForMethod,
  fileToDataUrl,
  hasDuplicateReference,
  submitPaymentRequest,
  useBuildingOps,
} from '../services/unionOps';
import { useSession } from '../store/session';
import {
  OCCUPANT_LABEL,
  PAYMENT_METHOD_LABEL,
  PAYMENT_REQ_STATUS_LABEL,
  STATUS_LABEL,
  UNIT_OCCUPANCY_LABEL,
  UNIT_TYPE_LABEL,
  type CategoryKey,
  type PaymentMethod,
  type Transaction,
} from '../types';
import { useToday } from '../lib/today';

/** Home screen for residents / owners / tenants: separates residency operating dues from owners' building fund + proof upload & QR receipts. */
export function MyHome() {
  const building = useBuilding();
  const photo = useBuildingPhoto();
  const { buildingId, buildings, name: userName } = useSession();
  const ops = useBuildingOps(buildingId);
  const me = buildings.find((b) => b.id === buildingId);
  const unit = me?.unitNumber ?? (buildings.length ? undefined : '1'); // local demo: unit 1
  const units = useUnits();
  const { list: categories, name: catName } = useCategories();
  const all = useTransactions();
  const { month } = useToday();

  const arrears = computeUnitArrears({
    units,
    transactions: all,
    categories,
    specialAssessments: ops.specialAssessments,
    targetMonth: month,
    startMonth: getBillingStartMonth(buildingId),
  });
  const funds = summarizeByFund(all, categories, ops.financeConfig);
  const myRow = arrears.rows.find((r) => r.unitNumber === unit);
  const fee = myRow?.monthlyFee ?? 0;
  const ownerFee = myRow?.ownerFee ?? 0;
  const paidThisMonth = myRow?.paidThisMonth ?? 0;
  const residencyArrears = myRow?.residencyArrears ?? 0;
  const ownerArrears = myRow?.ownerArrears ?? 0;
  const cumulativeArrears = myRow?.cumulativeArrears ?? 0;
  const overdueMonths = myRow?.overdueMonths ?? 0;

  const mine = all.filter((t) => t.type === 'income' && t.unitNumber === unit);
  const myRequests = ops.paymentRequests.filter((r) => r.unitNumber === unit);
  const announcements = useQuery(() => api.listAnnouncements(buildingId), [buildingId], []);
  const state =
    paidThisMonth === 0 ? 'لم تُسجَّل دفعة' : fee + ownerFee > 0 && paidThisMonth < fee + ownerFee ? 'مدفوع جزئياً' : 'مدفوع';
  const isTenant = me?.occupantType === 'tenant';

  const [showProofForm, setShowProofForm] = useState(false);
  const [proofFund, setProofFund] = useState<CategoryKey>('internal_residents');
  const [proofAmount, setProofAmount] = useState(0);
  const [proofMethod, setProofMethod] = useState<PaymentMethod>('instapay');
  const [proofRef, setProofRef] = useState('');
  const [proofNotes, setProofNotes] = useState('');
  const [proofFile, setProofFile] = useState<{ dataUrl: string; name: string } | null>(null);
  const [proofMsg, setProofMsg] = useState('');
  const [proofErr, setProofErr] = useState('');
  const [statementOpen, setStatementOpen] = useState(false);
  const [receiptTx, setReceiptTx] = useState<Transaction | null>(null);

  const suggestedAmount = proofFund === 'building_obligations' ? ownerArrears || ownerFee : residencyArrears || fee;
  const finCfg = ops.financeConfig;
  const hasPaymentChannels = Boolean(finCfg.instapayHandle || finCfg.vodafoneCashNumber || finCfg.bankAccountInfo);
  const publicLink = building && myRow ? unitPublicUrl(building.id, myRow.unitNumber, myRow.accessCode) : '';

  async function onPickProof(file?: File) {
    setProofErr('');
    if (!file) return setProofFile(null);
    try {
      const dataUrl = await fileToDataUrl(file);
      setProofFile({ dataUrl, name: file.name });
    } catch (e) {
      setProofErr(e instanceof Error ? e.message : 'تعذّر قراءة الصورة');
    }
  }

  function submitProof(e: FormEvent) {
    e.preventDefault();
    setProofMsg('');
    setProofErr('');
    if (!unit) return setProofErr('لم يتم تحديد رقم وحدة لحسابك');
    const finalAmt = proofAmount || suggestedAmount;
    if (!(finalAmt > 0)) return setProofErr('أدخل مبلغ السداد');
    if (proofRef.trim() && hasDuplicateReference(buildingId, proofRef)) {
      return setProofErr('رقم المرجع مسجّل من قبل؛ يرجى التأكد من رقم العملية.');
    }
    submitPaymentRequest(buildingId, {
      unitNumber: unit,
      fundKey: proofFund,
      amount: finalAmt,
      paymentMethod: proofMethod,
      vault: defaultVaultForMethod(proofMethod),
      referenceCode: proofRef.trim(),
      month,
      notes: proofNotes.trim(),
      submittedBy: userName || `ساكن وحدة ${unit}`,
      proofDataUrl: proofFile?.dataUrl,
      proofName: proofFile?.name,
    });
    setProofMsg('تم إرسال إثبات السداد للمراجعة وسيتم إصدار الإيصال فور الاعتماد.');
    setProofAmount(0);
    setProofRef('');
    setProofNotes('');
    setProofFile(null);
    setShowProofForm(false);
  }

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>{building?.name ?? 'عمارتي'}</h1>
          <p className="page-head-sub">{building?.address ?? 'بوابة الساكن'}</p>
        </div>
        {myRow && (
          <div className="actions">
            <button type="button" onClick={() => setStatementOpen(true)}>
              كشف حساب وحدتي
            </button>
            <button type="button" className="primary" onClick={() => setShowProofForm((v) => !v)}>
              {showProofForm ? 'إخفاء نموذج التحويل' : 'إرسال إثبات سداد / تحويل'}
            </button>
          </div>
        )}
      </header>

      <div className="hero">
        <div className="building-photo-wrap">
          <img
            className="building-photo"
            src={photo || buildingFacadeImg}
            alt={building?.name ?? 'صورة العمارة'}
            referrerPolicy="no-referrer"
          />
        </div>
        <div className="panel">
          <div className="section-head" style={{ margin: '0 0 0.5rem' }}>
            <h3 style={{ margin: 0 }}>
              {myRow ? UNIT_TYPE_LABEL[myRow.unitType] : 'شقتي'} {unit ? `رقم ${unit}` : ''}
            </h3>
            <span className="muted small">
              {me?.occupantType ? OCCUPANT_LABEL[me.occupantType] : myRow ? UNIT_OCCUPANCY_LABEL[myRow.occupancy] : ''}
            </span>
          </div>
          <p>
            اشتراك الإقامة والتشغيل (على الشاغل):{' '}
            <strong className="num">{fee ? money(fee) : 'لم يُحدد بعد'}</strong>
            {residencyArrears > 0 ? (
              <span className="bad-text num"> · متأخر: {money(residencyArrears)}</span>
            ) : (
              <span className="ok small"> · منتظم</span>
            )}
          </p>
          <p>
            مساهمة العمارة والأصول (على المالك):{' '}
            <strong className="num">{ownerFee ? money(ownerFee) : 'غير مفروضة'}</strong>
            {isTenant && <span className="muted small"> (للاطلاع — تخص صاحب العقار)</span>}
            {!isTenant && (ownerFee > 0 || ownerArrears > 0) && (
              ownerArrears > 0 ? (
                <span className="warn-text num"> · متأخر: {money(ownerArrears)}</span>
              ) : (
                <span className="ok small"> · منتظم</span>
              )
            )}
          </p>
          <p>
            سداد شهر {month}:{' '}
            <span className={`tag ${state === 'مدفوع' ? 'Paid' : state === 'مدفوع جزئياً' ? 'Partial' : 'Unpaid'}`}>
              {state}
            </span>
            {paidThisMonth > 0 && <span className="num"> · {money(paidThisMonth)}</span>}
          </p>
          <div style={{ marginTop: '0.85rem', paddingTop: '0.85rem', borderTop: '1px solid var(--line)' }}>
            {cumulativeArrears > 0 ? (
              <p className="bad-text num" style={{ margin: 0 }}>
                إجمالي المتأخرات التراكمية على الوحدة (منذ {arrears.startMonth}): {money(cumulativeArrears)} (عن{' '}
                {overdueMonths} {overdueMonths === 1 ? 'شهر' : 'شهور'})
              </p>
            ) : (
              <p className="ok" style={{ margin: 0 }}>
                الموقف التراكمي: لا توجد متأخرات سابقة
              </p>
            )}
            {publicLink && (
              <p className="small muted" style={{ marginTop: '0.4rem', marginBottom: 0 }}>
                رمز السداد السريع للوحدة: <span dir="ltr" className="mono">{myRow?.accessCode}</span>
              </p>
            )}
          </div>
        </div>
      </div>

      {proofMsg && <p className="ok" style={{ marginTop: '0.9rem' }}>{proofMsg}</p>}

      {showProofForm && (
        <form className="panel inline" style={{ marginTop: '1rem' }} onSubmit={submitProof}>
          <h3 style={{ marginTop: 0 }}>إرسال صورة تحويل / إيصال سداد للاعتماد</h3>
          {hasPaymentChannels && (
            <div className="panel" style={{ background: 'var(--bg)', marginBottom: '1rem', padding: '0.85rem 1rem' }}>
              <strong className="small">قنوات السداد الرسمية للعمارة:</strong>
              <p className="small muted" style={{ margin: '0.25rem 0 0' }}>
                {[
                  finCfg.instapayHandle && `إنستاباي: ${finCfg.instapayHandle}`,
                  finCfg.vodafoneCashNumber && `محفظة إلكترونية: ${finCfg.vodafoneCashNumber}`,
                  finCfg.bankAccountInfo && `بنكي: ${finCfg.bankAccountInfo}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          )}
          <div className="grid4">
            <label>
              الصندوق المستحق
              <select value={proofFund} onChange={(e) => setProofFund(e.target.value as CategoryKey)}>
                <option value="internal_residents">صندوق الإقامة والتشغيل (الشاغل)</option>
                <option value="building_obligations">صندوق العمارة والأصول (المالك)</option>
              </select>
            </label>
            <label>
              المبلغ المحوّل (ج.م)
              <input
                type="number"
                min="1"
                step="0.01"
                value={proofAmount || suggestedAmount || ''}
                onChange={(e) => setProofAmount(Number(e.target.value))}
              />
            </label>
            <label>
              طريقة الدفع
              <select value={proofMethod} onChange={(e) => setProofMethod(e.target.value as PaymentMethod)}>
                {(Object.keys(PAYMENT_METHOD_LABEL) as PaymentMethod[]).map((k) => (
                  <option key={k} value={k}>
                    {PAYMENT_METHOD_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              رقم العملية المرجعي (اختياري)
              <input dir="ltr" placeholder="مثال: IP-774012" value={proofRef} onChange={(e) => setProofRef(e.target.value)} />
            </label>
            <label>
              ملاحظات (اختياري)
              <input placeholder="اشتراك شهر..." value={proofNotes} onChange={(e) => setProofNotes(e.target.value)} />
            </label>
            <label>
              صورة الإيصال / لقطة التحويل
              <input type="file" accept="image/*" onChange={(e) => onPickProof(e.target.files?.[0])} />
            </label>
          </div>
          {proofErr && <p className="error">{proofErr}</p>}
          <div className="actions">
            <button type="submit" className="primary">
              إرسال للاعتماد
            </button>
            <button type="button" onClick={() => setShowProofForm(false)}>
              إلغاء
            </button>
          </div>
        </form>
      )}

      {myRequests.length > 0 && (
        <>
          <h3>طلبات اعتماد السداد الخاصة بوحدتي</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>التاريخ</th>
                  <th>الصندوق</th>
                  <th>الطريقة</th>
                  <th className="num">المبلغ</th>
                  <th>الحالة</th>
                  <th>رقم الإيصال / الملاحظة</th>
                </tr>
              </thead>
              <tbody>
                {myRequests.map((r) => (
                  <tr key={r.id}>
                    <td className="num">{r.createdAt.slice(0, 10)}</td>
                    <td>{r.fundKey === 'building_obligations' ? 'العمارة والملاك' : 'الإقامة والتشغيل'}</td>
                    <td className="small">{PAYMENT_METHOD_LABEL[r.paymentMethod]}</td>
                    <td className="num">{money(r.amount)}</td>
                    <td>
                      <span
                        className={`tag ${
                          r.status === 'approved' ? 'Paid' : r.status === 'rejected' ? 'Unpaid' : 'Partial'
                        }`}
                      >
                        {PAYMENT_REQ_STATUS_LABEL[r.status]}
                      </span>
                    </td>
                    <td className="small">
                      {r.receiptNumber ? (
                        <span dir="ltr" className="mono ok">
                          {r.receiptNumber}
                        </span>
                      ) : (
                        r.rejectionReason || r.notes || 'قيد مراجعة أمين الصندوق'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h3>مدفوعاتي وإيصالاتي</h3>
      {mine.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>رقم الإيصال</th>
                <th>البيان</th>
                <th>الصندوق / الفئة</th>
                <th className="num">المبلغ</th>
                <th>الحالة</th>
                <th>الإيصال</th>
              </tr>
            </thead>
            <tbody>
              {mine.map((t) => {
                const m = ops.txMeta[t.id];
                return (
                  <tr key={t.id}>
                    <td className="num">{t.date}</td>
                    <td dir="ltr" className="mono small">
                      {m?.receiptNumber ?? '—'}
                    </td>
                    <td>{t.description}</td>
                    <td>{catName(t.categoryId)}</td>
                    <td className="num">{money(t.amount)}</td>
                    <td>
                      <span className={`tag ${t.status}`}>{STATUS_LABEL[t.status]}</span>
                    </td>
                    <td>
                      {t.status === 'Paid' ? (
                        <button type="button" className="quick-pay-btn" onClick={() => setReceiptTx(t)}>
                          إيصال QR
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty-state">
          <p>لا توجد مدفوعات مسجّلة لوحدتك حتى الآن.</p>
        </div>
      )}

      <h3>حسابات العمارة والصندوقان المستقلان</h3>
      <SummaryCards s={summarize(all, finCfg.residencyOpeningBalance + finCfg.buildingOpeningBalance)} />
      <div className="two-col even" style={{ marginTop: '1rem' }}>
        <div className="panel">
          <h4>صندوق الإقامة والتشغيل اليومي</h4>
          <p className="num">
            افتتاحي: {money(funds.residency.opening)} · الإيرادات: {money(funds.residency.income)} · المصروفات:{' '}
            {money(funds.residency.expense)} · الرصيد:{' '}
            <strong className={funds.residency.balance < 0 ? 'bad-text' : 'ok'}>
              {money(funds.residency.balance)}
            </strong>
          </p>
        </div>
        <div className="panel">
          <h4>صندوق العمارة والأصول (الملاك)</h4>
          <p className="num">
            افتتاحي: {money(funds.building.opening)} · الإيرادات: {money(funds.building.income)} · المصروفات:{' '}
            {money(funds.building.expense)} · الرصيد:{' '}
            <strong className={funds.building.balance < 0 ? 'bad-text' : 'ok'}>
              {money(funds.building.balance)}
            </strong>
          </p>
        </div>
      </div>

      <h3>الإعلانات</h3>
      {announcements.map((a) => (
        <article key={a.id} className="announcement">
          <strong>{a.title}</strong>
          <span className="muted small"> · {a.date}</span>
          <p>{a.body}</p>
        </article>
      ))}
      {!announcements.length && (
        <div className="empty-state">
          <p>لا توجد إعلانات منشورة حالياً.</p>
        </div>
      )}

      {statementOpen && myRow && (
        <UnitStatementModal
          row={myRow}
          building={building}
          transactions={all}
          categories={categories}
          txMeta={ops.txMeta}
          specialAssessments={ops.specialAssessments}
          startMonth={arrears.startMonth}
          targetMonth={month}
          monthsCount={arrears.monthsCount}
          onOpenReceipt={(tx) => setReceiptTx(tx)}
          onClose={() => setStatementOpen(false)}
        />
      )}

      {receiptTx && (
        <ReceiptModal
          tx={receiptTx}
          meta={ops.txMeta[receiptTx.id]}
          building={building}
          categoryName={catName(receiptTx.categoryId)}
          unitAccessCode={myRow?.accessCode}
          onClose={() => setReceiptTx(null)}
        />
      )}
    </section>
  );
}
