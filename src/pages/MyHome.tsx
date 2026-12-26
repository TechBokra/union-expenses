import { useState } from 'react';
import { Link } from 'react-router-dom';
import buildingFacadeImg from '../assets/images/building_facade_default_1796933964826.jpg';
import { decisionText } from '../components/DecisionField';
import { OpenVotes } from '../components/OpenVotes';
import { PaySheet } from '../components/PaySheet';
import { ReceiptModal } from '../components/ReceiptModal';
import { SummaryCards } from '../components/SummaryCards';
import { UnitStatementModal } from '../components/UnitStatementModal';
import { GroupTag } from '../components/UnitTarget';
import { useAnnouncements, useBuilding, useBuildingPhoto, useCategories, useTransactions, useUnits } from '../hooks';
import { fmtDay, fmtMonth, num } from '../lib/dates';
import { useToday } from '../lib/today';
import { useNow } from '../lib/useNow';
import { computeUnitArrears, getBillingStartMonth } from '../services/arrears';
import { itemInfo } from '../services/expenseItems';
import { money } from '../services/export';
import { lastFeeChange, needsUnion } from '../services/legal';
import { sideOf } from '../services/occupancy';
import { summarize, summarizeByFund } from '../services/reports';
import { inForce } from '../services/shares';
import { useBuildingOps } from '../services/unionOps';
import { UnitPicker } from '../components/UnitPicker';
import { useMyUnits, useSession } from '../store/session';
import { PAYMENT_METHOD_LABEL, STATUS_LABEL, UNIT_TYPE_LABEL, type Transaction, receiptLabel } from '../types';

/** Resident home: what you owe and the button to pay it come first; everything else is below. */
export function MyHome() {
  const building = useBuilding();
  const photo = useBuildingPhoto();
  const { buildingId } = useSession();
  const ops = useBuildingOps(buildingId);
  const { unit, occupantType } = useMyUnits();
  const units = useUnits();
  const { list: categories, name: catName } = useCategories();
  const all = useTransactions();
  const { month } = useToday();
  const now = useNow();
  const [paying, setPaying] = useState(false);
  const [sentMsg, setSentMsg] = useState('');
  const [statementOpen, setStatementOpen] = useState(false);
  const [receiptTx, setReceiptTx] = useState<Transaction | null>(null);

  const arrears = computeUnitArrears({
    units,
    transactions: all,
    categories,
    specialAssessments: ops.specialAssessments,
    feeHistory: ops.feeHistory,
    targetMonth: month,
    startMonth: getBillingStartMonth(buildingId),
  });
  const finCfg = ops.financeConfig;
  const funds = summarizeByFund(all, categories, finCfg);
  const myRow = arrears.rows.find((r) => r.unitNumber === unit);
  // In a rented unit the tenant's fees and the owner's share are two people's debts, so each sees only their own in the headline.
  const side = sideOf(myRow?.occupancy ?? 'owner_occupied', occupantType);
  const due = !myRow ? 0 : side === 'all' ? myRow.cumulativeArrears : side === 'owner' ? myRow.ownerArrears : myRow.residencyArrears;
  const hasFee = !!myRow && (side === 'owner' ? 0 : myRow.monthlyFee) + (side === 'residency' ? 0 : myRow.ownerFee) + (side === 'owner' ? myRow.specialAssessmentsDue : 0) > 0;
  const exempt = inForce(ops.itemExemptions).filter((x) => unit && x.unitNumbers.includes(unit)).flatMap((x) => x.items);

  // For three months, so the resident sees why the figure is different.
  const feeChange = [side !== 'owner' && lastFeeChange(ops.feeDecisions, unit ?? '', 'residency'), side !== 'residency' && lastFeeChange(ops.feeDecisions, unit ?? '', 'owner')].find(
    (c) => c && Date.parse(c.decision.createdAt) > now - 90 * 86_400_000,
  );

  const mine = all.filter((t) => t.type === 'income' && t.unitNumber === unit);
  const myRequests = ops.paymentRequests.filter((r) => r.unitNumber === unit);
  const waiting = myRequests.filter((r) => r.status === 'pending').reduce((s, r) => s + r.amount, 0);
  const openRequests = myRequests.filter((r) => r.status !== 'approved'); // approved ones already show as payments
  const announcements = useAnnouncements();

  return (
    <section>
      <UnitPicker />
      <OpenVotes />
      <div className="due-hero">
        <img src={photo || buildingFacadeImg} alt="" referrerPolicy="no-referrer" />
        <div className={`due ${due > 0 ? 'owes' : ''}`}>
          <h1>
            {myRow ? UNIT_TYPE_LABEL[myRow.unitType] : 'وحدتي'} {unit}
            <small>{building?.name}</small>
          </h1>
          {!unit ? (
            <p>حسابك لسه مش مربوط بوحدة. اطلب من إدارة العمارة تربطه.</p>
          ) : !myRow ? (
            <p>جارٍ التحميل...</p>
          ) : (
            <>
              {due > 0 ? (
                <p className="due-figure">
                  <span>عليك</span>
                  <strong className="big-money">{money(due)}</strong>
                </p>
              ) : (
                <p className="due-figure">
                  <strong className="big-money">{hasFee ? 'مفيش عليك حاجة' : 'الاشتراك لسه ما اتحددش'}</strong>
                  {hasFee && <span>كله مدفوع لحد {fmtMonth(month)}</span>}
                </p>
              )}
              <dl className="figures">
                <div>
                  <dt>الاشتراك الشهري {side === 'owner' ? <small>(على المستأجر)</small> : myRow.monthlyFee > 0 && <small>({money(myRow.monthlyFee)} في الشهر)</small>}</dt>
                  <dd>{myRow.residencyArrears > 0 ? money(myRow.residencyArrears) : 'خالص'}</dd>
                </div>
                {(myRow.ownerFee > 0 || myRow.ownerArrears > 0) && (
                  <div>
                    <dt>
                      مساهمة المالك{' '}
                      {side === 'residency' ? (
                        <small>(على صاحب العقار)</small>
                      ) : (
                        myRow.ownerFee > 0 && <small>({money(myRow.ownerFee)} في الشهر)</small>
                      )}
                    </dt>
                    <dd>{myRow.ownerArrears > 0 ? money(myRow.ownerArrears) : 'خالص'}</dd>
                  </div>
                )}
              </dl>
              {exempt.length > 0 && <p className="due-note">وحدتك مستثناة من: {[...new Set(exempt)].map((i) => itemInfo(i).label).join('، ')}.</p>}
              {feeChange && (
                <p className="due-note">
                  {feeChange.fund === 'owner' ? 'مساهمة المالك' : 'الاشتراك'} بقى {money(feeChange.fee)}
                  {feeChange.was > 0 && ` بعد ما كان ${money(feeChange.was)}`}
                  {feeChange.decision.fromMonth && ` من ${fmtMonth(feeChange.decision.fromMonth)}`}.{' '}
                  {feeChange.decision.decidedOn ? `${decisionText(feeChange.decision.decidedOn, feeChange.decision.decisionNote)}.` : needsUnion(building?.unitCount ?? 0) && 'لسه ما اتسجلش قرار الجمعية العمومية بيه.'}
                </p>
              )}
              {waiting > 0 && <p className="due-note">بعت {money(waiting)} ومستني مراجعة الإدارة.</p>}
              <div className="actions stretch">
                <button type="button" className={due > 0 ? 'primary large' : 'large'} onClick={() => setPaying(true)}>
                  {due > 0 ? 'ادفع دلوقتي' : 'ادفع مقدّم'}
                </button>
                <button type="button" className="large" onClick={() => setStatementOpen(true)}>
                  كشف حسابي
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {sentMsg && (
        <p className="notice ok" role="status">
          {sentMsg}
        </p>
      )}

      {announcements.length > 0 && (
        <>
          <h3>إعلانات العمارة</h3>
          {announcements.map((a) => (
            <article key={a.id} className="announcement">
              <strong>{a.title}</strong>
              <span className="muted small"> · {fmtDay(a.date)}</span>
              <GroupTag groups={ops.unitGroups} id={a.groupId} />
              <p>{a.body}</p>
            </article>
          ))}
        </>
      )}

      {openRequests.length > 0 && (
        <>
          <h3>تحويلات بعتّها</h3>
          <ul className="rows">
            {openRequests.map((r) => (
              <li key={r.id}>
                <div>
                  <strong>{r.fundKey === 'building_obligations' ? 'مساهمة المالك' : 'الاشتراك الشهري'}</strong>
                  <small>
                    {fmtDay(r.createdAt)} · {PAYMENT_METHOD_LABEL[r.paymentMethod]}
                  </small>
                  {r.rejectionReason && <small className="bad-text">السبب: {r.rejectionReason}</small>}
                </div>
                <div className="end">
                  <strong className="num">{money(r.amount)}</strong>
                  <span className={`tag ${r.status === 'rejected' ? 'Unpaid' : 'Partial'}`}>
                    {r.status === 'rejected' ? 'اترفض' : 'مستني المراجعة'}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>مدفوعاتي{mine.length > 0 && ` (${num(mine.length)})`}</h3>
      {mine.length ? (
        <ul className="rows">
          {mine.map((t) => (
            <li key={t.id}>
              <div>
                <strong>{t.description}</strong>
                <small>
                  {fmtDay(t.date)}
                  {ops.txMeta[t.id]?.receiptNumber && (
                    <>
                      {' · إيصال '}
                      <bdi>{receiptLabel(ops.txMeta[t.id].receiptNumber!)}</bdi>
                    </>
                  )}
                </small>
              </div>
              <div className="end">
                <strong className="num">{money(t.amount)}</strong>
                {t.status === 'Paid' ? (
                  <button type="button" className="quick-pay-btn" onClick={() => setReceiptTx(t)}>
                    الإيصال
                  </button>
                ) : (
                  <span className={`tag ${t.status}`}>{STATUS_LABEL[t.status]}</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty-state">
          <p>لسه مفيش مدفوعات متسجلة لوحدتك.</p>
        </div>
      )}

      <div className="section-head">
        <h3>فلوس العمارة</h3>
        <Link to="/fund" className="small">
          الصندوق والميزانية
        </Link>
      </div>
      <SummaryCards s={summarize(all, finCfg.residencyOpeningBalance + finCfg.buildingOpeningBalance)} />
      <details className="more panel">
        <summary>الرصيد مقسوم: السكان وأصحاب الشقق</summary>
        <dl className="figures">
          <div>
            <dt>صندوق السكان</dt>
            <dd className={funds.residency.balance < 0 ? 'bad-text' : 'ok'}>{money(funds.residency.balance)}</dd>
          </div>
          <div>
            <dt>صندوق أصحاب الشقق</dt>
            <dd className={funds.building.balance < 0 ? 'bad-text' : 'ok'}>{money(funds.building.balance)}</dd>
          </div>
        </dl>
      </details>

      {paying && myRow && (
        <PaySheet row={myRow} month={month} side={side} onClose={() => setPaying(false)} onSent={setSentMsg} />
      )}

      {statementOpen && myRow && (
        <UnitStatementModal
          row={myRow}
          building={building}
          transactions={all}
          categories={categories}
          txMeta={ops.txMeta}
          specialAssessments={ops.specialAssessments}
          exemptions={ops.itemExemptions}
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
