import { useState, type FormEvent } from 'react';
import { Sheet } from '../../components/Sheet';
import { errorText } from '../../lib/errors';
import { localDate, useToday } from '../../lib/today';
import { itemInfo } from '../../services/expenseItems';
import { waitingFees } from '../../services/legal';
import { useBuildingOps } from '../../services/unionOps';
import { voteCall, type DecisionDraft } from '../../services/votes';
import { useSession } from '../../store/session';

export const NEW_DECISION: DecisionDraft = { title: '', details: '', board: false, secret: false };
const inDays = (n: number) => localDate(new Date(Date.now() + n * 86_400_000));

/** Admin: call the general assembly, with the dates the law asks for. */
export function AssemblySheet({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const buildingId = useSession((s) => s.buildingId);
  const [f, setF] = useState(() => ({ title: 'اجتماع الجمعية العمومية', place: 'مدخل العمارة', agenda: '', invited: localDate(), day: inDays(16), time: '19:00', secondDay: inDays(16), secondTime: '20:00' }));
  const [items, setItems] = useState<DecisionDraft[]>([{ ...NEW_DECISION }]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const { budgets, finalAccounts, feeDecisions, itemExemptions } = useBuildingOps(buildingId);
  const year = Number(useToday().year);
  /** What the assembly is usually asked for, as far as the records show it is still missing. */
  const ready: DecisionDraft[] = [
    ...[year, year + 1].filter((y) => budgets.some((b) => b.year === y && !b.approvedOn)).map((y) => `الموافقة على ميزانية سنة ${y}`),
    ...(finalAccounts.some((a) => a.year === year - 1) ? [] : [`التصديق على الحساب الختامي لسنة ${year - 1}`]),
    ...(waitingFees(feeDecisions).length ? ['الموافقة على الاشتراك الشهري الجديد'] : []),
    ...itemExemptions.filter((x) => !x.decidedOn).map((x) => `استثناء وحدات ${x.unitNumbers.join('، ')} من ${x.items.map((i) => itemInfo(i).label).join('، ')}`),
  ]
    .map((title) => ({ ...NEW_DECISION, title: title.slice(0, 300) }))
    .concat({ ...NEW_DECISION, title: 'انتخاب مجلس الإدارة', board: true, secret: true });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const id = await voteCall('create_assembly', {
        p_building: buildingId,
        p_title: f.title,
        p_place: f.place,
        p_agenda: f.agenda,
        p_invited_on: f.invited,
        p_meets_at: new Date(`${f.day}T${f.time}`).toISOString(),
        p_second_at: new Date(`${f.secondDay}T${f.secondTime}`).toISOString(),
        p_items: items.filter((i) => i.title.trim()),
      });
      onDone(id!);
    } catch (x) {
      setErr(errorText(x));
      setBusy(false);
    }
  }

  return (
    <Sheet title="دعوة للجمعية العمومية" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <label>
          عنوان الاجتماع
          <input required maxLength={200} value={f.title} onChange={(e) => set({ title: e.target.value })} />
        </label>
        <label>
          المكان
          <input required maxLength={200} value={f.place} onChange={(e) => set({ place: e.target.value })} />
        </label>
        <label>
          يوم تسليم الدعوة للأعضاء
          <input type="date" required max={localDate()} value={f.invited} onChange={(e) => set({ invited: e.target.value })} />
        </label>
        <div className="grid2" style={{ marginBottom: 0 }}>
          <label>
            يوم الاجتماع
            <input type="date" required value={f.day} onChange={(e) => set({ day: e.target.value, secondDay: e.target.value })} />
          </label>
          <label>
            الساعة
            <input type="time" required value={f.time} onChange={(e) => set({ time: e.target.value })} />
          </label>
          <label>
            الاجتماع التاني لو العدد ماكملش
            <input type="date" required value={f.secondDay} onChange={(e) => set({ secondDay: e.target.value })} />
          </label>
          <label>
            الساعة
            <input type="time" required value={f.secondTime} onChange={(e) => set({ secondTime: e.target.value })} />
          </label>
        </div>
        <p className="small muted">القانون بيطلب 15 يوم على الأقل بين تسليم الدعوة والاجتماع، والاجتماع التاني بعد الأول بساعة على الأقل و15 يوم بالكتير.</p>

        <h3 style={{ margin: 0 }}>القرارات اللي هيتصوّت عليها</h3>
        {items.map((item, i) => (
          <DecisionFields key={i} n={i + 1} value={item} onChange={(v) => setItems(items.map((x, j) => (j === i ? v : x)))} onRemove={items.length > 1 ? () => setItems(items.filter((_, j) => j !== i)) : undefined} />
        ))}
        <div className="chips" role="group" aria-label="قرارات جاهزة">
          {ready
            .filter((r) => !items.some((i) => i.title === r.title))
            .map((r) => (
              <button key={r.title} type="button" onClick={() => setItems([...items.filter((i) => i.title.trim()), r])}>
                + {r.title}
              </button>
            ))}
        </div>
        <button type="button" onClick={() => setItems([...items, { ...NEW_DECISION }])}>
          + قرار تاني
        </button>
        <label>
          باقي جدول الأعمال (اختياري)
          <textarea maxLength={5000} value={f.agenda} onChange={(e) => set({ agenda: e.target.value })} />
        </label>
        {err && <p className="error" role="alert">{err}</p>}
        <button type="submit" className="primary large" disabled={busy}>
          {busy ? 'جارٍ الحفظ...' : 'ابعت الدعوة'}
        </button>
      </form>
    </Sheet>
  );
}

export function DecisionFields({ n, value, onChange, onRemove }: { n?: number; value: DecisionDraft; onChange: (v: DecisionDraft) => void; onRemove?: () => void }) {
  return (
    <div className="decision-fields">
      <label>
        {n ? `القرار ${n}` : 'نص القرار'}
        <input maxLength={300} placeholder="مثال: رفع اشتراك الصيانة إلى 300 جنيه" value={value.title} onChange={(e) => onChange({ ...value, title: e.target.value })} />
      </label>
      <label className="check">
        <input type="checkbox" checked={value.board} onChange={(e) => onChange({ ...value, board: e.target.checked, secret: e.target.checked })} />
        <span>انتخاب أو عزل حد من المجلس (سري بحكم اللائحة)</span>
      </label>
      {onRemove && (
        <button type="button" className="link danger" onClick={onRemove}>
          شيل القرار ده
        </button>
      )}
    </div>
  );
}
