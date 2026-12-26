import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { invalidate, useQuery } from '../data';
import { useBuilding } from '../hooks';
import { attachBuilding, buildingUrl, detachBuilding, listCompounds } from '../services/compounds';
import { errorText } from '../lib/errors';
import { ask } from '../services/ask';

/** Building admin: the building's own link (with QR) and the compound it belongs to. Online mode only. */
export function BuildingLinkCard() {
  const building = useBuilding();
  const compounds = useQuery(listCompounds, [], []);
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const link = building?.linkCode ? buildingUrl(building.linkCode) : '';

  useEffect(() => {
    if (link) QRCode.toDataURL(link, { width: 320, margin: 1 }).then(setQr, () => setQr(''));
  }, [link]);

  if (!building || !link) return null;
  const mine = compounds.find((c) => c.id === building.compoundId);
  const managed = compounds.filter((c) => c.is_admin);
  const text = `ده رابط دخول عمارة «${building.name}» على تطبيق اتحاد الشاغلين: ${link}`;

  async function run(work: () => Promise<unknown>) {
    setMsg('');
    try {
      await work();
      setCode('');
      invalidate();
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  return (
    <div className="two-col even" style={{ marginBottom: '1.25rem' }}>
      <div className="panel">
        <h3 style={{ marginTop: 0 }}>رابط دخول العمارة</h3>
        <p className="muted">
          رابط ثابت لسكان وملاك العمارة دي بس. اللي عنده حساب بيدخل منه على طول، واللي أول مرة لازم معاه كود الدعوة بتاعه.
        </p>
        <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
          {qr && <img src={qr} alt="مربع كود يفتح رابط العمارة" width={112} height={112} />}
          <div style={{ flex: 1, minWidth: 180 }}>
            <p dir="ltr" className="mono small" style={{ wordBreak: 'break-all', textAlign: 'right' }}>
              {link}
            </p>
            <div className="actions">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard?.writeText(link);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? 'تم النسخ ✓' : 'نسخ الرابط'}
              </button>
              <a className="button" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
                واتساب
              </a>
              {qr && (
                <a className="button" href={qr} download={`qr-${building.name}.png`}>
                  تنزيل مربع الكود
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="panel">
        <h3 style={{ marginTop: 0 }}>الكمبوند</h3>
        {building.compoundId ? (
          <>
            <p>
              العمارة تابعة لكمبوند <strong>{mine?.name ?? '...'}</strong>.
            </p>
            <div className="actions">
              <Link to="/compound" className="button">
                صفحة الكمبوند
              </Link>
              <button
                type="button"
                className="link danger"
                onClick={() => ask('تخرج العمارة من الكمبوند؟ حساباتها مش هتتأثر.', () => run(() => detachBuilding(building.id)))}
              >
                الخروج من الكمبوند
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="muted">لو العمارة جوه كمبوند، ضيفها عشان تظهر لسكانها خدماته ونصيب العمارة من مصروفاته.</p>
            {managed.length > 0 && (
              <div className="actions">
                {managed.map((c) => (
                  <button key={c.id} type="button" onClick={() => run(() => attachBuilding(building.id, { compound: c.id }))}>
                    إضافة لكمبوند {c.name}
                  </button>
                ))}
              </div>
            )}
            <form
              style={{ display: 'flex', gap: '0.5rem', alignItems: 'end', margin: '0.75rem 0' }}
              onSubmit={(e) => {
                e.preventDefault();
                run(() => attachBuilding(building.id, { code }));
              }}
            >
              <label style={{ flex: 1 }}>
                كود الكمبوند (من مديره)
                <input required dir="ltr" maxLength={20} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
              </label>
              <button>انضمام</button>
            </form>
            {!managed.length && (
              <Link to="/compound" className="small">
                إنت مدير الكمبوند؟ سجّله من هنا
              </Link>
            )}
          </>
        )}
        {msg && <p className="error">{msg}</p>}
      </div>
    </div>
  );
}
