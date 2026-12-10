import { useRef, useState, type FormEvent } from 'react';
import { AdminOnly } from '../components/Can';
import { SummaryCards } from '../components/SummaryCards';
import { TxTable } from '../components/TxTable';
import { useBuilding, useCategories, useTransactions, useUnits } from '../hooks';
import {
  buildWhatsAppReminderUrl,
  computeUnitArrears,
  getBillingStartMonth,
  getUnitPhones,
  setBillingStartMonth,
} from '../services/arrears';
import { money } from '../services/export';
import { addPayment } from '../services/transactions';
import { useSession } from '../store/session';
import { UNIT_OCCUPANCY_LABEL } from '../types';

type ArrearsFilter = 'all' | 'delinquent' | 'paid';

export function Payments() {
  const { list, idOf } = useCategories();
  const { buildingId, userId } = useSession();
  const building = useBuilding();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [startOverride, setStartOverride] = useState(() => getBillingStartMonth(buildingId));
  const [filterTab, setFilterTab] = useState<ArrearsFilter>('all');

  const unitRows = useUnits();
  const allTransactions = useTransactions();
  const incomesThisMonth = allTransactions.filter((t) => t.type === 'income' && t.date.startsWith(month));

  const arrears = computeUnitArrears({
    units: unitRows,
    transactions: allTransactions,
    categories: list,
    targetMonth: month,
    startMonth: startOverride,
  });
  const phones = getUnitPhones(buildingId);

  const residencyCatId = idOf('internal_residents');
  const ownerCatId = idOf('building_obligations');

  const [form, setForm] = useState({ unitNumber: '1', amount: 0, categoryId: '' });
  const [receipt, setReceipt] = useState<File | undefined>();
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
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

  function handleStartChange(val: string) {
    setStartOverride(val);
    setBillingStartMonth(buildingId, val);
  }

  function quickFillPayment(unitNumber: string, suggestedAmount: number, categoryId: string) {
    setForm({ unitNumber, amount: suggestedAmount, categoryId });
    setMsg('');
    setErrMsg('');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    setErrMsg('');
    try {
      await addPayment(
        {
          ...form,
          amount: form.amount || defaultUnitFee,
          categoryId: selectedCatId,
          buildingId,
          month,
          userId,
        },
        receipt,
      );
      setMsg(`تم تسجيل ${isOwnerSelected ? 'مساهمة ملاك' : 'دفعة إقامة'} شقة ${form.unitNumber}`);
      setForm((f) => ({ ...f, amount: 0 }));
      setReceipt(undefined);
      (e.target as HTMLFormElement).reset();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'حدث خطأ');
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
            hint: 'تخص صاحب العقار والصيانة الكبرى',
            tone: arrears.totalOwnerArrears > 0 ? 'warn' : 'good',
          },
          {
            label: 'إجمالي المتأخرات التراكمية',
            value: money(arrears.totalCumulativeArrears),
            hint:
              arrears.delinquentUnitsCount > 0
                ? `${arrears.delinquentUnitsCount} شقة عليها متأخرات`
                : 'كل الشقق مسددة بالكامل',
            tone: arrears.totalCumulativeArrears > 0 ? 'bad' : 'good',
          },
        ]}
      />

      <AdminOnly>
        <form ref={formRef} className="panel inline" onSubmit={submit} style={{ marginTop: '1.25rem' }}>
          <h3 style={{ marginTop: 0 }}>تسجيل دفعة من شقة</h3>
          <div className="grid4">
            <label>
              الشقة
              <select value={form.unitNumber} onChange={(e) => setForm({ ...form, unitNumber: e.target.value, amount: 0 })}>
                {units.map((u) => (
                  <option key={u} value={u}>
                    شقة {u}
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
              إيصال (اختياري)
              <input type="file" accept="image/*,application/pdf" onChange={(e) => setReceipt(e.target.files?.[0])} />
            </label>
          </div>
          <div className="actions">
            <button className="primary">تسجيل الدفعة</button>
            {msg && <span className="ok">{msg}</span>}
            {errMsg && <span className="error">{errMsg}</span>}
          </div>
        </form>
      </AdminOnly>

      <div className="section-head">
        <h3>موقف الشقق والمتأخرات التراكمية</h3>
        <div className="tabs" role="tablist" aria-label="تصفية الشقق">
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

      {visibleRows.length ? (
        <div className="table-wrap">
          <table className="units-table">
            <thead>
              <tr>
                <th>الشقة</th>
                <th>الإشغال</th>
                <th className="num">المدفوع ({month})</th>
                <th className="num">متأخر الإقامة (الشاغل)</th>
                <th className="num">متأخر العمارة (المالك)</th>
                <th className="num">الإجمالي المتراكم</th>
                <th>الحالة</th>
                <AdminOnly>
                  <th className="no-print">إجراءات</th>
                </AdminOnly>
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
                        : r.monthlyFee + r.ownerFee === 0
                          ? 'غير محدد'
                          : 'لم يدفع';
                const statusClass =
                  r.cumulativeArrears === 0 && r.monthState === 'paid'
                    ? 'Paid'
                    : r.monthState === 'partial' || r.monthState === 'paid'
                      ? 'Partial'
                      : 'Unpaid';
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
                        phone: phones[r.unitNumber],
                      })
                    : '';

                return (
                  <tr key={r.unitNumber}>
                    <td className="num">شقة {r.unitNumber}</td>
                    <td className="small muted">{UNIT_OCCUPANCY_LABEL[r.occupancy]}</td>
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
                    <AdminOnly>
                      <td className="no-print row-actions">
                        <div className="actions">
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
                          {r.cumulativeArrears > 0 ? (
                            <a className="wa-btn" href={waUrl} target="_blank" rel="noreferrer">
                              تذكير واتساب
                            </a>
                          ) : (
                            <span className="muted small">—</span>
                          )}
                        </div>
                      </td>
                    </AdminOnly>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty-state">
          <p>لا توجد شقق مطابقة لهذا التصنيف.</p>
        </div>
      )}

      <h3>إيرادات شهر {month}</h3>
      <TxTable rows={incomesThisMonth} />
    </section>
  );
}
