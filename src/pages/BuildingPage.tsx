import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import buildingFacadeImg from '../assets/images/building_facade_default_1796933964826.jpg';
import { BuildingPhoto } from '../components/BuildingPhoto';
import { AdminOnly } from '../components/Can';
import { UnitsEditor } from '../components/UnitsEditor';
import { api, mutate } from '../data';
import { useBuilding, useBuildingPhoto, useCategories, useTransactions, useUnits } from '../hooks';
import { money } from '../services/export';
import { summarize } from '../services/reports';
import { useFilters } from '../store/filters';
import { useIsAdmin } from '../store/session';
import { UNIT_OCCUPANCY_LABEL, type Building } from '../types';

export function BuildingPage() {
  const building = useBuilding();
  const photo = useBuildingPhoto();
  const isAdmin = useIsAdmin();
  const { list } = useCategories();
  const units = useUnits();
  const setFilters = useFilters((s) => s.set);
  const [draft, setDraft] = useState<Building | undefined>();
  const [saved, setSaved] = useState(false);
  const [splitAmount, setSplitAmount] = useState(0);
  const [splitMode, setSplitMode] = useState<'area' | 'equal'>('area');

  useEffect(() => setDraft(building), [building]);
  const rows = useTransactions();
  const month = new Date().toISOString().slice(0, 7);
  const paidUnits = new Set(
    rows.filter((t) => t.type === 'income' && t.status === 'Paid' && t.date.startsWith(month) && t.unitNumber).map((t) => t.unitNumber),
  );

  if (!building || !draft) return <p className="center">جارٍ تحميل بيانات العمارة...</p>;

  async function save() {
    if (!draft) return;
    const b = { ...draft, unitCount: Math.max(1, Math.floor(draft.unitCount)) };
    await mutate(() => api.updateBuilding(b));
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  const field = (key: keyof Building, label: string, type = 'text') => (
    <label>
      {label}
      <input
        type={type}
        disabled={!isAdmin}
        value={String(draft[key] ?? '')}
        onChange={(e) => setDraft({ ...draft, [key]: type === 'number' ? Number(e.target.value) : e.target.value })}
      />
    </label>
  );

  const totalArea = units.reduce((s, u) => s + u.areaM2, 0);
  const effectiveAreaMode = splitMode === 'area' && totalArea > 0;
  const shareOf = (areaM2: number) =>
    splitAmount <= 0
      ? 0
      : effectiveAreaMode
        ? Math.round((splitAmount * (areaM2 / totalArea)) * 100) / 100
        : units.length > 0
          ? Math.round((splitAmount / units.length) * 100) / 100
          : 0;

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>{building.name}</h1>
          <p className="page-head-sub">
            {building.address} · {building.unitCount} وحدة سكنية
          </p>
        </div>
      </header>

      <div className="hero" style={{ marginBottom: '1.25rem' }}>
        <div className="building-photo-wrap">
          <img
            className="building-photo"
            src={photo || buildingFacadeImg}
            alt={building.name}
            referrerPolicy="no-referrer"
          />
        </div>
        <div className="panel">
          <div className="grid2">
            {field('name', 'اسم المبنى')}
            {field('address', 'العنوان')}
            {field('unitCount', 'عدد الوحدات', 'number')}
            {field('adminContact', 'مسؤول التواصل')}
          </div>
          <AdminOnly>
            <div className="actions">
              <button className="primary" onClick={save}>
                حفظ بيانات المبنى
              </button>
              {saved && <span className="ok">تم الحفظ</span>}
            </div>
          </AdminOnly>
        </div>
      </div>

      {api.uploadBuildingPhoto && <BuildingPhoto />}

      <h3>الصندوقان المستقلان: الإقامة والتشغيل مقابل التزامات العمارة</h3>
      <div className="two-col even">
        {list.map((c) => {
          const s = summarize(rows.filter((t) => t.categoryId === c.id));
          const isRes = c.key === 'internal_residents';
          return (
            <div key={c.id} className="panel inline">
              <div className="section-head" style={{ margin: '0 0 0.35rem' }}>
                <h4 style={{ margin: 0 }}>{c.name}</h4>
                <span className="muted small">{isRes ? 'تخص الشاغل' : 'تخص المالك'}</span>
              </div>
              <p className="muted small">
                {isRes
                  ? 'مصروفات التشغيل اليومي (بواب، نظافة، كهرباء السلم والموتور)'
                  : 'التزامات الأصول والصيانة الكبرى (مصعد، واجهة، سطح، شبكات)'}
              </p>
              <p>
                الإيرادات: <strong className="num">{money(s.income)}</strong> · المصروفات:{' '}
                <strong className="num">{money(s.expense)}</strong>
              </p>
              <p>
                الرصيد الصافي:{' '}
                <strong className={`num ${s.balance < 0 ? 'bad-text' : 'ok'}`}>{money(s.balance)}</strong>
                {s.unpaid > 0 && <span className="warn-text num"> · غير مدفوع: {money(s.unpaid)}</span>}
              </p>
              <Link to="/transactions" onClick={() => setFilters({ categoryId: c.id })}>
                عرض معاملات هذا الصندوق ←
              </Link>
            </div>
          );
        })}
      </div>

      <AdminOnly>
        <div className="panel inline">
          <div className="section-head" style={{ margin: '0 0 0.5rem' }}>
            <h4 style={{ margin: 0 }}>حاسبة توزيع التزام عمارة استثنائي على الملاك</h4>
            <span className="muted small">لأعمال الترميم أو الصيانة الكبرى</span>
          </div>
          <div className="filters" style={{ marginBottom: splitAmount > 0 ? '0.9rem' : 0 }}>
            <label>
              إجمالي التكلفة (ج.م)
              <input
                type="number"
                min="0"
                placeholder="مثال: 12000"
                value={splitAmount || ''}
                onChange={(e) => setSplitAmount(Number(e.target.value))}
              />
            </label>
            <label>
              طريقة التوزيع
              <select value={splitMode} onChange={(e) => setSplitMode(e.target.value as 'area' | 'equal')}>
                <option value="area">حسب مساحة الشقة (م²)</option>
                <option value="equal">بالتساوي على جميع الشقق</option>
              </select>
            </label>
          </div>
          {splitAmount > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>الشقة</th>
                    <th>حالة الإشغال</th>
                    <th className="num">المساحة (م²)</th>
                    <th className="num">النصيب المستحق (على المالك)</th>
                  </tr>
                </thead>
                <tbody>
                  {units.map((u) => (
                    <tr key={u.unitNumber}>
                      <td className="num">شقة {u.unitNumber}</td>
                      <td>{UNIT_OCCUPANCY_LABEL[u.occupancy]}</td>
                      <td className="num">{u.areaM2 || '—'}</td>
                      <td className="num">
                        <strong>{money(shareOf(u.areaM2))}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </AdminOnly>

      <h3>
        الشقق هذا الشهر ({month}): دفعت {paidUnits.size} من {building.unitCount}
      </h3>
      <UnitsEditor paidUnits={paidUnits} />
    </section>
  );
}
