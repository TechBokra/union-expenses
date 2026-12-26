import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useBuilding, useTransactions } from '../hooks';
import { fmtDay, num } from '../lib/dates';
import { localDate, useToday } from '../lib/today';
import { recordElection, recordFinalAccount, saveRegistration } from '../services/decisions';
import { boardTerm, finalAccountDue, lacksVicePresident, needsUnion, unsentMinutes } from '../services/legal';
import { useBuildingOps } from '../services/unionOps';
import { useVotes } from '../services/votes';
import { useIsAdmin, useSession } from '../store/session';
import type { UnionRegistry } from '../types';
import { decisionText, DecisionSheet } from './DecisionField';
import { Foot, useSave } from './MoneyFields';
import { Sheet } from './Sheet';
import { DateInput } from './DateInput';

const plainYear = (y: number) => num(y).replace(/٬/g, '');
const days = (n: number) => (n === 1 ? 'يوم واحد' : n === 2 ? 'يومين' : n <= 10 ? `${num(n)} أيام` : `${num(n)} يوم`);

/** The union's registration, the board's term, last year's account and the minutes: what is recorded, and what is due. */
export function UnionPapers() {
  const buildingId = useSession((s) => s.buildingId);
  const isAdmin = useIsAdmin();
  const { registry, boardMembers, finalAccounts } = useBuildingOps(buildingId);
  const unitCount = useBuilding()?.unitCount ?? 0;
  const transactions = useTransactions();
  const assemblies = useVotes(buildingId)?.assemblies ?? [];
  const { day } = useToday();
  const [open, setOpen] = useState<'registration' | 'election' | 'account' | null>(null);
  const close = () => setOpen(null);

  const term = boardTerm(registry, day);
  const due = finalAccountDue({ unitCount, transactions, accounts: finalAccounts, today: day });
  const unsent = unsentMinutes(assemblies);
  const lastYear = Number(day.slice(0, 4)) - 1;
  const [year, setYear] = useState(lastYear);

  return (
    <div className="panel inline">
      <h3 style={{ marginTop: 0 }}>أوراق الاتحاد ومواعيده</h3>
      {!needsUnion(unitCount) && unitCount > 0 && <p className="muted small">الاتحاد إلزامي من 5 وحدات. عمارتك أصغر، فالبيانات دي اختيارية.</p>}
      <ul className="rows papers">
        <li>
          <div>
            <strong>رقم قيد الاتحاد</strong>
            <small>
              {registry.regNumber
                ? [registry.regNumber, registry.regDate && fmtDay(registry.regDate), registry.regOffice].filter(Boolean).join(' · ')
                : 'لسه ما اتسجلش. الرقم بييجي من الوحدة المحلية بعد قيد الاتحاد.'}
            </small>
          </div>
          {isAdmin && (
            <div className="end">
              <button type="button" className="link" onClick={() => setOpen('registration')}>
                {registry.regNumber ? 'تعديل' : 'اكتبه'}
              </button>
            </div>
          )}
        </li>
        <li>
          <div>
            <strong>مدة مجلس الإدارة: 3 سنين</strong>
            {term ? (
              <>
                <small>اتنتخب يوم {fmtDay(registry.boardElectedOn!)}{registry.boardNote ? `: ${registry.boardNote}` : ''}</small>
                <small className={term.state === 'over' ? 'bad-text' : term.state === 'soon' ? 'warn-text' : ''}>
                  {term.state === 'over'
                    ? `المدة خلصت يوم ${fmtDay(term.ends)}. ادعي الجمعية لانتخاب مجلس جديد.`
                    : `بتخلص يوم ${fmtDay(term.ends)}${term.state === 'soon' ? `، فاضل ${days(term.daysLeft)}. الدعوة للانتخاب لازم توصل قبل الاجتماع بـ15 يوم.` : ''}`}
                </small>
              </>
            ) : (
              <small>اكتب يوم الانتخاب، وهنفكّرك قبل المدة ما تخلص.</small>
            )}
          </div>
          {isAdmin && (
            <div className="end">
              <button type="button" className="link" onClick={() => setOpen('election')}>
                سجّل الانتخاب
              </button>
            </div>
          )}
        </li>
        {lacksVicePresident(unitCount, boardMembers) && (
          <li>
            <div>
              <strong>نائب الرئيس</strong>
              <small className="warn-text">العمارة أكتر من 7 وحدات، والقانون بيطلب انتخاب نائب للرئيس. ضيفه في المجلس تحت.</small>
            </div>
            <div className="end">
              <Link to="/law?m=law-78">مادة 78</Link>
            </div>
          </li>
        )}
        <li>
          <div>
            <strong>الحساب الختامي</strong>
            {due && (
              <small className={due.daysLeft < 0 ? 'bad-text' : due.daysLeft <= 30 ? 'warn-text' : ''}>
                حساب {plainYear(due.year)} {due.daysLeft < 0 ? `كان لازم يتعرض على الجمعية لحد ${fmtDay(due.deadline)}` : `لازم يتعرض على الجمعية لحد ${fmtDay(due.deadline)}`}
              </small>
            )}
            {finalAccounts.map((a) => (
              <small key={a.year}>
                {plainYear(a.year)}: {decisionText(a.decidedOn, a.decisionNote)}
              </small>
            ))}
            {!due && !finalAccounts.length && <small>بيتعرض على الجمعية خلال شهرين من آخر السنة.</small>}
          </div>
          <div className="end">
            <Link to="/general-assembly">التقرير</Link>
            {isAdmin && (
              <button type="button" className="link" onClick={() => setOpen('account')}>
                سجّل الموافقة
              </button>
            )}
          </div>
        </li>
        {unsent.length > 0 && (
          <li>
            <div>
              <strong>صور المحاضر للوحدة المحلية</strong>
              <small>{unsent.length === 1 ? `«${unsent[0].title}» لسه ما اتعلّمش إنه اتبعت` : `${num(unsent.length)} محاضر لسه ما اتعلّمش إنها اتبعتت`}</small>
            </div>
            <div className="end">
              <Link to={unsent.length === 1 ? `/votes?a=${unsent[0].id}` : '/votes'}>افتح</Link>
            </div>
          </li>
        )}
      </ul>
      <p className="muted small">
        مدة المجلس من <Link to="/law?m=reg-161">مادة 161 من اللائحة</Link>، والحساب الختامي من <Link to="/law?m=reg-173">مادة 173</Link>. ما لقيناش في القانون عدد أيام محدد لإرسال المحضر.
      </p>

      {open === 'registration' && <Registration buildingId={buildingId} registry={registry} onClose={close} />}
      {open === 'election' && (
        <DecisionSheet title="انتخاب مجلس الإدارة" board label="حفظ" onSave={(r) => recordElection(buildingId, r)} onClose={close}>
          <p className="small">المدة 3 سنين من يوم الانتخاب. أسماء المجلس بتتكتب في الجدول تحت.</p>
        </DecisionSheet>
      )}
      {open === 'account' && (
        <DecisionSheet title="موافقة الجمعية على الحساب الختامي" onSave={(r) => recordFinalAccount(buildingId, year, r)} onClose={close}>
          <label>
            حساب سنة
            <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {[0, 1, 2, 3, 4].map((n) => (
                <option key={n} value={lastYear - n}>
                  {plainYear(lastYear - n)}
                </option>
              ))}
            </select>
          </label>
        </DecisionSheet>
      )}
    </div>
  );
}

function Registration({ buildingId, registry, onClose }: { buildingId: string; registry: UnionRegistry; onClose: () => void }) {
  const [f, setF] = useState({ regNumber: registry.regNumber ?? '', regDate: registry.regDate ?? '', regOffice: registry.regOffice ?? '' });
  const { busy, err, save } = useSave(onClose);
  return (
    <Sheet title="قيد الاتحاد" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save(() => saveRegistration(buildingId, { regNumber: f.regNumber.trim(), regDate: f.regDate, regOffice: f.regOffice.trim() }));
        }}
      >
        <label>
          رقم القيد
          <input maxLength={60} value={f.regNumber} onChange={(e) => setF({ ...f, regNumber: e.target.value })} />
        </label>
        <label>
          تاريخ القيد
          <DateInput max={localDate()} value={f.regDate} onChange={(v) => setF({ ...f, regDate: v })} />
        </label>
        <label>
          الجهة
          <input maxLength={120} placeholder="مثال: جهاز مدينة الشروق" value={f.regOffice} onChange={(e) => setF({ ...f, regOffice: e.target.value })} />
        </label>
        <p className="muted small">الرقم بيظهر على الدعوة والمحضر المطبوعين.</p>
        <Foot err={err} busy={busy} label="حفظ" />
      </form>
    </Sheet>
  );
}
