import { useState } from 'react';
import { useAttachments, useBuilding, useCategories, useUnits } from '../hooks';
import { money } from '../services/export';
import { deleteTransaction, openAttachment, togglePaid } from '../services/transactions';
import { useBuildingOps } from '../services/unionOps';
import { useIsAdmin, useSession } from '../store/session';
import { PAYMENT_METHOD_LABEL, STATUS_LABEL, TYPE_LABEL, type Transaction } from '../types';
import { ReceiptModal } from './ReceiptModal';
import { TxForm } from './TxForm';

function AttachmentLinks({ id }: { id: string }) {
  const atts = useAttachments(id);
  if (!atts.length) return <span className="muted">—</span>;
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
  const isAdmin = useIsAdmin();
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [receiptTx, setReceiptTx] = useState<Transaction | null>(null);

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
        <table>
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
            {rows.map((t) => {
              const m = ops.txMeta[t.id];
              return (
                <tr key={t.id}>
                  <td className="num">{t.date}</td>
                  <td>
                    {t.description}
                    {t.unitNumber && <span className="muted small"> · وحدة {t.unitNumber}</span>}
                  </td>
                  <td>
                    <span className={`tag ${t.type}`}>{TYPE_LABEL[t.type]}</span>
                  </td>
                  <td>{name(t.categoryId)}</td>
                  <td className="small">
                    {m?.paymentMethod ? PAYMENT_METHOD_LABEL[m.paymentMethod] : 'كاش'}
                    {m?.receiptNumber && (
                      <div dir="ltr" className="mono muted" style={{ fontSize: '0.76rem' }}>
                        {m.receiptNumber}
                      </div>
                    )}
                  </td>
                  <td className="num">{money(t.amount)}</td>
                  <td>
                    {isAdmin ? (
                      <button className={`tag ${t.status}`} title="تغيير الحالة" onClick={() => togglePaid(t)}>
                        {STATUS_LABEL[t.status]}
                      </button>
                    ) : (
                      <span className={`tag ${t.status}`}>{STATUS_LABEL[t.status]}</span>
                    )}
                  </td>
                  <td>
                    <AttachmentLinks id={t.id} />
                  </td>
                  <td className="no-print row-actions">
                    <div className="actions">
                      {t.type === 'income' && t.status === 'Paid' && (
                        <button type="button" className="quick-pay-btn" onClick={() => setReceiptTx(t)}>
                          إيصال QR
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
                              confirm(`حذف «${t.description}» ومرفقاتها؟`) &&
                              deleteTransaction(t.id, t.buildingId, t.description)
                            }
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
