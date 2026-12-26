import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useBuilding } from '../../hooks';
import { num } from '../../lib/dates';
import { errorText } from '../../lib/errors';
import { elementToPdf } from '../../services/pdf';
import { useBuildingOps } from '../../services/unionOps';
import { attends, CHOICES, fmtWhen, quorum, share, type Assembly, type VoteItem } from '../../services/votes';

/** The papers the law wants on paper: the invitation members sign for, and the minutes with the attendance sheet. */
export function AssemblyPaper({ assembly: a, items, kind }: { assembly: Assembly; items: VoteItem[]; kind: 'invite' | 'minutes' }) {
  const building = useBuilding();
  const { regNumber } = useBuildingOps(building?.id ?? '').registry;
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const q = quorum(a);
  const list = [...items].sort((x, y) => x.createdAt.localeCompare(y.createdAt));

  async function pdf(share: boolean) {
    setBusy(true);
    setErr('');
    try {
      await elementToPdf(ref.current!, `${kind === 'invite' ? 'دعوة' : 'محضر'}-${a.title}.pdf`, share);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="report">
      <div className="actions no-print" style={{ marginBottom: '1rem' }}>
        <Link to={`/votes?a=${a.id}`}>رجوع للاجتماع</Link>
        <button type="button" className="primary" onClick={() => window.print()}>طباعة</button>
        <button type="button" disabled={busy} onClick={() => pdf(false)}>{busy ? 'جارٍ التجهيز...' : 'تنزيل كملف'}</button>
        <button type="button" disabled={busy} onClick={() => pdf(true)}>مشاركة</button>
      </div>
      {err && <p className="error">{err}</p>}
      <div ref={ref} className="ga-report">
        <div style={{ textAlign: 'center' }}>
          <h2 style={{ margin: 0 }}>{kind === 'invite' ? 'دعوة لحضور الجمعية العمومية' : 'محضر اجتماع الجمعية العمومية'}</h2>
          <p>
            <strong>اتحاد شاغلي {building?.name ?? 'العقار'}</strong>
            {building?.address ? ` · ${building.address}` : ''}
            {regNumber && ` · رقم القيد ${regNumber}`}
          </p>
        </div>
        <p>
          <strong>{a.title}</strong>
          <br />
          المكان: {a.place}
          <br />
          الاجتماع الأول: {fmtWhen(a.meetsAt)}
          <br />
          الاجتماع الثاني إذا لم يكتمل النصاب: {fmtWhen(a.secondAt)}
          {kind === 'minutes' && a.startedAt && (
            <>
              <br />
              انعقد الاجتماع {a.session === 2 ? 'الثاني' : 'الأول'} وبدأ {fmtWhen(a.startedAt)}
              {a.endedAt && ` وانتهى ${fmtWhen(a.endedAt)}`}، بحضور {num(q.attending)} من {num(q.members)} عضواً بأنفسهم أو بتوكيل.
            </>
          )}
        </p>

        <h3>{kind === 'invite' ? 'جدول الأعمال' : 'القرارات والتصويت'}</h3>
        <ol>
          {list
            .filter((v) => (kind === 'invite' ? !v.late && v.status !== 'cancelled' : v.status === 'closed'))
            .map((v) => (
              <li key={v.id}>
                {v.title}
                {v.board && ' (اقتراع سري)'}
                {v.late && ' (بند مستجد)'}
                {v.details && <div className="small">{v.details}</div>}
                {kind === 'minutes' && v.result && (
                  <div className="small">
                    {CHOICES.map(([c, label]) => `${label} ${num(share(v.result!.choices[c]?.w ?? 0, v.result!.entitledWeight ?? 0))}% (${num(v.result!.choices[c]?.n ?? 0)} وحدة)`).join(' · ')}. النتيجة:{' '}
                    <strong>{v.result.passed ? 'تمت الموافقة' : 'لم تتم الموافقة'}</strong>
                  </div>
                )}
              </li>
            ))}
        </ol>
        {a.agenda && <p style={{ whiteSpace: 'pre-line' }}>{a.agenda}</p>}
        {kind === 'minutes' && a.notes && <p style={{ whiteSpace: 'pre-line' }}>{a.notes}</p>}
        {kind === 'invite' && <p className="small">من يتعذر عليه الحضور يبلغ رئيس الاتحاد كتابةً قبل الموعد، وله أن ينيب عضواً آخر من أعضاء الجمعية. لا يُحسب صوت من عليه متأخرات. (المادتان 81 و82 من القانون 119 لسنة 2008، والمادة 165 من لائحته)</p>}

        <h3>{kind === 'invite' ? 'استلام الدعوة' : 'ورقة الحضور'}</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الوحدة</th>
                <th>العضو</th>
                <th>{kind === 'invite' ? 'تاريخ الاستلام' : 'الحضور'}</th>
                <th>التوقيع</th>
              </tr>
            </thead>
            <tbody>
              {a.units.map((u) => (
                <tr key={u.unit}>
                  <td className="num">{u.unit}</td>
                  <td>{u.name}</td>
                  <td>
                    {kind === 'minutes' &&
                      (u.attendance === 'present' ? 'حاضر' : attends(a, u.unit) ? `ينوب عنه عضو وحدة ${u.proxyUnit}` : u.attendance === 'excused' || u.attendance === 'proxy' ? 'معتذر' : 'غائب')}
                  </td>
                  <td style={{ minWidth: '8rem' }}></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {kind === 'minutes' && (
          <>
            <p className="small">
              وزن الأصوات {a.basis === 'land' ? 'بنصيب كل وحدة من الأرض' : 'بمساحة كل وحدة بشكل تقريبي، لأن نصيب الأرض غير مسجل'}، ومتر التجاري والإداري بمترين (مادة 157 من اللائحة).
            </p>
            <p>توقيع رئيس الاتحاد: ........................ توقيع أمين الصندوق: ........................</p>
          </>
        )}
      </div>
    </section>
  );
}
