import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AreaPicker } from '../components/AreaPicker';
import buildingFacadeImg from '../assets/images/building_facade_default_1796933964826.jpg';
import { BuildingPhoto } from '../components/BuildingPhoto';
import { BuildingLinkCard } from '../components/BuildingLinkCard';
import { AdminOnly } from '../components/Can';
import { UnitSets } from '../components/UnitSets';
import { UnitTarget } from '../components/UnitTarget';
import { UnitsEditor } from '../components/UnitsEditor';
import { api, mutate } from '../data';
import { useBuilding, useBuildingPhoto, useCategories, useTransactions, useUnits } from '../hooks';
import { money } from '../services/export';
import { ALL_ITEMS, itemInfo } from '../services/expenseItems';
import { exemptUnits, landKnown, lawWeight } from '../services/shares';
import { shareOut } from '../services/split';
import { round2, summarizeByFund } from '../services/reports';
import {
  addSpecialAssessment,
  appendAuditLog,
  deleteSpecialAssessment,
  opsSaved,
  requireOps,
  saveBuildingFinanceConfig,
  useBuildingOps,
} from '../services/unionOps';
import { useFilters } from '../store/filters';
import { useCanInspectAll, useIsAdmin, useSession } from '../store/session';
import {
  UNIT_OCCUPANCY_LABEL,
  UNIT_TYPE_LABEL,
  type Building,
  type BuildingFinanceConfig,
} from '../types';
import { localDate, useToday } from '../lib/today';
import { errorText } from '../lib/errors';

export function BuildingPage() {
  const building = useBuilding();
  const photo = useBuildingPhoto();
  const isAdmin = useIsAdmin();
  const canInspect = useCanInspectAll();
  const { buildingId, name: actorName, role } = useSession();
  const { list } = useCategories();
  const units = useUnits();
  const ops = useBuildingOps(buildingId);
  const setFilters = useFilters((s) => s.set);

  // The home page links straight to the units (?t=units). The page draws in steps, so it is held there for the first moment.
  const unitsHead = useRef<HTMLHeadingElement>(null);
  const toUnits = useSearchParams()[0].get('t') === 'units';
  useEffect(() => {
    if (!toUnits) return;
    const go = () => unitsHead.current?.scrollIntoView();
    go();
    const again = window.setTimeout(go, 400);
    return () => window.clearTimeout(again);
  }, [toUnits, building?.id]);

  const [draft, setDraft] = useState<Building | undefined>();
  const [finDraft, setFinDraft] = useState<BuildingFinanceConfig>(ops.financeConfig);
  const [saved, setSaved] = useState(false);
  const [finSaved, setFinSaved] = useState(false);
  const [saveErr, setSaveErr] = useState('');

  const [splitTitle, setSplitTitle] = useState('');
  const [splitAmount, setSplitAmount] = useState(0);
  const [splitMode, setSplitMode] = useState<'area' | 'equal'>('area');
  const [splitScope, setSplitScope] = useState<'all' | 'residential_only' | 'commercial_only'>('all');
  const [splitItem, setSplitItem] = useState('');
  const [splitGroup, setSplitGroup] = useState('');
  const [splitMsg, setSplitMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [splitBusy, setSplitBusy] = useState(false);

  // Only when the saved data really changed: a background refresh must not wipe what is being typed.
  const savedKey = JSON.stringify(building);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setDraft(building), [savedKey]);
  const financeKey = JSON.stringify(ops.financeConfig);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setFinDraft(ops.financeConfig), [financeKey]);

  const rows = useTransactions();
  const { month } = useToday();
  const paidUnits = new Set(
    rows.filter((t) => t.type === 'income' && t.status === 'Paid' && t.date.startsWith(month) && t.unitNumber).map((t) => t.unitNumber),
  );

  if (!building || !draft) return <p className="center">جارٍ تحميل بيانات العمارة...</p>;

  async function save() {
    if (!draft) return;
    const b = { ...draft, unitCount: Math.max(1, Math.floor(draft.unitCount)) };
    setSaveErr('');
    try {
      await mutate(() => api.updateBuilding(b));
    } catch (e) {
      return setSaveErr(errorText(e, 'تعذّر الحفظ'));
    }
    appendAuditLog(buildingId, {
      actorName: actorName || 'مدير الاتحاد',
      actorRole: 'مدير الاتحاد',
      action: 'تحديث بيانات العمارة',
      target: b.name,
      details: `${b.unitCount} وحدة · ${b.address}`,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  async function saveFinance() {
    saveBuildingFinanceConfig(buildingId, finDraft, {
      name: actorName || 'مدير الاتحاد',
      role: role === 'UnionAdmin' ? 'مدير الاتحاد' : role,
    });
    if (!(await opsSaved(buildingId))) return;
    setFinSaved(true);
    setTimeout(() => setFinSaved(false), 2000);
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

  const group = ops.unitGroups.find((g) => g.id === splitGroup);
  const exempt = exemptUnits(ops.itemExemptions, splitItem);
  const scopedUnits = units.filter((u) => {
    if (exempt.has(u.unitNumber)) return false;
    if (group) return group.unitNumbers.includes(u.unitNumber);
    if (splitScope === 'residential_only') return u.unitType === 'apartment';
    if (splitScope === 'commercial_only') return u.unitType !== 'apartment';
    return true;
  });
  const byLand = landKnown(units);
  const totalArea = scopedUnits.reduce((s, u) => s + lawWeight(u, byLand), 0);
  const missingArea = splitMode === 'area' ? scopedUnits.filter((u) => !lawWeight(u, byLand)) : [];
  const effectiveAreaMode = splitMode === 'area' && totalArea > 0;
  const shares = shareOut(splitAmount, scopedUnits.map((u) => (effectiveAreaMode ? lawWeight(u, byLand) : 1)));
  const shareByUnit = new Map(scopedUnits.map((u, i) => [u.unitNumber, shares[i]]));
  const shareOf = (u: (typeof units)[number]) => shareByUnit.get(u.unitNumber) ?? 0;

  async function commitSpecialAssessment() {
    if (splitAmount <= 0 || scopedUnits.length === 0) return;
    setSplitMsg(null);
    setSplitBusy(true);
    try {
      await requireOps(buildingId);
    } catch (e) {
      setSplitBusy(false);
      return setSplitMsg({ ok: false, text: errorText(e) });
    }
    const perUnit: Record<string, number> = {};
    for (const u of scopedUnits) {
      const amt = shareOf(u);
      if (amt > 0) perUnit[u.unitNumber] = amt;
    }
    addSpecialAssessment(
      buildingId,
      {
        title: splitTitle.trim() || 'التزام صيانة استثنائي للعمارة',
        date: localDate(),
        totalAmount: splitAmount,
        splitMode: effectiveAreaMode ? 'area' : 'equal',
        targetScope: group ? 'all' : splitScope,
        item: splitItem || undefined,
        groupId: group?.id,
        perUnit,
        createdBy: actorName || 'مدير الاتحاد',
      },
      { name: actorName || 'مدير الاتحاد', role: 'مدير الاتحاد' },
    );
    const ok = await opsSaved(buildingId);
    setSplitBusy(false);
    if (!ok) return setSplitMsg({ ok: false, text: 'المطالبة ما اتحفظتش. حاول تاني.' });
    setSplitMsg({ ok: true, text: 'المطالبة اتضافت على حساب الملاك.' });
    setSplitTitle('');
    setSplitAmount(0);
    setTimeout(() => setSplitMsg(null), 3500);
  }

  const funds = summarizeByFund(rows, list, ops.financeConfig);
  const placed = finDraft.vaultOpening.cash_drawer + finDraft.vaultOpening.bank_instapay + finDraft.vaultOpening.emergency_reserve;
  const openingGap = round2(finDraft.residencyOpeningBalance + finDraft.buildingOpeningBalance - placed);

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>{building.name}</h1>
          <p className="page-head-sub">
            {building.address} · {building.unitCount} وحدة (شقق ومحلات)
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
            <AreaPicker disabled={!isAdmin} value={draft.area ?? ''} onChange={(area) => setDraft({ ...draft, area })} />
            {field('address', 'العنوان')}
            {field('unitCount', 'عدد الوحدات', 'number')}
            {field('adminContact', 'مسؤول التواصل')}
          </div>
          <AdminOnly>
            {draft.searchable !== undefined && (
              <label style={{ display: 'flex', flexDirection: 'row', gap: '0.5rem', alignItems: 'center', marginBottom: '0.75rem' }}>
                <input
                  type="checkbox"
                  style={{ width: 'auto', minHeight: 0 }}
                  checked={draft.searchable}
                  onChange={(e) => setDraft({ ...draft, searchable: e.target.checked })}
                />
                العمارة تظهر في البحث العام (الاسم والحي بس)
              </label>
            )}
            {draft.staffHidden && (
              <p className="muted small">إدارة الموقع مخفية العمارة من البحث العام. الدخول والحسابات شغالين عادي. لو شايف إن ده غلط ابعت من «ملاحظاتك».</p>
            )}
            <div className="actions">
              <button className="primary" onClick={save}>
                حفظ بيانات المبنى
              </button>
              {saved && <span className="ok">تم الحفظ</span>}
              {saveErr && <span className="error">{saveErr}</span>}
            </div>
          </AdminOnly>
        </div>
      </div>

      <BuildingPhoto />
      <AdminOnly>
        <BuildingLinkCard />
      </AdminOnly>

      <h3>الصندوقان المستقلان: الإقامة والتشغيل مقابل التزامات العمارة</h3>
      <div className="two-col even">
        {list.map((c) => {
          const isRes = c.key === 'internal_residents';
          const s = isRes ? funds.residency : funds.building;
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
              <p className="num">
                افتتاحي: <strong>{money(s.opening)}</strong> · إيرادات: <strong>{money(s.income)}</strong> · مصروفات:{' '}
                <strong>{money(s.expense)}</strong>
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

      {canInspect && (
        <div className="panel inline">
          <div className="section-head" style={{ margin: '0 0 0.5rem' }}>
            <h4 style={{ margin: 0 }}>الأرصدة الافتتاحية للخزينة وقنوات السداد الرقمية</h4>
            <span className="muted small">للانتقال السلس من الإكسل والدفاتر</span>
          </div>
          <div className="grid4">
            <label>
              افتتاحي صندوق الإقامة (ج.م)
              <input
                type="number"
                disabled={!isAdmin}
                value={finDraft.residencyOpeningBalance || ''}
                placeholder="0"
                onChange={(e) => setFinDraft({ ...finDraft, residencyOpeningBalance: Number(e.target.value) })}
              />
            </label>
            <label>
              افتتاحي صندوق الملاك (ج.م)
              <input
                type="number"
                disabled={!isAdmin}
                value={finDraft.buildingOpeningBalance || ''}
                placeholder="0"
                onChange={(e) => setFinDraft({ ...finDraft, buildingOpeningBalance: Number(e.target.value) })}
              />
            </label>
            <label>
              افتتاحي الخزينة النقدية
              <input
                type="number"
                disabled={!isAdmin}
                value={finDraft.vaultOpening.cash_drawer || ''}
                placeholder="0"
                onChange={(e) =>
                  setFinDraft({
                    ...finDraft,
                    vaultOpening: { ...finDraft.vaultOpening, cash_drawer: Number(e.target.value) },
                  })
                }
              />
            </label>
            <label>
              افتتاحي البنك / إنستاباي
              <input
                type="number"
                disabled={!isAdmin}
                value={finDraft.vaultOpening.bank_instapay || ''}
                placeholder="0"
                onChange={(e) =>
                  setFinDraft({
                    ...finDraft,
                    vaultOpening: { ...finDraft.vaultOpening, bank_instapay: Number(e.target.value) },
                  })
                }
              />
            </label>
            <label>
              افتتاحي احتياطي الطوارئ
              <input
                type="number"
                disabled={!isAdmin}
                value={finDraft.vaultOpening.emergency_reserve || ''}
                placeholder="0"
                onChange={(e) =>
                  setFinDraft({
                    ...finDraft,
                    vaultOpening: { ...finDraft.vaultOpening, emergency_reserve: Number(e.target.value) },
                  })
                }
              />
            </label>
            <label>
              عنوان إنستاباي للعمارة
              <input
                dir="ltr"
                disabled={!isAdmin}
                placeholder="name@instapay"
                value={finDraft.instapayHandle}
                onChange={(e) => setFinDraft({ ...finDraft, instapayHandle: e.target.value })}
              />
            </label>
            <label>
              رقم المحفظة الإلكترونية
              <input
                dir="ltr"
                disabled={!isAdmin}
                placeholder="010xxxxxxxx"
                value={finDraft.vodafoneCashNumber}
                onChange={(e) => setFinDraft({ ...finDraft, vodafoneCashNumber: e.target.value })}
              />
            </label>
            <label>
              بيانات الحساب البنكي
              <input
                disabled={!isAdmin}
                placeholder="اسم البنك ورقم الحساب / IBAN"
                value={finDraft.bankAccountInfo}
                onChange={(e) => setFinDraft({ ...finDraft, bankAccountInfo: e.target.value })}
              />
            </label>
          </div>
          {openingGap !== 0 && (
            <p className="warn-text small">
              مجموع افتتاحي الصندوقين {openingGap > 0 ? 'أكبر' : 'أقل'} من مجموع افتتاحي الأماكن (الكاش والبنك والاحتياطي) بـ {money(Math.abs(openingGap))}. دي نفس الفلوس، فالمجموعين لازم يبقوا زي بعض.
            </p>
          )}
          <AdminOnly>
            <div className="actions">
              <button type="button" className="primary" onClick={saveFinance}>
                حفظ الأرصدة الافتتاحية وقنوات السداد
              </button>
              {finSaved && <span className="ok">تم الحفظ وتحديث الميزانية</span>}
            </div>
          </AdminOnly>
        </div>
      )}

      {canInspect && (
        <div className="panel inline">
          <div className="section-head" style={{ margin: '0 0 0.5rem' }}>
            <h4 style={{ margin: 0 }}>حاسبة واعتماد التزام عمارة استثنائي على الملاك</h4>
            <span className="muted small">لأعمال الترميم أو عمرة المصعد أو تركيب الكاميرات</span>
          </div>
          <div className="grid4" style={{ marginBottom: splitAmount > 0 ? '0.9rem' : 0 }}>
            <label>
              بيان الالتزام / العمل
              <input
                disabled={!isAdmin}
                placeholder="مثال: دهان الواجهة / عمرة المصعد"
                value={splitTitle}
                onChange={(e) => setSplitTitle(e.target.value)}
              />
            </label>
            <label>
              إجمالي التكلفة (ج.م)
              <input
                type="number"
                min="0"
                disabled={!isAdmin}
                placeholder="مثال: 12000"
                value={splitAmount || ''}
                onChange={(e) => setSplitAmount(Number(e.target.value))}
              />
            </label>
            <label>
              البند
              <select disabled={!isAdmin} value={splitItem} onChange={(e) => setSplitItem(e.target.value)}>
                <option value="">من غير بند</option>
                {ALL_ITEMS.map((i) => (
                  <option key={i.key} value={i.key}>
                    {i.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              طريقة التوزيع
              <select disabled={!isAdmin} value={splitMode} onChange={(e) => setSplitMode(e.target.value as 'area' | 'equal')}>
                <option value="area">زي القانون: {byLand ? 'بنصيب الأرض' : 'بالمساحة'}، والتجاري بالضعف</option>
                <option value="equal">بالتساوي على الوحدات</option>
              </select>
            </label>
            {isAdmin && <UnitTarget units={units} groups={ops.unitGroups} value={splitGroup} onChange={setSplitGroup} label="على مين؟" />}
            {!group && <label>
              النطاق
              <select
                disabled={!isAdmin}
                value={splitScope}
                onChange={(e) => setSplitScope(e.target.value as 'all' | 'residential_only' | 'commercial_only')}
              >
                <option value="all">جميع الوحدات (شقق ومحلات)</option>
                <option value="residential_only">الشقق السكنية فقط</option>
                <option value="commercial_only">المحلات والوحدات الإدارية فقط</option>
              </select>
            </label>}
          </div>
          {exempt.size > 0 && <p className="muted small">مستثنى من «{itemInfo(splitItem).label}»: وحدات {[...exempt].join('، ')}. نصيبهم متوزع على الباقي.</p>}
          {group && <p className="muted small">المصروف نفسه لما يتسجل بيفضل في حسابات العمارة اللي الكل شايفها. المطالبة بس اللي بتخص المجموعة.</p>}
          {splitAmount > 0 && missingArea.length > 0 && (
            <p className="warn-text small">
              {effectiveAreaMode ? `وحدات ${missingArea.map((u) => u.unitNumber).join('، ')} من غير مساحة، فمش هيتحسب عليها حاجة.` : 'مساحات الوحدات مش مكتوبة، فالتوزيع هيبقى بالتساوي.'}
            </p>
          )}
          {splitAmount > 0 && !scopedUnits.length && <p className="warn-text small">مفيش وحدات تدفع المطالبة دي.</p>}
          {splitMsg && <p className={splitMsg.ok ? 'ok' : 'error'}>{splitMsg.text}</p>}
          {splitAmount > 0 && (
            <>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>الوحدة</th>
                      <th>التصنيف</th>
                      <th>الإشغال</th>
                      <th className="num">المساحة (م²)</th>
                      <th className="num">النصيب المستحق (على المالك)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {units.map((u) => (
                      <tr key={u.unitNumber}>
                        <td className="num">وحدة {u.unitNumber}</td>
                        <td className="small">{UNIT_TYPE_LABEL[u.unitType]}</td>
                        <td className="small muted">{UNIT_OCCUPANCY_LABEL[u.occupancy]}</td>
                        <td className="num">{u.areaM2 || '—'}</td>
                        <td className="num">
                          <strong>{money(shareOf(u))}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <AdminOnly>
                <div className="actions" style={{ marginTop: '0.85rem' }}>
                  <button type="button" className="primary" disabled={splitBusy || !scopedUnits.length} onClick={commitSpecialAssessment}>
                    اعتماد كمطالبة فعلية على الملاك
                  </button>
                  <span className="small muted">سيُضاف نصيب كل مالك تلقائياً لمتأخراته وكشف حسابه.</span>
                </div>
              </AdminOnly>
            </>
          )}

          {ops.specialAssessments.length > 0 && (
            <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--line)' }}>
              <h4 style={{ marginTop: 0 }}>المطالبات الاستثنائية المعتمدة ({ops.specialAssessments.length})</h4>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>التاريخ</th>
                      <th>البيان</th>
                      <th>الطريقة</th>
                      <th className="num">الإجمالي</th>
                      {isAdmin && <th></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {ops.specialAssessments.map((sa) => (
                      <tr key={sa.id}>
                        <td className="num">{sa.date}</td>
                        <td>
                          {sa.title}
                          {(sa.item || sa.groupId) && (
                            <small className="muted" style={{ display: 'block' }}>
                              {[sa.item && itemInfo(sa.item).label, ops.unitGroups.find((g) => g.id === sa.groupId)?.name].filter(Boolean).join(' · ')}
                            </small>
                          )}
                        </td>
                        <td className="small muted">{sa.splitMode === 'area' ? 'حسب المساحة' : 'بالتساوي'}</td>
                        <td className="num">{money(sa.totalAmount)}</td>
                        {isAdmin && (
                          <td>
                            <button
                              type="button"
                              className="link danger"
                              onClick={() =>
                                confirm(`إلغاء المطالبة «${sa.title}»؟`) &&
                                deleteSpecialAssessment(buildingId, sa.id, { name: actorName || 'مدير الاتحاد', role: 'مدير الاتحاد' })
                              }
                            >
                              إلغاء
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <h3 ref={unitsHead} style={{ scrollMarginTop: '4.5rem' }}>
        الوحدات هذا الشهر ({month}): دفعت {paidUnits.size} من {building.unitCount}
      </h3>
      <UnitsEditor paidUnits={paidUnits} />
      {canInspect && <UnitSets units={units} />}
    </section>
  );
}
