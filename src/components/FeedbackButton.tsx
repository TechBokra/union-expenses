import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { supabase } from '../data/supabase';
import { useSession } from '../store/session';
import { errorText } from '../lib/errors';

/** Sends a note straight to the TechBokra team: problems, ideas, anything unclear. */
export function FeedbackButton() {
  const { buildingId } = useSession();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [err, setErr] = useState('');

  if (!supabase) return null;

  async function send() {
    if (!text.trim()) return;
    setState('sending');
    const { error } = await supabase!
      .from('feedback')
      .insert({ message: text.trim().slice(0, 2000), page: pathname.slice(0, 200), building_id: buildingId || null });
    if (error) {
      setErr(errorText(error));
      setState('error');
      return;
    }
    setText('');
    setState('sent');
  }

  return (
    <>
      <button type="button" className="link" onClick={() => { setOpen(true); setState('idle'); }}>
        ملاحظاتك
      </button>
      {open && (
        <div className="modal" onClick={() => setOpen(false)}>
          <div className="panel" onClick={(e) => e.stopPropagation()}>
            <h2>ملاحظاتك لفريق تيك بكرة</h2>
            {state === 'sent' ? (
              <>
                <p className="ok">وصلتنا، شكراً. هنراجعها ونرد عليك لو محتاجين تفاصيل.</p>
                <div className="actions">
                  <button type="button" onClick={() => setOpen(false)}>
                    إغلاق
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="muted small">مشكلة قابلتك، حاجة مش واضحة، أو فكرة تحب تضيفها. هنعرف الصفحة اللي كنت فيها.</p>
                <textarea rows={5} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
                {state === 'error' && <p className="error">ما اتبعتتش: {err}</p>}
                <div className="actions">
                  <button type="button" onClick={() => setOpen(false)}>
                    إلغاء
                  </button>
                  <button type="button" className="primary" disabled={!text.trim() || state === 'sending'} onClick={send}>
                    {state === 'sending' ? 'جارٍ الإرسال...' : 'إرسال'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
