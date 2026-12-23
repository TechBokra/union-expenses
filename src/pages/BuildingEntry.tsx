import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Unreachable, useAuth } from '../components/AuthGate';
import { invalidate } from '../data';
import { supabase } from '../data/supabase';
import { buildingByLink } from '../services/compounds';
import { useFilters } from '../store/filters';
import { useSession } from '../store/session';
import { RedeemForAccount, ResidentAuthForm, Shell } from './Login';

type Found = Awaited<ReturnType<typeof buildingByLink>>;

/** A building's own door: /b/:link. Signing in here always lands in this building. */
export function BuildingEntry() {
  const { link = '' } = useParams();
  const [params] = useSearchParams();
  const [unusedCode, setUnusedCode] = useState('');
  const code = unusedCode || (params.get('code') ?? '');
  const status = useAuth((s) => s.status);
  const navigate = useNavigate();
  const [found, setFound] = useState<Found | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const isMember = useSession((s) => !!found && s.buildings.some((b) => b.id === found.id));

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    buildingByLink(link)
      .then((b) => alive && setFound(b))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [link]);

  const signedIn = status === 'ready' || status === 'none';
  const enter = status === 'ready' && isMember && (!code || submitted);
  useEffect(() => {
    if (!enter || !found) return;
    useSession.getState().switchBuilding(found.id);
    useFilters.getState().clear();
    invalidate();
    navigate('/', { replace: true });
  }, [enter, found, navigate]);

  if (!supabase) return <Navigate to="/" replace />;
  if (status === 'offline') return <Unreachable />;
  if (failed)
    return (
      <Shell>
        <p className="error">تعذّر فتح الرابط. اتأكد من الإنترنت وحاول تاني.</p>
        <button onClick={() => location.reload()}>حاول تاني</button>
      </Shell>
    );
  if (found === undefined || status === 'loading' || enter) return <p className="center">جارٍ التحميل...</p>;
  if (!found)
    return (
      <Shell>
        <h2>الرابط ده مش لعمارة مسجلة</h2>
        <p className="muted">اتأكد إنك نسخت الرابط كامل، أو ابحث عن عمارتك بالاسم.</p>
        <Link to="/search" className="button">
          ابحث عن عمارتك
        </Link>
      </Shell>
    );

  return (
    <Shell>
      <div>
        <h2>{found.name}</h2>
        <p className="muted" style={{ margin: '0.25rem 0 0' }}>
          {[found.compound_name, found.area].filter(Boolean).join(' · ') || 'دخول السكان والملاك'}
        </p>
      </div>
      {signedIn ? (
        <>
          {!isMember && !code && <p className="muted">حسابك مش مسجل في العمارة دي. لو معاك كود دعوة من إدارتها، اكتبه هنا.</p>}
          <RedeemForAccount initialCode={code} link={link.toLowerCase()} onDone={() => navigate('/', { replace: true })} />
          {status === 'ready' && (
            <Link to="/" className="small">
              الرجوع لعماراتي
            </Link>
          )}
        </>
      ) : (
        <ResidentAuthForm
          initialCode={code}
          link={link.toLowerCase()}
          onRegister={() => setSubmitted(true)}
          onRegisterFailed={(c) => {
            setSubmitted(false);
            setUnusedCode(c);
          }}
        />
      )}
      <p className="muted small">
        باستخدامك التطبيق فأنت موافق على <Link to="/policy">سياسة الاستخدام</Link>
      </p>
    </Shell>
  );
}
