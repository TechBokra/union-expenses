import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { fetchContent, saveContent, type ContentKey } from '../../services/siteContent';
import type { SiteContent } from '../../services/siteDefaults';
import { errorText } from '../../lib/errors';
import { ask } from '../../services/ask';

export interface EditorProps {
  /** Tells the page there are unsaved changes, so leaving asks first. */
  onDirty: (dirty: boolean) => void;
}

/**
 * Form around one part of the content. It opens only with a fresh copy from the server: starting from
 * the original text after a failed load would overwrite what was saved before.
 */
export function ContentForm<K extends ContentKey>({
  part,
  title,
  hint,
  page,
  problem,
  onDirty,
  children,
}: EditorProps & {
  part: K;
  title: string;
  hint: ReactNode;
  /** Public page that shows this text. */
  page: string;
  problem?: (draft: SiteContent[K]) => string;
  children: (draft: SiteContent[K], set: (change: Partial<SiteContent[K]>) => void) => ReactNode;
}) {
  const [saved, setSaved] = useState<SiteContent[K] | null>(null);
  const [draft, setDraft] = useState<SiteContent[K] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = !!draft && draft !== saved;

  function load() {
    setFailed(false);
    fetchContent().then(
      (c) => {
        setSaved(c[part]);
        setDraft(c[part]);
      },
      () => setFailed(true),
    );
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [part]);
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  async function send(value: SiteContent[K] | null, done: string) {
    setBusy(true);
    setMsg(null);
    try {
      const fresh = await saveContent(part, value, saved!);
      setSaved(fresh);
      setDraft(fresh);
      setMsg({ ok: true, text: done });
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    const wrong = problem?.(draft!);
    if (wrong) return setMsg({ ok: false, text: wrong });
    send(draft, 'تم الحفظ، والتعديل ظاهر على الموقع دلوقتي.');
  }

  if (failed)
    return (
      <div className="panel inline">
        <p className="error">تعذّر تحميل المحتوى. اتأكد من الإنترنت وحاول تاني.</p>
        <button onClick={load}>حاول تاني</button>
      </div>
    );
  if (!draft) return <p className="center">جارٍ التحميل...</p>;
  return (
    <form className="site-form" onSubmit={submit}>
      <div>
        <h2>{title}</h2>
        <p className="muted">{hint}</p>
      </div>
      <fieldset disabled={busy}>
        {children(draft, (change) => {
          setMsg(null);
          setDraft({ ...draft, ...change });
        })}
      </fieldset>
      <div className="save-bar">
        <button className="primary" disabled={busy || !dirty}>
          {busy ? 'جارٍ الحفظ...' : 'حفظ ونشر'}
        </button>
        {dirty && (
          <button type="button" disabled={busy} onClick={() => setDraft(saved)}>
            إلغاء التعديل
          </button>
        )}
        <a className="button" href={page} target="_blank" rel="noreferrer">
          شوف الصفحة
        </a>
        <button
          type="button"
          className="link danger"
          disabled={busy}
          onClick={() => ask('ترجّع الكلام الأصلي وتمسح كل تعديلاتك في القسم ده؟', () => send(null, 'رجع الكلام الأصلي.'))}
        >
          رجّع الأصلي
        </button>
        {msg && (
          <span className={msg.ok ? 'ok' : 'error'} role="status">
            {msg.text}
          </span>
        )}
      </div>
    </form>
  );
}

export function Text({ label, value, onChange, max = 120, optional, rows, ltr, type }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  max?: number;
  optional?: boolean;
  /** Makes it a multi-line box. */
  rows?: number;
  ltr?: boolean;
  type?: string;
}) {
  const props = { value, maxLength: max, required: !optional, dir: ltr ? ('ltr' as const) : undefined };
  return (
    <label>
      {label}
      {rows ? (
        <textarea {...props} rows={rows} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input {...props} type={type} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
}

/** A list whose items can be edited, moved, removed and added. */
export function ListEditor<T>({ items, onChange, blank, add, name, max, children }: {
  items: T[];
  onChange: (items: T[]) => void;
  blank: T;
  /** Text of the add button. */
  add: string;
  /** What one item is called, for its buttons. */
  name: string;
  max: number;
  children: (item: T, set: (item: T) => void, i: number) => ReactNode;
}) {
  const swap = (a: number, b: number) => {
    const next = [...items];
    [next[a], next[b]] = [next[b], next[a]];
    onChange(next);
  };
  return (
    <div className="list-editor">
      {items.map((item, i) => (
        <div key={i} className="list-item">
          <div className="list-body">{children(item, (v) => onChange(items.map((x, j) => (j === i ? v : x))), i)}</div>
          <div className="list-tools">
            <button type="button" className="icon-btn" disabled={i === 0} aria-label={`طلّع ${name} ${i + 1} لفوق`} onClick={() => swap(i, i - 1)}>
              ↑
            </button>
            <button type="button" className="icon-btn" disabled={i === items.length - 1} aria-label={`نزّل ${name} ${i + 1} لتحت`} onClick={() => swap(i, i + 1)}>
              ↓
            </button>
            <button type="button" className="icon-btn danger" aria-label={`امسح ${name} ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
              ×
            </button>
          </div>
        </div>
      ))}
      {items.length < max && (
        <button type="button" onClick={() => onChange([...items, blank])}>
          + {add}
        </button>
      )}
    </div>
  );
}
