import { useState } from 'react';
import { useAnnouncements, type ExtendedUnit } from '../hooks';
import { num } from '../lib/dates';
import { decideExemption } from '../services/decisions';
import { itemInfo } from '../services/expenseItems';
import { deleteExemption, deleteUnitGroup, useBuildingOps } from '../services/unionOps';
import { useIsAdmin, useSession } from '../store/session';
import type { ItemExemption, UnitGroup } from '../types';
import { decisionText, DecisionSheet } from './DecisionField';
import { ExemptionSheet } from './ExemptionSheet';
import { GroupSheet } from './GroupSheet';
import { ask } from '../services/ask';

/** Units left out of some items, and groups of units that announcements and claims can be aimed at. */
export function UnitSets({ units }: { units: ExtendedUnit[] }) {
  const isAdmin = useIsAdmin();
  const buildingId = useSession((s) => s.buildingId);
  const ops = useBuildingOps(buildingId);
  const announcements = useAnnouncements();
  /** null = closed, 'new' = an empty form. */
  const [group, setGroup] = useState<UnitGroup | 'new' | null>(null);
  const [exemption, setExemption] = useState<ItemExemption | 'new' | null>(null);
  const [deciding, setDeciding] = useState<ItemExemption | null>(null);
  const [msg, setMsg] = useState('');

  function removeGroup(g: UnitGroup) {
    setMsg('');
    const used = announcements.filter((a) => a.groupId === g.id).length + ops.specialAssessments.filter((a) => a.groupId === g.id).length;
    // Its announcements would have nobody to belong to, and must never turn public.
    if (used) return setMsg(`«${g.name}» عليها ${num(used)} إعلان أو مطالبة، فمينفعش تتمسح. تقدر تغيّر وحداتها أو اسمها.`);
    void ask(`مسح مجموعة «${g.name}»؟`, () => deleteUnitGroup(buildingId, g.id));
  }

  return (
    <div className="two-col even unit-sets">
      <div className="panel stack">
        <h4>وحدات مستثناة من بند</h4>
        <p className="muted small">زي الدور الأرضي من مصاريف الأسانسير. باقي الوحدات بتقسم البند عليها.</p>
        {ops.itemExemptions.length > 0 && (
          <ul className="rows">
            {ops.itemExemptions.map((x) => (
              <li key={x.id}>
                <div>
                  <strong>{x.items.map((i) => itemInfo(i).label).join('، ')}</strong>
                  <small>
                    وحدات {x.unitNumbers.join('، ')}
                    {x.reason && ` · ${x.reason}`}
                  </small>
                  {x.decidedOn ? (
                    <small>{decisionText(x.decidedOn, x.decisionNote)}</small>
                  ) : (
                    <small className="warn-text">{x.inForce === false ? 'مش متطبق: مستني قرار الجمعية العمومية' : 'متطبق من قبل كده، ولسه ما اتسجلش قرار الجمعية العمومية'}</small>
                  )}
                </div>
                {isAdmin && (
                  <div className="end">
                    {!x.decidedOn && (
                      <button type="button" className="link" onClick={() => setDeciding(x)}>
                        سجّل القرار
                      </button>
                    )}
                    <button type="button" className="link" onClick={() => setExemption(x)}>
                      تعديل
                    </button>
                    <button type="button" className="link danger" onClick={() => ask('إلغاء الاستثناء؟ المطالبات القديمة مش هتتغير.', () => deleteExemption(buildingId, x.id))}>
                      إلغاء
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {isAdmin && (
          <button type="button" className="start" onClick={() => setExemption('new')}>
            + استثناء جديد
          </button>
        )}
      </div>
      <div className="panel stack">
        <h4>مجموعات السكان</h4>
        <p className="muted small">اعمل مجموعة مرة واحدة، وابعت لها إعلان أو اعمل عليها مطالبة. محدش يشوفهم غير وحداتها والإدارة ومراجعين الحسابات.</p>
        {ops.unitGroups.length > 0 && (
          <ul className="rows">
            {ops.unitGroups.map((g) => (
              <li key={g.id}>
                <div>
                  <strong>{g.name}</strong>
                  <small>وحدات {g.unitNumbers.join('، ')}</small>
                </div>
                {isAdmin && (
                  <div className="end">
                    <button type="button" className="link" onClick={() => setGroup(g)}>
                      تعديل
                    </button>
                    <button type="button" className="link danger" onClick={() => removeGroup(g)}>
                      مسح
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {msg && <p className="error" role="alert">{msg}</p>}
        {isAdmin && (
          <button type="button" className="start" onClick={() => setGroup('new')}>
            + مجموعة جديدة
          </button>
        )}
      </div>
      {group && <GroupSheet units={units} group={group === 'new' ? undefined : group} onClose={() => setGroup(null)} />}
      {deciding && (
        <DecisionSheet title="قرار الجمعية على الاستثناء" onSave={(r) => decideExemption(buildingId, deciding.id, r)} onClose={() => setDeciding(null)}>
          <p className="small">
            {deciding.items.map((i) => itemInfo(i).label).join('، ')}: وحدات {deciding.unitNumbers.join('، ')}
          </p>
        </DecisionSheet>
      )}
      {exemption && <ExemptionSheet units={units} exemption={exemption === 'new' ? undefined : exemption} onClose={() => setExemption(null)} />}
    </div>
  );
}
