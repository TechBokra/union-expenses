import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Sheet } from '../../components/Sheet';
import { useUnits } from '../../hooks';
import { num } from '../../lib/dates';
import { errorText } from '../../lib/errors';
import { share, useWeights, voteCall } from '../../services/votes';
import { useSession } from '../../store/session';
import { UNIT_TYPE_LABEL } from '../../types';

/** Admin: each unit's share of the land, which its vote weighs by, and the rare unit whose tenant is the member. */
export function WeightsSheet({ onClose }: { onClose: () => void }) {
  const buildingId = useSession((s) => s.buildingId);
  const units = useUnits();
  const saved = useWeights(buildingId);
  const [edits, setEdits] = useState<Record<string, { land?: string; oldLease?: boolean }>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!saved) return <Sheet title="أوزان التصويت" onClose={onClose}><p>جارٍ التحميل...</p></Sheet>;

  const rows = units.map((u) => {
    const s = saved.find((x) => x.unit === u.unitNumber);
    const land = Number(edits[u.unitNumber]?.land ?? s?.land ?? 0) || 0;
    return { u, land, oldLease: edits[u.unitNumber]?.oldLease ?? s?.oldLease ?? false, factor: u.unitType === 'apartment' ? 1 : 2 };
  });
  const complete = rows.every((r) => r.land > 0);
  const weight = (r: (typeof rows)[number]) => (complete ? r.land : r.u.areaM2) * r.factor;
  const total = rows.reduce((s, r) => s + weight(r), 0);

  async function save() {
    setBusy(true);
    setErr('');
    try {
      await voteCall('save_vote_weights', { p_building: buildingId, p_rows: rows.map((r) => ({ unit: r.u.unitNumber, land: r.land, oldLease: r.oldLease })) });
      onClose();
    } catch (e) {
      setErr(errorText(e));
      setBusy(false);
    }
  }

  return (
    <Sheet title="أوزان التصويت" onClose={onClose}>
      <p className="small">
        وزن الصوت في الجمعية بنصيب الوحدة من الأرض، والمتر التجاري أو الإداري بمترين (<Link to="/law?t=voting">مادة 157 من اللائحة</Link>). النصيب مكتوب في عقد كل وحدة.
      </p>
      {!complete && <p className="small warn-text">لحد ما تكتب النصيب لكل الوحدات، الوزن بيتحسب بمساحة الوحدة بشكل تقريبي، وده بيتكتب في النتيجة.</p>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>الوحدة</th>
              <th>النصيب من الأرض (م²)</th>
              <th>الوزن</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.u.unitNumber}>
                <td>
                  {r.u.unitNumber} <small className="muted">{r.factor === 2 && UNIT_TYPE_LABEL[r.u.unitType]}</small>
                  {r.u.occupancy === 'rented' && (
                    <label className="check small">
                      <input type="checkbox" checked={r.oldLease} onChange={(e) => setEdits({ ...edits, [r.u.unitNumber]: { ...edits[r.u.unitNumber], oldLease: e.target.checked } })} />
                      <span>إيجار قديم (المستأجر هو العضو)</span>
                    </label>
                  )}
                </td>
                <td>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    aria-label={`نصيب وحدة ${r.u.unitNumber}`}
                    value={edits[r.u.unitNumber]?.land ?? (r.land || '')}
                    onChange={(e) => setEdits({ ...edits, [r.u.unitNumber]: { ...edits[r.u.unitNumber], land: e.target.value } })}
                  />
                </td>
                <td className="num">{num(share(weight(r), total))}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <button type="button" className="primary large" style={{ marginTop: '1rem' }} disabled={busy} onClick={save}>
        {busy ? 'جارٍ الحفظ...' : 'احفظ الأوزان'}
      </button>
    </Sheet>
  );
}
