import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Choice, FilePick } from '../../components/Choice';
import { AmountField, Foot, PaidFrom, useSave } from '../../components/MoneyFields';
import { ProviderSelect } from '../../components/ProviderSelect';
import { Sheet } from '../../components/Sheet';
import { useCategories } from '../../hooks';
import { fmtDay } from '../../lib/dates';
import { localDate } from '../../lib/today';
import { guessItem, itemInfo } from '../../services/expenseItems';
import { approvalProblem, PRIORITIES, useJobUpdates } from '../../services/jobs';
import { addTransaction } from '../../services/transactions';
import { addMaintenanceTicket, opsSaved, pictureToDataUrl, requireOps, updateMaintenanceTicket, useBuildingOps } from '../../services/unionOps';
import { useIsAdmin, useMyUnits, useSession } from '../../store/session';
import {
  MAINT_CATEGORY_LABEL,
  type CategoryKey,
  type JobApproval,
  type MaintenanceCategory,
  type MaintenancePriority,
  type MaintenanceTicket,
  type MeetingDecision,
  type PaymentMethod,
  type VaultType,
} from '../../types';
import { DecisionPicker, type AssemblyDecision } from './DecisionPicker';
import { DateInput } from '../../components/DateInput';

const NOT_SAVED = 'ما اتحفظش. حاول تاني.';
const CATEGORIES = Object.keys(MAINT_CATEGORY_LABEL) as MaintenanceCategory[];

/** Saves a change to a job and waits until the server took it. */
export async function saveTicket(t: MaintenanceTicket, patch: Partial<MaintenanceTicket>) {
  await requireOps(t.buildingId);
  updateMaintenanceTicket(t.buildingId, t.id, patch, { name: useSession.getState().name || 'مدير الاتحاد', role: 'مدير الاتحاد' });
  if (!(await opsSaved(t.buildingId))) throw new Error(NOT_SAVED);
}

function CategorySelect({ value, onChange }: { value: MaintenanceCategory; onChange: (v: MaintenanceCategory) => void }) {
  return (
    <label>
      النوع
      <select value={value} onChange={(e) => onChange(e.target.value as MaintenanceCategory)}>
        {CATEGORIES.map((k) => (
          <option key={k} value={k}>
            {MAINT_CATEGORY_LABEL[k]}
          </option>
        ))}
      </select>
    </label>
  );
}

const PriorityChoice = ({ label, value, onChange }: { label: string; value: MaintenancePriority; onChange: (v: MaintenancePriority) => void }) => (
  <Choice label={label} value={value} onChange={onChange} options={PRIORITIES.map((p) => ({ value: p.key, label: p.title, hint: p.hint }))} />
);

/** A fault reported by anyone in the building. An admin then decides on it. */
export function ReportSheet({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const { buildingId, name } = useSession();
  const isAdmin = useIsAdmin();
  const { unit, units } = useMyUnits();
  const [f, setF] = useState({ title: '', category: 'plumbing' as MaintenanceCategory, priority: 'normal' as MaintenancePriority, unitNumber: '', description: '' });
  const [photo, setPhoto] = useState<File>();
  const patch = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const { busy, err, save } = useSave(onSent);
  return (
    <Sheet title="بلاغ عطل" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save(async () => {
            if (!f.title.trim()) throw new Error('اكتب إيه العطل');
            const photoDataUrl = photo && (await pictureToDataUrl(photo));
            await requireOps(buildingId);
            addMaintenanceTicket(buildingId, {
              ...f,
              title: f.title.trim(),
              description: f.description.trim(),
              unitNumber: f.unitNumber.trim() || undefined,
              photoDataUrl,
              reportedBy: name || (unit ? `وحدة ${unit}` : 'عضو'),
            });
            if (!(await opsSaved(buildingId))) throw new Error('البلاغ ما وصلش. حاول تاني.');
          });
        }}
      >
        <label>
          إيه العطل؟
          <input required maxLength={200} placeholder="مثال: مياه بتسرّب في المنور" value={f.title} onChange={(e) => patch({ title: e.target.value })} />
        </label>
        <PriorityChoice label="مستعجل قد إيه؟ (الإدارة هي اللي بتحدد في الآخر)" value={f.priority} onChange={(priority) => patch({ priority })} />
        <FilePick label="صوّر العطل" accept="image/*" fileNames={photo ? [photo.name] : []} onPick={([p]) => setPhoto(p)} />
        <div className="grid2">
          <CategorySelect value={f.category} onChange={(category) => patch({ category })} />
          <label>
            فين؟
            {isAdmin ? (
              <input placeholder="رقم الوحدة، أو سيبه فاضي للعمارة كلها" value={f.unitNumber} onChange={(e) => patch({ unitNumber: e.target.value })} />
            ) : (
              <select value={f.unitNumber} onChange={(e) => patch({ unitNumber: e.target.value })}>
                <option value="">مكان مشترك في العمارة</option>
                {units.map((u) => (
                  <option key={u.unitNumber} value={u.unitNumber}>
                    وحدة {u.unitNumber}
                  </option>
                ))}
              </select>
            )}
          </label>
        </div>
        <label>
          تفاصيل (اختياري)
          <textarea maxLength={5000} value={f.description} onChange={(e) => patch({ description: e.target.value })} />
        </label>
        <p className="muted small">التصليح جوه شقتك بيبقى عليك. البلاغ ده للأجزاء المشتركة في العمارة.</p>
        <Foot err={err} busy={busy} label="ابعت البلاغ" />
      </form>
    </Sheet>
  );
}

const minutesOf = (ops: { meetingDecisions: MeetingDecision[] }) => ops.meetingDecisions.map((d) => `${d.title}، ${d.meetingDate}`);

/** A job the building needs: a new one, a resident's report being accepted, or a change to one. */
export function JobSheet({ initial, onClose }: { initial?: MaintenanceTicket; onClose: () => void }) {
  const { buildingId, name } = useSession();
  const ops = useBuildingOps(buildingId);
  const year = Number(localDate().slice(0, 4));
  const budgetApproved = !approvalProblem({ priority: 'normal', approval: 'budget' }, ops.budgets, year);
  const [f, setF] = useState({
    title: initial?.title ?? '',
    category: initial?.category ?? ('general' as MaintenanceCategory),
    description: initial?.description ?? '',
    unitNumber: initial?.unitNumber ?? '',
    priority: initial?.priority ?? ('normal' as MaintenancePriority),
    dueDate: initial?.dueDate ?? '',
    approval: initial?.approval ?? (initial?.priority === 'urgent' ? 'urgent' : undefined) as JobApproval | undefined,
    approvalNote: initial?.approvalNote ?? '',
    voteId: initial?.voteId,
    providerId: initial?.providerId,
    contractorName: initial?.contractorName,
    estimatedCost: initial?.estimatedCost ?? null as number | null,
  });
  const patch = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const { busy, err, save } = useSave(onClose);
  const accepting = !!initial && !initial.isJob;
  const minutes = minutesOf(ops);

  function setPriority(priority: MaintenancePriority) {
    // Only urgent work may go ahead without the assembly.
    const approval = priority === 'urgent' ? (f.approval ?? 'urgent') : f.approval === 'urgent' ? undefined : f.approval;
    patch({ priority, approval });
  }

  return (
    <Sheet title={!initial ? 'شغل مطلوب جديد' : accepting ? 'قبول البلاغ كشغل مطلوب' : 'تعديل الشغل'} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save(async () => {
            const title = f.title.trim();
            if (!title) throw new Error('اكتب إيه الشغل المطلوب');
            const job = {
              ...f,
              title,
              description: f.description.trim(),
              unitNumber: f.unitNumber.trim() || undefined,
              dueDate: f.dueDate || undefined,
              approvalNote: (f.approval === 'decision' && f.approvalNote.trim()) || undefined,
              voteId: f.approval === 'decision' ? f.voteId : undefined,
              estimatedCost: f.estimatedCost ?? undefined,
              isJob: true,
            };
            const problem = approvalProblem(job, ops.budgets, year, !!initial && initial.status !== 'new');
            if (problem) throw new Error(problem);
            if (initial) return saveTicket(initial, job);
            await requireOps(buildingId);
            addMaintenanceTicket(buildingId, { ...job, reportedBy: name || 'الإدارة' });
            if (!(await opsSaved(buildingId))) throw new Error(NOT_SAVED);
          });
        }}
      >
        <label>
          إيه الشغل المطلوب؟
          <input required maxLength={200} placeholder="مثال: عزل سطح العمارة" value={f.title} onChange={(e) => patch({ title: e.target.value })} />
        </label>
        <PriorityChoice label="مستعجل قد إيه؟" value={f.priority} onChange={setPriority} />
        <Choice<JobApproval | 'none'>
          label="متوافق عليه إزاي؟"
          value={f.approval ?? 'none'}
          onChange={(v) => patch({ approval: v === 'none' ? undefined : v })}
          options={[
            ...(f.priority === 'urgent' ? [{ value: 'urgent' as const, label: 'عاجل، مايستناش', hint: 'يتعرض على أول جمعية' }] : []),
            { value: 'budget', label: 'ضمن الميزانية', hint: budgetApproved ? `ميزانية ${year} المعتمدة` : `ميزانية ${year} لسه مش معتمدة` },
            { value: 'decision', label: 'قرار جمعية عمومية' },
            { value: 'none', label: 'لسه', hint: 'مش هيبدأ قبل الموافقة' },
          ]}
        />
        {f.approval === 'budget' && !budgetApproved && (
          <p className="warn-text small">
            سجّل الأول اعتماد الجمعية لميزانية {year} من <Link to="/fund?t=budget">صفحة الصندوق</Link>.
          </p>
        )}
        {f.approval === 'decision' && (
          <DecisionPicker
            value={{ voteId: f.voteId, note: f.approvalNote }}
            onChange={(d) => patch({ voteId: d.voteId, approvalNote: d.note })}
            minutes={minutes}
          />
        )}
        <div className="grid2">
          <ProviderSelect
            label="مين هيعمله؟"
            none="لسه ما اخترناش"
            value={f.providerId}
            onChange={(providerId, contractorName) => patch({ providerId, contractorName: contractorName || undefined })}
          />
          <label>
            مطلوب قبل (اختياري)
            <DateInput value={f.dueDate} onChange={(v) => patch({ dueDate: v })} />
          </label>
        </div>
        <details className="more">
          <summary>تفاصيل تانية</summary>
          <div className="stack">
            <label>
              وصف الشغل
              <textarea maxLength={5000} value={f.description} onChange={(e) => patch({ description: e.target.value })} />
            </label>
            <div className="grid2">
              <CategorySelect value={f.category} onChange={(category) => patch({ category })} />
              <label>
                رقم الوحدة
                <input placeholder="فاضي = العمارة كلها" value={f.unitNumber} onChange={(e) => patch({ unitNumber: e.target.value })} />
              </label>
              <label>
                التكلفة المتوقعة (ج.م)
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={f.estimatedCost ?? ''}
                  onChange={(e) => patch({ estimatedCost: e.target.value === '' ? null : Number(e.target.value) })}
                />
              </label>
            </div>
          </div>
        </details>
        <p className="muted small">
          اللائحة (<Link to="/law?m=reg-168">مادة 168</Link>) بتخلي الموافقة على أعمال العمارة وميزانيتها للجمعية العمومية.
        </p>
        <Foot err={err} busy={busy} label="حفظ" />
      </form>
    </Sheet>
  );
}

/** Kinds of faults, as items of the budget. */
const ITEM: Partial<Record<MaintenanceCategory, string>> = { elevator: 'elevator_repair', plumbing: 'plumbing', electricity: 'electric_works', cleaning: 'cleaning' };

/** Records what a job cost, paid or still owed, and closes it. */
export function JobCostSheet({ job, onClose }: { job: MaintenanceTicket; onClose: () => void }) {
  const userId = useSession((s) => s.userId);
  const { idOf } = useCategories();
  const asked = useJobUpdates(job.id, true).filter((u) => u.amount && u.providerId === job.providerId).at(-1)?.amount;
  const item = ITEM[job.category] ?? guessItem(job.title);
  const [typed, setTyped] = useState<number | null>();
  const amount = typed === undefined ? (asked ?? job.estimatedCost ?? null) : typed;
  const [fund, setFund] = useState<CategoryKey>(itemInfo(item).fund);
  const [paid, setPaid] = useState<'yes' | 'no'>('yes');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [vault, setVault] = useState<VaultType>('cash_drawer');
  const { busy, err, save } = useSave(onClose);
  return (
    <Sheet title="تكلفة الشغل" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save(async () => {
            if (!(amount && amount > 0)) throw new Error('اكتب المبلغ');
            const { tx } = await addTransaction(
              {
                buildingId: job.buildingId,
                categoryId: idOf(fund),
                type: 'expense',
                date: localDate(),
                description: `صيانة: ${job.title}`,
                amount,
                status: paid === 'yes' ? 'Paid' : 'Unpaid',
                unitNumber: job.unitNumber,
                createdBy: userId,
                providerId: job.providerId,
              },
              [],
              { item, supplier: job.contractorName, paymentMethod: method, vault },
            );
            await saveTicket(job, { status: 'resolved', isJob: true, estimatedCost: amount, expenseTxId: tx.id });
          });
        }}
      >
        <p className="muted">
          {job.title}
          {job.contractorName && ` · ${job.contractorName}`}
        </p>
        <AmountField value={amount} onChange={setTyped} />
        {asked && <p className="muted small num">آخر سعر طلبه مقدم الخدمة: {asked.toLocaleString('ar-EG')} ج.م</p>}
        <Choice
          label="اتدفع؟"
          value={paid}
          onChange={setPaid}
          options={[
            { value: 'yes', label: 'اتدفع' },
            { value: 'no', label: 'لسه', hint: 'هيظهر في اللي علينا' },
          ]}
        />
        {paid === 'yes' && (
          <PaidFrom
            method={method}
            vault={vault}
            onChange={(m, v) => {
              setMethod(m);
              setVault(v);
            }}
          />
        )}
        <Choice
          label="على مين؟"
          value={fund}
          onChange={setFund}
          options={[
            { value: 'internal_residents', label: 'السكان' },
            { value: 'building_obligations', label: 'أصحاب الشقق' },
          ]}
        />
        <Foot err={err} busy={busy} label={job.status === 'resolved' ? 'سجّل المصروف' : 'سجّل المصروف واقفل الشغل'} />
      </form>
    </Sheet>
  );
}

/** Urgent work that went ahead by itself was shown to the owners: from here on their decision covers it. */
export function AssemblySheet({ job, onClose }: { job: MaintenanceTicket; onClose: () => void }) {
  const ops = useBuildingOps(job.buildingId);
  const [d, setD] = useState<AssemblyDecision>({ note: '' });
  const { busy, err, save } = useSave(onClose);
  return (
    <Sheet title="اتعرض على الجمعية العمومية" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save(() => saveTicket(job, { approval: 'decision', voteId: d.voteId, approvalNote: `شغل عاجل اتعرض على الجمعية ووافقت عليه: ${d.note.trim()}` }));
        }}
      >
        <p className="muted">
          {job.title} · {fmtDay(job.createdAt)}
        </p>
        <DecisionPicker value={d} onChange={setD} minutes={minutesOf(ops)} />
        <Foot err={err} busy={busy} label="الجمعية وافقت" />
      </form>
    </Sheet>
  );
}
