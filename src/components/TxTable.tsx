import { useState } from 'react';
import { useAttachments, useCategories } from '../hooks';
import { money } from '../services/export';
import { deleteTransaction, openAttachment, togglePaid } from '../services/transactions';
import { useIsAdmin } from '../store/session';
import type { Transaction } from '../types';
import { STATUS_LABEL, TYPE_LABEL } from '../types';
import { TxForm } from './TxForm';

function AttachmentLinks({ id }: { id: string }) {
  const atts = useAttachments(id);
  if (!atts.length) return <span className="muted">—</span>;
  return (
    <>
      {atts.map((a) => (
        <button key={a.id} className="link" title={a.fileName} onClick={() => openAttachment(a)}>
          {a.type === 'photo' ? 'صورة' : 'فاتورة'}
        </button>
      ))}
    </>
  );
}

export function TxTable({ rows }: { rows: Transaction[] }) {
  const { name } = useCategories();
  const isAdmin = useIsAdmin();
  const [editing, setEditing] = useState<Transaction | null>(null);

  if (!rows.length) return <p className="muted">لا توجد معاملات مطابقة.</p>;
  return (
    <>
      <table>
        <thead>
          <tr>
            <th>التاريخ</th>
            <th>الوصف</th>
            <th>النوع</th>
            <th>الفئة</th>
            <th>المبلغ</th>
            <th>الحالة</th>
            <th>المرفقات</th>
            {isAdmin && <th className="no-print"></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <td className="num">{t.date}</td>
              <td>
                {t.description}
                {t.unitNumber && <small className="muted"> · شقة {t.unitNumber}</small>}
              </td>
              <td>
                <span className={`tag ${t.type}`}>{TYPE_LABEL[t.type]}</span>
              </td>
              <td>{name(t.categoryId)}</td>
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
              {isAdmin && (
                <td className="no-print row-actions">
                  <button className="link" onClick={() => setEditing(t)}>
                    تعديل
                  </button>
                  <button
                    className="link danger"
                    onClick={() => confirm(`حذف «${t.description}» ومرفقاتها؟`) && deleteTransaction(t.id)}
                  >
                    حذف
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {editing && <TxForm initial={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
