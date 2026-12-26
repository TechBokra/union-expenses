import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useQuestions } from '../services/ask';

/** Shows the questions of services/ask, one at a time and above everything else. */
export function AskHost() {
  const q = useQuestions((s) => s.list[0]);
  useEffect(() => {
    if (!q) return;
    const before = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // a sheet under the question stays open
      q.answer(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      before?.focus?.();
    };
  }, [q]);
  if (!q) return null;
  return createPortal(
    <div className="modal ask no-print" role="alertdialog" aria-modal="true" aria-labelledby="ask-text" onClick={() => q.answer(false)}>
      <div className="panel" onClick={(e) => e.stopPropagation()}>
        <p id="ask-text">{q.text}</p>
        {/* A new question gets new buttons, so the focus moves to it. */}
        <div className="actions stretch" key={q.text}>
          <button type="button" className="primary" autoFocus onClick={() => q.answer(true)}>
            {q.notice ? 'تمام' : 'أيوه'}
          </button>
          {!q.notice && (
            <button type="button" onClick={() => q.answer(false)}>
              لأ، رجوع
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
