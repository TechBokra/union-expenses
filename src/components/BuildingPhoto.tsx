import { useState } from 'react';
import { api, mutate } from '../data';
import { useBuildingPhoto } from '../hooks';
import { useIsAdmin, useSession } from '../store/session';
import { errorText } from '../lib/errors';
import { FilePick } from './Choice';

export function BuildingPhoto() {
  const photo = useBuildingPhoto();
  const isAdmin = useIsAdmin();
  const buildingId = useSession((s) => s.buildingId);
  const [msg, setMsg] = useState('');
  return (
    <div className="panel inline">
      <h3 style={{ marginTop: 0 }}>صورة العمارة</h3>
      {photo ? <img className="building-photo" src={photo} alt="صورة العمارة" /> : <p className="muted">لم تُرفع صورة بعد.</p>}
      {isAdmin && (
        <FilePick
          label={photo ? 'تغيير الصورة' : 'رفع صورة'}
          accept="image/*"
          fileNames={[]}
          onPick={async ([f]) => {
            setMsg('جارٍ الرفع...');
            try {
              await mutate(() => api.uploadBuildingPhoto(buildingId, f));
              setMsg('تم');
            } catch (err) {
              setMsg(errorText(err));
            }
          }}
        />
      )}
      {msg && <small className={msg === 'تم' ? 'ok' : 'muted'}>{msg}</small>}
    </div>
  );
}
