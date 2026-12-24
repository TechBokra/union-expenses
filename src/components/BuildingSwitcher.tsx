import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../data/supabase';
import { isDemo } from '../demo/mode';
import { invalidate } from '../data';
import { backupLate } from '../services/backup';
import { staffAccess } from '../services/platform';
import { useFilters } from '../store/filters';
import { useSession } from '../store/session';
import { ROLE_LABEL } from '../types';
import { Onboarding, refreshMemberships } from './AuthGate';

/** Pick the active building, or add a new one. */
export function BuildingSwitcher() {
  const { buildings, buildingId, switchBuilding } = useSession();
  const clear = useFilters((s) => s.clear);
  const [adding, setAdding] = useState(false);
  const [staff, setStaff] = useState(false);
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    void staffAccess().then(({ state }) => {
      setStaff(state !== 'none');
      if (state !== 'none') void backupLate().then(setLate);
    });
  }, []);
  const managed = buildings.filter((b) => b.role === 'UnionAdmin' || b.isAuditor).length;
  return (
    <div className="switcher">
      <label>
        المبنى
        <select
          value={buildingId}
          onChange={(e) => {
            switchBuilding(e.target.value);
            clear();
            invalidate();
          }}
        >
          {buildings.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} ({ROLE_LABEL[b.role]})
            </option>
          ))}
        </select>
      </label>
      {!isDemo && (
        <button className="link" onClick={() => setAdding(true)}>
          + انضم أو أضف عمارة
        </button>
      )}
      {managed > 1 && (
        <Link to="/portfolio" className="link">
          كل العمارات ({managed})
        </Link>
      )}
      {staff && (
        <Link to="/platform" className="link">
          إدارة الموقع
        </Link>
      )}
      {late && (
        <Link to="/platform?tab=backup" className="link">
          ⚠ النسخ الاحتياطي متأخر
        </Link>
      )}
      {adding && (
        <div className="modal">
          <Onboarding
            onCancel={() => setAdding(false)}
            onDone={() => {
              setAdding(false);
              refreshMemberships();
            }}
          />
        </div>
      )}
    </div>
  );
}
