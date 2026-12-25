import { useEffect, useMemo, useState } from 'react';
import { fmtMonth, num } from '../../lib/dates';
import { byArea, FREE_LIMITS, percentOf, sitePlaces, siteUsage, type Place, type Usage } from '../../services/platform';
import { useContent } from '../../services/siteContent';
import { OCCUPANT_LABEL } from '../../types';
import { errorText } from '../../lib/errors';

const mb = (bytes: number) => (bytes / 1024 ** 2).toLocaleString('ar-EG', { maximumFractionDigits: 1 });

/** The usage statement: how many buildings, units and users there are, what they did lately, and how much of the free plan is used. */
export function UsageTab() {
  const [data, setData] = useState<{ u: Usage; places: Place[] } | null>(null);
  const [err, setErr] = useState('');
  const { districts } = useContent('city');
  useEffect(() => {
    Promise.all([siteUsage(), sitePlaces()]).then(
      ([u, places]) => setData({ u, places }),
      (e) => setErr(errorText(e)),
    );
  }, []);
  const areas = useMemo(() => (data ? byArea(data.places, districts) : []), [data, districts]);

  if (err) return <p className="error">{err}</p>;
  if (!data) return <p className="center">جارٍ التحميل...</p>;
  const { u } = data;
  const people: [string, number][] = [
    ['مديرين عمارات', u.admins],
    [OCCUPANT_LABEL.owner, u.occupants.owner ?? 0],
    [OCCUPANT_LABEL.resident, u.occupants.resident ?? 0],
    [OCCUPANT_LABEL.tenant, u.occupants.tenant ?? 0],
    ['ليهم وحدة من غير تحديد صفتهم', u.occupants.unknown ?? 0],
    ['مقدمي خدمة', u.contractors],
    ['حسابات لسه من غير عمارة أو كمبوند', u.no_building],
    ['حسابات موقوفة', u.suspended],
    ['حسابات ملغية', u.cancelled],
  ];
  const activity: [string, number][] = [
    ['عمارات سجلت حاجة', u.active_buildings],
    ['مصروفات ودفعات اتسجلت', u.activity.transactions],
    ['إثباتات دفع من السكان', u.activity.proofs],
    ['بلاغات صيانة', u.activity.tickets],
    ['إعلانات', u.activity.announcements],
  ];
  return (
    <>
      <div className="section-head">
        <h2>بيان حجم الاستخدام: {new Date().toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' })}</h2>
        <button type="button" className="no-print" onClick={() => window.print()}>
          طباعة أو حفظ PDF
        </button>
      </div>
      <div className="cards">
        <Stat label="العمارات" value={u.buildings} note={`${num(u.new_buildings)} جديدة آخر 30 يوم`} />
        <Stat label="الشقق والمحلات" value={u.units} note={`${num(u.linked_units)} منها ليها مستخدم مسجل`} />
        <Stat label="المستخدمين" value={u.users} note={`${num(u.new_users)} جديد آخر 30 يوم`} />
        <Stat label="الكمبوندات" value={u.compounds} />
      </div>
      <div className="two-col even" style={{ marginTop: '1.25rem' }}>
        <div className="panel inline">
          <h2>المستخدمين</h2>
          <Counts rows={people} />
          <p className="muted small">اللي ليه أكتر من صفة بيتعد في كل واحدة.</p>
        </div>
        <div className="panel inline">
          <h2>النشاط آخر 30 يوم</h2>
          <Counts rows={activity} />
        </div>
      </div>
      <div className="panel inline">
        <h2>المساحة المجانية</h2>
        <Counts
          rows={[
            ['قاعدة البيانات', `${mb(u.db_bytes)} من ${mb(FREE_LIMITS.db_bytes)} ميجا (${num(percentOf(u.db_bytes, FREE_LIMITS.db_bytes))}٪)`],
            ['الصور والملفات', `${mb(u.file_bytes)} من ${mb(FREE_LIMITS.file_bytes)} ميجا (${num(percentOf(u.file_bytes, FREE_LIMITS.file_bytes))}٪)، ${num(u.files)} ملف`],
            ['مستخدمين سجلوا دخول آخر 30 يوم', `${num(u.signed_in)} من ${num(FREE_LIMITS.monthly_users)}`],
          ]}
        />
        <p className="muted small">دي حدود الخطة المجانية في Supabase. حجم النقل الشهري (5 جيجا) بيظهر في لوحة Supabase بس.</p>
      </div>
      <div className="panel inline">
        <h2>التسجيل شهر بشهر</h2>
        <table>
          <thead>
            <tr>
              <th>الشهر</th>
              <th>مستخدمين جداد</th>
              <th>عمارات جديدة</th>
            </tr>
          </thead>
          <tbody>
            {u.months.map((m) => (
              <tr key={m.month}>
                <td>{fmtMonth(m.month)}</td>
                <td className="num">{num(m.users)}</td>
                <td className="num">{num(m.buildings)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="panel inline">
        <h2>حسب الحي</h2>
        {areas.length === 0 ? (
          <p className="muted">لسه مفيش عمارات أو كمبوندات مسجلة.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>الحي</th>
                <th>عمارات</th>
                <th>وحدات</th>
                <th>كمبوندات</th>
              </tr>
            </thead>
            <tbody>
              {areas.map((a) => (
                <tr key={a.name}>
                  <td>{a.name}</td>
                  <td className="num">{num(a.buildings)}</td>
                  <td className="num">{num(a.units)}</td>
                  <td className="num">{num(a.compounds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="muted small">الأرقام دي أعداد بس. مدفوعات وحسابات كل عمارة خاصة بأعضائها ومش بتظهر هنا.</p>
    </>
  );
}

function Stat({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="card">
      <span>{label}</span>
      <strong>{num(value)}</strong>
      {note && <small>{note}</small>}
    </div>
  );
}

function Counts({ rows }: { rows: [string, number | string][] }) {
  return (
    <dl className="usage-list">
      {rows.map(([label, value]) => (
        <div key={label} style={{ display: 'contents' }}>
          <dt>{label}</dt>
          <dd>{typeof value === 'number' ? num(value) : value}</dd>
        </div>
      ))}
    </dl>
  );
}
