import { useSomeRows } from '../../components/MoreRows';
import { fmtDay } from '../../lib/dates';
import { money } from '../../services/export';
import { STATUS_LABEL } from '../../types';
import { everyLabel } from '../fund/sheets';
import { BuildingPills, useMyWork } from './parts';

/** What the building owes the provider and what it has paid. Written by the admins only. */
export function ProviderDues() {
  const { all, here } = useMyWork();
  const rows = useSomeRows(here?.money ?? []);
  if (!all) return <p className="center">جارٍ التحميل...</p>;
  return (
    <section className="provider">
      <header className="page-head">
        <div>
          <h1>حسابي</h1>
          <p className="page-head-sub">المبالغ دي بتسجلها إدارة العمارة. لو في حاجة ناقصة أو غلط كلّمهم.</p>
        </div>
      </header>
      <BuildingPills all={all} />
      <div className="cards provider-sums">
        <div className={`card ${here?.owed ? 'warn' : ''}`}>
          <span>ليك عند العمارة</span>
          <strong>{money(here?.owed ?? 0)}</strong>
        </div>
        <div className="card good">
          <span>خدته قبل كده</span>
          <strong>{money(here?.paid ?? 0)}</strong>
        </div>
      </div>
      {!!here?.contracts.length && (
        <>
          <div className="section-head">
            <h3>الاتفاق الثابت</h3>
          </div>
          <ul className="rows">
            {here.contracts.map((c) => (
              <li key={c.id}>
                <strong>{c.name}</strong>
                <span className="num">
                  {money(c.amount)} {everyLabel(c.everyMonths)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="section-head">
        <h3>كل المبالغ</h3>
      </div>
      {rows.shown.length ? (
        <ul className="rows">
          {rows.shown.map((m) => (
            <li key={m.id}>
              <div>
                <strong>{m.description}</strong>
                <small>{fmtDay(m.date)}</small>
              </div>
              <div className="end">
                <b className="num">{money(m.amount)}</b>
                <span className={`tag ${m.status}`}>{STATUS_LABEL[m.status]}</span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty-state">
          <p>لسه مفيش مبالغ متسجلة ليك.</p>
        </div>
      )}
      {rows.more}
    </section>
  );
}
