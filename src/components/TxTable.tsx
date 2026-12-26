import { useState } from 'react';
import { useAttachments, useBuilding, useCategories, useMemberNames, useUnits } from '../hooks';
import { fmtDay } from '../lib/dates';
import { money } from '../services/export';
import { itemInfo, itemOf } from '../services/expenseItems';
import { approveExpense } from '../services/fundActions';
import { deleteTransaction, openAttachment, togglePaid } from '../services/transactions';
import { useBuildingOps } from '../services/unionOps';
import { useCanInspectAll, useIsAdmin, useSession } from '../store/session';
import { PAYMENT_METHOD_LABEL, STATUS_LABEL, TYPE_LABEL, type Attachment, type Transaction, receiptLabel } from '../types';
import { useSomeRows } from './MoreRows';
import { ReceiptModal } from './ReceiptModal';
import { TxForm } from './TxForm';
import { errorText } from '../lib/errors';
import { ask } from '../services/ask';
import { tell } from '../services/ask';

function AttachmentLinks({ atts }: { atts?: Attachment[] }) {
  if (!atts?.length) return <span className="muted none">—</span>;
  return (
    <div className="actions">
      {atts.map((a) => (
        <button key={a.id} className="link" title={a.fileName} onClick={() => openAttachment(a)}>
          {a.type === 'photo' ? 'صورة' : 'فاتورة'}
        </button>
      ))}
    </div>
  );
}

export function TxTable({ rows }: { rows: Transaction[] }) {
  const { name } = useCategories();
  const building = useBuilding();
  const buildingId = useSession((s) => s.buildingId);
  const ops = useBuildingOps(buildingId);
  const units = useUnits();
  const attachments = useAttachments();
  const isAdmin = useIsAdmin();
  const canInspect = useCanInspectAll();
  const userId = useSession((s) => s.userId);
  const names = useMemberNames(canInspect);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [receiptTx, setReceiptTx] = useState<Transaction | null>(null);
  const { shown, more } = useSomeRows(rows);

  if (!rows.length) {
    return (
      <div className="empty-state">
        <p>لا توجد معاملات مطابقة في هذه الفترة أو التصفية.</p>
      </div>
    );
  }
  return (
    <>
      <div className="table-wrap">
        <table className="tx-table">
          <thead>
            <tr>
              <th>التاريخ</th>
              <th>الوصف</th>
              <th>النوع</th>
              <th>الفئة</th>
              <th>الطريقة / الإيصال</th>
              <th className="num">المبلغ</th>
              <th>الحالة</th>
              <th>المرفقات</th>
              <th className="no-print">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((t) => {
              const m = ops.txMeta[t.id];
              return (
                <tr key={t.id}>
                  <td className="num c-date">{fmtDay(t.date)}</td>
                  <td className="c-desc">
                    {t.description}
                    {t.unitNumber && !t.description.includes(`وحدة ${t.unitNumber}`) && <span className="muted small"> · وحدة {t.unitNumber}</span>}
                    {t.type === 'expense' && (
                      <small className="muted tx-extra">
                        {itemInfo(itemOf(t, m)).label}
                        {m?.supplier && ` · ${m.supplier}`}
                        {canInspect && names[t.createdBy] && ` · سجّله ${names[t.createdBy]}`}
                        {ops.approvals[t.id] && ` · اعتمده ${ops.approvals[t.id].approvedName || 'المدير التاني'}`}
                      </small>
                    )}
                  </td>
                  <td className="c-type">
                    <span className={`tag ${t.type}`}>{TYPE_LABEL[t.type]}</span>
                  </td>
                  <td className="c-cat small">{name(t.categoryId)}</td>
                  <td className="c-method small">
                    {m?.paymentMethod ? PAYMENT_METHOD_LABEL[m.paymentMethod] : 'كاش'}
                    {m?.receiptNumber && (
                      <div dir="ltr" className="mono muted" style={{ fontSize: '0.76rem' }}>
                        {receiptLabel(m.receiptNumber)}
                      </div>
                    )}
                  </td>
                  <td className={`num c-amount ${t.type}`}>{money(t.amount)}</td>
                  <td className="c-status">
                    {isAdmin ? (
                      <button className={`tag ${t.status}`} title="تغيير الحالة" onClick={() => togglePaid(t).catch((e: Error) => tell(errorText(e)))}>
                        {STATUS_LABEL[t.status]}
                      </button>
                    ) : (
                      <span className={`tag ${t.status}`}>{STATUS_LABEL[t.status]}</span>
                    )}
                  </td>
                  <td className="c-files">
                    <AttachmentLinks atts={attachments.get(t.id)} />
                  </td>
                  <td className="no-print row-actions c-actions">
                    <div className="actions">
                      {t.type === 'income' && t.status === 'Paid' && (
                        <button type="button" className="quick-pay-btn" onClick={() => setReceiptTx(t)}>
                          الإيصال
                        </button>
                      )}
                      {isAdmin && t.type === 'expense' && !ops.approvals[t.id] && t.createdBy !== userId && (
                        <button type="button" className="quick-pay-btn" onClick={() => approveExpense(t).catch((e: Error) => tell(errorText(e)))}>
                          اعتماد
                        </button>
                      )}
                      {isAdmin && (
                        <>
                          <button type="button" className="link" onClick={() => setEditing(t)}>
                            تعديل
                          </button>
                          <button
                            type="button"
                            className="link danger"
                            onClick={() =>
                              ask(`حذف «${t.description}» ومرفقاتها؟`, () => deleteTransaction(t).catch((e: Error) => tell(errorText(e))))}
                          >
                            حذف
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {more}
      {editing && <TxForm initial={editing} onClose={() => setEditing(null)} />}
      {receiptTx && (
        <ReceiptModal
          tx={receiptTx}
          meta={ops.txMeta[receiptTx.id]}
          building={building}
          categoryName={name(receiptTx.categoryId)}
          unitAccessCode={units.find((u) => u.unitNumber === receiptTx.unitNumber)?.accessCode}
          onClose={() => setReceiptTx(null)}
        />
      )}
    </>
  );
}
