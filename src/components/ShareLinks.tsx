import { useState } from 'react';
import { useQuery } from '../data';
import { supabase } from '../data/supabase';
import { linkOrigin } from '../demo/mode';
import { useFilters } from '../store/filters';
import { useSession } from '../store/session';
import { errorText } from '../lib/errors';
import { ask } from '../services/ask';

interface Share {
  token: string;
  from_date: string | null;
  to_date: string | null;
  created_at: string;
}

/** Admin: public read-only report links for the current period, revocable. */
export function ShareLinks() {
  const buildingId = useSession((s) => s.buildingId);
  const { from, to } = useFilters((s) => s.filters);
  const [v, setV] = useState(0);
  const [copied, setCopied] = useState('');
  const [msg, setMsg] = useState('');
  const shares = useQuery(
    async () => {
      const { data } = await supabase!
        .from('report_shares')
        .select('token, from_date, to_date, created_at')
        .eq('building_id', buildingId)
        .is('revoked_at', null)
        .order('created_at', { ascending: false });
      return (data ?? []) as Share[];
    },
    [buildingId, v],
    [],
  );
  const url = (t: string) => `${linkOrigin(location.origin)}/r/${t}`;
  const period = (s: { from_date: string | null; to_date: string | null }) => `${s.from_date ?? 'البداية'} إلى ${s.to_date ?? 'اليوم'}`;

  async function create() {
    setMsg('');
    const { error } = await supabase!.from('report_shares').insert({ building_id: buildingId, from_date: from || null, to_date: to || null });
    if (error) setMsg(errorText(error));
    setV(v + 1);
  }
  async function revoke(t: string) {
    if (!(await ask('بعد الإلغاء الرابط هيبطل يفتح عند أي حد. متابعة؟'))) return;
    setMsg('');
    const { error } = await supabase!.from('report_shares').update({ revoked_at: new Date().toISOString() }).eq('token', t);
    if (error) setMsg(`الرابط لسه شغال، ما اتلغاش: ${errorText(error)}`);
    setV(v + 1);
  }

  return (
    <div className="panel inline no-print">
      <h3 style={{ marginTop: 0 }}>رابط تقرير عام</h3>
      <p className="muted">
        رابط يفتح التقرير من غير تسجيل دخول، للفترة المختارة فوق ({period({ from_date: from ?? null, to_date: to ?? null })}). أي حد معاه الرابط يشوف
        المعاملات والمبالغ (من غير المرفقات وأسماء السكان)، وتقدر تلغيه في أي وقت.
      </p>
      <button className="primary" onClick={create}>
        إنشاء رابط للفترة دي
      </button>
      {msg && <p className="error">{msg}</p>}
      {shares.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>الفترة</th>
              <th>اتعمل</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {shares.map((s) => (
              <tr key={s.token}>
                <td>{period(s)}</td>
                <td>{s.created_at.slice(0, 10)}</td>
                <td className="actions">
                  <a href={url(s.token)} target="_blank" rel="noreferrer">
                    فتح
                  </a>
                  <button
                    className="link"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(url(s.token));
                      setCopied(s.token);
                      setTimeout(() => setCopied(''), 1500);
                    }}
                  >
                    {copied === s.token ? 'اتنسخ ✓' : 'نسخ الرابط'}
                  </button>
                  <a href={`https://wa.me/?text=${encodeURIComponent('تقرير مصروفات العمارة: ' + url(s.token))}`} target="_blank" rel="noreferrer">
                    واتساب
                  </a>
                  <button className="link danger" onClick={() => revoke(s.token)}>
                    إلغاء
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
