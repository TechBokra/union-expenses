import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminOnly } from '../components/Can';
import { db } from '../db';
import { useBuilding, useCategories } from '../hooks';
import { money } from '../services/export';
import { summarize } from '../services/reports';
import { useFilters } from '../store/filters';
import { useIsAdmin } from '../store/session';
import type { Building } from '../types';

export function BuildingPage() {
  const building = useBuilding();
  const isAdmin = useIsAdmin();
  const { list } = useCategories();
  const setFilters = useFilters((s) => s.set);
  const [draft, setDraft] = useState<Building | undefined>();
  const [saved, setSaved] = useState(false);
  useEffect(() => setDraft(building), [building]);
  const rows =
    useLiveQuery(() => (building ? db.transactions.where('buildingId').equals(building.id).toArray() : []), [building?.id]) ?? [];
  const month = new Date().toISOString().slice(0, 7);
  const paidUnits = new Set(
    rows.filter((t) => t.type === 'income' && t.status === 'Paid' && t.date.startsWith(month) && t.unitNumber).map((t) => t.unitNumber),
  );

  if (!building || !draft) return <p>...</p>;

  async function save() {
    if (!draft) return;
    await db.buildings.put({ ...draft, unitCount: Math.max(1, Math.floor(draft.unitCount)) });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  const field = (key: keyof Building, label: string, type = 'text') => (
    <label>
      {label}
      <input
        type={type}
        disabled={!isAdmin}
        value={String(draft[key])}
        onChange={(e) => setDraft({ ...draft, [key]: type === 'number' ? Number(e.target.value) : e.target.value })}
      />
    </label>
  );

  return (
    <section>
      <header className="page-head">
        <h1>{building.name}</h1>
      </header>
      <div className="panel inline">
        <div className="grid2">
          {field('name', 'اسم المبنى')}
          {field('address', 'العنوان')}
          {field('unitCount', 'عدد الوحدات', 'number')}
          {field('adminContact', 'مسؤول التواصل')}
        </div>
        <AdminOnly>
          <button className="primary" onClick={save}>
            حفظ بيانات المبنى
          </button>
          {saved && <span className="ok"> تم الحفظ</span>}
        </AdminOnly>
      </div>

      <h3>الالتزامات والمصروفات حسب الفئة</h3>
      <div className="two-col">
        {list.map((c) => {
          const s = summarize(rows.filter((t) => t.categoryId === c.id));
          return (
            <div key={c.id} className="panel inline">
              <h4>{c.name}</h4>
              <p>المصروفات: {money(s.expense)}</p>
              <p>الإيرادات: {money(s.income)}</p>
              <p className={s.unpaid ? 'warn-text' : ''}>غير مدفوع: {money(s.unpaid)}</p>
              <Link to="/transactions" onClick={() => setFilters({ categoryId: c.id })}>
                عرض المعاملات ←
              </Link>
            </div>
          );
        })}
      </div>

      <h3>
        الشقق هذا الشهر ({month}): دفعت {paidUnits.size} من {building.unitCount}
      </h3>
      <div className="units">
        {Array.from({ length: building.unitCount }, (_, i) => String(i + 1)).map((u) => (
          <span key={u} className={`unit ${paidUnits.has(u) ? 'paid' : ''}`} title={paidUnits.has(u) ? 'مدفوع' : 'لم يدفع'}>
            {u}
          </span>
        ))}
      </div>
      <p className="muted">الأخضر يعني أن الشقة لها إيراد مدفوع مسجّل هذا الشهر. سجّل الدفعات من صفحة المدفوعات.</p>
    </section>
  );
}
