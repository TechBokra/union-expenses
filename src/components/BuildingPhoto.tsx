import { useState } from 'react';
import { api, mutate } from '../data';
import { useBuildingPhoto } from '../hooks';
import { useIsAdmin, useSession } from '../store/session';

export function BuildingPhoto() {
  const photo = useBuildingPhoto();
  const isAdmin = useIsAdmin();
  const buildingId = useSession((s) => s.buildingId);
  const [msg, setMsg] = useState('');
  if (!api.uploadBuildingPhoto) return null;
  return (
    <div className="panel inline">
      <h3 style={{ marginTop: 0 }}>صورة العمارة</h3>
      {photo ? <img className="building-photo" src={photo} alt="صورة العمارة" /> : <p className="muted">لم تُرفع صورة بعد.</p>}
      {isAdmin && (
        <label>
          {photo ? 'تغيير الصورة' : 'رفع صورة'}
          <input
            type="file"
            accept="image/*"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setMsg('جارٍ الرفع...');
              try {
                await mutate(() => api.uploadBuildingPhoto!(buildingId, f));
                setMsg('تم');
              } catch (err) {
                setMsg((err as Error).message);
              }
            }}
          />
        </label>
      )}
      {msg && <small className={msg === 'تم' ? 'ok' : 'muted'}>{msg}</small>}
    </div>
  );
}
