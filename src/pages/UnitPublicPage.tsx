import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ReceiptModal } from '../components/ReceiptModal';
import { api, useQuery } from '../data';
import {
  computeUnitArrears,
  getBillingStartMonth,
  getUnitMetaMap,
} from '../services/arrears';
import { fmtDay, fmtMonth } from '../lib/dates';
import { itemInfo } from '../services/expenseItems';
import { money } from '../services/export';
import { fetchUnitStatement, opsAreRemote, opsFromStatement, useBuildingOps, type UnitStatement } from '../services/unionOps';
import {
  PAYMENT_METHOD_LABEL,
  UNIT_OCCUPANCY_LABEL,
  UNIT_TYPE_LABEL,
  type Transaction,
} from '../types';
import { useToday } from '../lib/today';
import { receiptLabel } from '../types';
import { ThemeButton } from '../components/Theme';

/** Public, read-only unit statement & payment instructions page (no login required, unlocked via unit accessCode). */
export function UnitPublicPage() {
  const { buildingId = '', unitNumber = '', code = '' } = useParams();
  // On Supabase the page reads everything through one server function that checks the unit's access code,
  // so it works on any device without signing in. Locally it reads this browser's demo data.
  const statement = useQuery(
    () => (opsAreRemote ? fetchUnitStatement(buildingId, unitNumber, code) : Promise.resolve(null)),
    [buildingId, unitNumber, code],
    undefined as UnitStatement | null | undefined,
  );
  const localBuilding = useQuery(
    () => (!opsAreRemote && buildingId ? api.getBuilding(buildingId) : Promise.resolve(undefined)),
    [buildingId],
    undefined,
  );
  const localCategories = useQuery(() => (opsAreRemote ? Promise.resolve([]) : api.listCategories()), [], []);
  const localTransactions = useQuery(
    () => (!opsAreRemote && buildingId ? api.listTransactions(buildingId) : Promise.resolve([])),
    [buildingId],
    [],
  );
  const localUnits = useQuery(
    () => (!opsAreRemote && buildingId ? api.listUnits(buildingId) : Promise.resolve([])),
    [buildingId],
    [],
  );
  const localOps = useBuildingOps(opsAreRemote ? '' : buildingId);

  const building = opsAreRemote ? statement?.building : localBuilding;
  const categories = opsAreRemote ? (statement?.categories ?? []) : localCategories;
  const transactions = opsAreRemote ? (statement?.transactions ?? []) : localTransactions;
  const savedUnits = opsAreRemote
    ? statement?.unit
      ? [{ id: '', buildingId, unitNumber, areaM2: Number(statement.unit.areaM2), monthlyFee: Number(statement.unit.monthlyFee) }]
      : []
    : localUnits;
  const ops = opsAreRemote && statement ? opsFromStatement(statement) : localOps;

  const [copiedKey, setCopiedKey] = useState('');
  const [receiptTx, setReceiptTx] = useState<Transaction | null>(null);

  const { month } = useToday();
  if (opsAreRemote && statement === undefined) return <p className="center">جارٍ التحميل...</p>;

  if (!building) {
    return (
      <div className="auth">
        <div className="panel">
          <img src="/logo.svg" alt="" className="auth-logo" />
          <h2>بيانات الوحدة غير متاحة</h2>
          <p className="muted">تأكد من الرابط أو اطلب رابطًا جديدًا من إدارة العمارة.</p>
          <Link to="/">الصفحة الرئيسية</Link>
        </div>
      </div>
    );
  }

  const metaMap = opsAreRemote ? (statement ? { [unitNumber]: statement.details } : {}) : getUnitMetaMap(buildingId);
  const saved = savedUnits.find((u) => u.unitNumber === unitNumber);
  const m = metaMap[unitNumber];

  const arrears = computeUnitArrears({
    units: [
      {
        buildingId,
        unitNumber,
        areaM2: saved?.areaM2 ?? 0,
        monthlyFee: saved?.monthlyFee ?? 0,
        ownerFee: m?.ownerFee ?? 0,
        occupancy: m?.occupancy ?? 'owner_occupied',
        unitType: m?.unitType ?? 'apartment',
        residencyOpeningArrears: m?.residencyOpeningArrears ?? 0,
        ownerOpeningArrears: m?.ownerOpeningArrears ?? 0,
        accessCode: m?.accessCode,
      },
    ],
    transactions,
    categories,
    specialAssessments: ops.specialAssessments,
    feeHistory: ops.feeHistory,
    targetMonth: month,
    startMonth: opsAreRemote ? ops.billingStart : getBillingStartMonth(buildingId),
  });

  const row = arrears.rows[0];
  if (!row || row.accessCode.toUpperCase() !== code.toUpperCase()) {
    return (
      <div className="auth">
        <div className="panel">
          <img src="/logo.svg" alt="" className="auth-logo" />
          <h2>رمز الوحدة غير صحيح</h2>
          <p className="muted">يرجى طلب رابط كشف الحساب المحدّث من رئيس الاتحاد أو أمين الصندوق.</p>
          <Link to="/">الصفحة الرئيسية</Link>
        </div>
      </div>
    );
  }

  const unitTx = transactions
    .filter((t) => t.type === 'income' && t.unitNumber === unitNumber)
    .sort((a, b) => b.date.localeCompare(a.date));
  const catName = (id: string) => categories.find((c) => c.id === id)?.name ?? '—';
  const fin = ops.financeConfig;

  async function copy(key: string, value: string) {
    await navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1500);
  }

  return (
    <div className="shared">
      <header className="shared-head">
        <Link to="/" className="pub-brand">
          اتحاد الشاغلين
        </Link>
        <div className="actions no-print">
          <ThemeButton />
          <button type="button" onClick={() => window.print()}>
            طباعة أو حفظ كملف
          </button>
          <Link to="/login" className="pub-cta-link">
            دخول الأعضاء
          </Link>
        </div>
      </header>

      <main className="shared-body">
        <h1>
          {building.name} — {UNIT_TYPE_LABEL[row.unitType]} رقم {row.unitNumber}
        </h1>
        <p className="muted">
          {building.address && <>{building.address} · </>}
          {UNIT_OCCUPANCY_LABEL[row.occupancy]} · الموقف المالي حتى {fmtMonth(month)}
        </p>

        <div className="cards" style={{ marginTop: '1rem', marginBottom: '1.25rem' }}>
          <div className={`card ${row.residencyArrears > 0 ? 'bad' : 'good'}`}>
            <span>مستحقات الإقامة (الشاغل)</span>
            <strong className="num">{money(row.residencyArrears)}</strong>
            <small className="num">الاشتراك الشهري: {money(row.monthlyFee)}</small>
          </div>
          <div className={`card ${row.ownerArrears > 0 ? 'warn' : 'good'}`}>
            <span>مستحقات العمارة (المالك)</span>
            <strong className="num">{money(row.ownerArrears)}</strong>
            <small className="num">المساهمة الشهرية: {money(row.ownerFee)}</small>
          </div>
          <div className={`card ${row.cumulativeArrears > 0 ? 'bad' : 'good'}`}>
            <span>إجمالي المستحق للوحدة</span>
            <strong className="num">{money(row.cumulativeArrears)}</strong>
            <small>
              {row.overdueMonths > 0 ? `عن ${row.overdueMonths} ${row.overdueMonths === 1 ? 'شهر' : 'شهور'}` : 'خالص السداد'}
            </small>
          </div>
          <div className="card">
            <span>المدفوع هذا الشهر</span>
            <strong className="num">{money(row.paidThisMonth)}</strong>
            <small className="num">الإجمالي المسدّد: {money(row.totalPaid)}</small>
          </div>
        </div>

        {(fin.instapayHandle || fin.vodafoneCashNumber || fin.bankAccountInfo) && (
          <div className="panel inline">
            <h3 style={{ marginTop: 0 }}>بيانات السداد الرسمية للعمارة</h3>
            <div className="grid4 pay-channels">
              {fin.instapayHandle && (
                <div>
                  <span className="small muted">إنستاباي</span>
                  <div className="actions" style={{ marginTop: '0.25rem' }}>
                    <strong dir="ltr" className="mono">
                      {fin.instapayHandle}
                    </strong>
                    <button type="button" className="link" onClick={() => copy('ip', fin.instapayHandle)}>
                      {copiedKey === 'ip' ? 'تم النسخ ✓' : 'نسخ'}
                    </button>
                  </div>
                </div>
              )}
              {fin.vodafoneCashNumber && (
                <div>
                  <span className="small muted">محفظة إلكترونية</span>
                  <div className="actions" style={{ marginTop: '0.25rem' }}>
                    <strong dir="ltr" className="mono">
                      {fin.vodafoneCashNumber}
                    </strong>
                    <button type="button" className="link" onClick={() => copy('vc', fin.vodafoneCashNumber)}>
                      {copiedKey === 'vc' ? 'تم النسخ ✓' : 'نسخ'}
                    </button>
                  </div>
                </div>
              )}
              {fin.bankAccountInfo && (
                <div>
                  <span className="small muted">تحويل بنكي</span>
                  <div className="actions" style={{ marginTop: '0.25rem' }}>
                    <strong>{fin.bankAccountInfo}</strong>
                    <button type="button" className="link" onClick={() => copy('bk', fin.bankAccountInfo)}>
                      {copiedKey === 'bk' ? 'تم النسخ ✓' : 'نسخ'}
                    </button>
                  </div>
                </div>
              )}
            </div>
            <p className="small muted" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
              بعد التحويل يمكنك إرسال صورة الإيصال عبر واتساب لإدارة العمارة ({building.adminContact || 'رئيس الاتحاد'}) لتحديث الإيصال برقم مرجعي.
            </p>
          </div>
        )}

        {ops.itemExemptions.length > 0 && (
          <p className="muted">الوحدة مستثناة من: {[...new Set(ops.itemExemptions.flatMap((x) => x.items))].map((i) => itemInfo(i).label).join('، ')}</p>
        )}

        {ops.specialAssessments.some((sa) => (sa.perUnit[unitNumber] ?? 0) > 0) && (
          <>
            <h3>مطالبات استثنائية معتمدة على المالك</h3>
            <div className="table-wrap" style={{ marginBottom: '1.25rem' }}>
              <table>
                <thead>
                  <tr>
                    <th>التاريخ</th>
                    <th>البيان</th>
                    <th className="num">النصيب المستحق</th>
                  </tr>
                </thead>
                <tbody>
                  {ops.specialAssessments
                    .filter((sa) => (sa.perUnit[unitNumber] ?? 0) > 0)
                    .map((sa) => (
                      <tr key={sa.id}>
                        <td className="num">{sa.date}</td>
                        <td>{sa.title}</td>
                        <td className="num">{money(sa.perUnit[unitNumber] ?? 0)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <h3>سجل مدفوعات وإيصالات الوحدة ({unitTx.length})</h3>
        {unitTx.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>التاريخ</th>
                  <th>رقم الإيصال</th>
                  <th>البيان</th>
                  <th>الصندوق</th>
                  <th>الطريقة</th>
                  <th className="num">المبلغ</th>
                  <th className="no-print">الإيصال</th>
                </tr>
              </thead>
              <tbody>
                {unitTx.map((t) => {
                  const meta = ops.txMeta[t.id];
                  return (
                    <tr key={t.id}>
                      <td className="num">{fmtDay(t.date)}</td>
                      <td dir="ltr" className="mono small">
                        {meta?.receiptNumber ? receiptLabel(meta.receiptNumber) : '—'}
                      </td>
                      <td>{t.description}</td>
                      <td>{catName(t.categoryId)}</td>
                      <td className="small">
                        {meta?.paymentMethod ? PAYMENT_METHOD_LABEL[meta.paymentMethod] : 'كاش'}
                      </td>
                      <td className="num">{money(t.amount)}</td>
                      <td className="no-print">
                        <button type="button" className="quick-pay-btn" onClick={() => setReceiptTx(t)}>
                          عرض الإيصال
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <p>لا توجد مدفوعات مسجّلة لهذه الوحدة حتى الآن.</p>
          </div>
        )}
      </main>

      {receiptTx && (
        <ReceiptModal
          tx={receiptTx}
          meta={ops.txMeta[receiptTx.id]}
          building={building}
          categoryName={catName(receiptTx.categoryId)}
          unitAccessCode={row.accessCode}
          onClose={() => setReceiptTx(null)}
        />
      )}
    </div>
  );
}
