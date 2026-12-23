import { useEffect, useMemo, useState } from 'react';
import { Link, Outlet, useSearchParams } from 'react-router-dom';
import { useAuth } from '../components/AuthGate';
import { Layout } from '../components/Layout';
import { Sheet } from '../components/Sheet';
import { CHECKED_ON, CITY_SECTIONS, LAW_SOURCES, MODEL_STATUTE, NOTICES, TOPICS, type Ref, type Source, type Topic } from '../content/lawGuide';
import { ARTICLES, type Article, type LawPart } from '../content/unionLaw';
import { articleNumber, highlight, matches, searchWords } from '../services/lawSearch';
import { PublicFooter, PublicHeader } from './Landing';

type View = 'guide' | 'law' | 'reg' | 'city';
const VIEWS: { key: View; label: string }[] = [
  { key: 'guide', label: 'شرح بسيط' },
  { key: 'law', label: 'نص القانون' },
  { key: 'reg', label: 'نص اللائحة' },
  { key: 'city', label: 'هليوبوليس الجديدة' },
];
const REF_LABEL: Record<LawPart, string> = { law: 'قانون', reg: 'لائحة' };
const articleKey = (part: LawPart, n: number) => `${part}-${n}`;

/** Members read the law inside the app with their usual menu; everyone else gets the public header. */
export function LawShell() {
  const status = useAuth((s) => s.status);
  if (status === 'loading' && navigator.onLine) return <p className="center">جارٍ التحميل...</p>;
  if (status === 'ready') return <Layout />;
  return (
    <div className="pub">
      <PublicHeader />
      <main className="pub-section law-public">
        <Outlet />
      </main>
      <PublicFooter />
    </div>
  );
}

function Marked({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return <>{text}</>;
  return (
    <>
      {highlight(text, words).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : p.text))}
    </>
  );
}

function Sources({ list }: { list: Source[] }) {
  if (!list.length) return null;
  return (
    <p className="law-sources">
      المصدر:{' '}
      {list.map((s, i) => (
        <span key={s.url}>
          {i > 0 && '، '}
          <a href={s.url} target="_blank" rel="noreferrer">
            {s.label}
          </a>
        </span>
      ))}
    </p>
  );
}

function ArticleCard({ a, words = [] }: { a: Article; words?: string[] }) {
  return (
    <article className="law-article">
      <h3>
        مادة {a.n} <small>{a.part === 'law' ? 'من القانون' : 'من اللائحة'}</small>
      </h3>
      <p>
        <Marked text={a.text} words={words} />
      </p>
    </article>
  );
}

function Points({ topic, words = [], onRef }: { topic: Topic; words?: string[]; onRef: (r: Ref) => void }) {
  return (
    <>
      <ul className="law-points">
        {topic.points.map((p) => (
          <li key={p.text}>
            <Marked text={p.text} words={words} />
            <span className="law-refs">
              {p.refs.map(([part, n]) => (
                <button type="button" key={articleKey(part, n)} aria-label={`اقرأ نص مادة ${n} من ال${REF_LABEL[part]}`} onClick={() => onRef([part, n])}>
                  {REF_LABEL[part]} {n}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
      {topic.example && (
        <p className="law-example">
          <strong>مثال من عندنا:</strong> {topic.example}
        </p>
      )}
    </>
  );
}

export function Law() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const view = VIEWS.find((v) => v.key === params.get('v'))?.key ?? 'guide';
  const openTopic = params.get('t');
  const shown = ARTICLES.find((a) => articleKey(a.part, a.n) === params.get('m'));

  // A link from another page can point at one topic (/law?t=assembly).
  useEffect(() => {
    if (openTopic) document.getElementById(`topic-${openTopic}`)?.scrollIntoView({ block: 'start' });
  }, [openTopic]);

  const found = useMemo(() => {
    const words = searchWords(q);
    const n = articleNumber(q);
    if (n !== null) return { words: [], topics: [], articles: ARTICLES.filter((a) => a.n === n), city: [] };
    if (!words.length) return null;
    return {
      words,
      topics: TOPICS.map((t) => ({ ...t, points: matches(t.title, words) ? t.points : t.points.filter((p) => matches(p.text, words)) })).filter((t) => t.points.length),
      articles: ARTICLES.filter((a) => matches(a.text, words)),
      city: CITY_SECTIONS.map((s) => ({ ...s, items: s.items.filter((x) => matches(x, words)) })).filter((s) => s.items.length),
    };
  }, [q]);

  function set(key: string, value: string | null, replace = false) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace, preventScrollReset: true });
  }
  const openRef = ([part, n]: Ref) => set('m', articleKey(part, n));

  // The app can be in English, but this text is Arabic only.
  return (
    <div className="law" dir="rtl" lang="ar">
      <h1>قانون اتحاد الشاغلين</h1>
      <p className="muted">حقوقك وواجباتك في عمارتك: شرح بسيط، ومعاه النص الرسمي لكل مادة.</p>

      <input
        type="search"
        className="law-search"
        aria-label="ابحث في القانون والشرح"
        placeholder="ابحث: غرامة، تصويت، مادة 87"
        maxLength={80}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />

      {found ? (
        <div className="law-results">
          {!found.topics.length && !found.articles.length && !found.city.length && (
            <p className="muted" role="status">
              مالقيناش حاجة بالكلمة دي. جرّب كلمة أقصر، زي «صيانة» أو «رئيس».
            </p>
          )}
          {found.topics.length > 0 && <h2>في الشرح</h2>}
          {found.topics.map((t) => (
            <section key={t.id} className="law-article">
              <h3>{t.title}</h3>
              <Points topic={{ ...t, example: undefined }} words={found.words} onRef={openRef} />
            </section>
          ))}
          {found.city.length > 0 && <h2>في هليوبوليس الجديدة</h2>}
          {found.city.map((s) => (
            <section key={s.title} className="law-article">
              <h3>{s.title}</h3>
              <ul className="law-points">
                {s.items.map((x) => (
                  <li key={x}>
                    <Marked text={x} words={found.words} />
                  </li>
                ))}
              </ul>
              <Sources list={s.sources} />
            </section>
          ))}
          {found.articles.length > 0 && <h2>في النص الرسمي</h2>}
          {found.articles.map((a) => (
            <ArticleCard key={articleKey(a.part, a.n)} a={a} words={found.words} />
          ))}
        </div>
      ) : (
        <>
          <div className="chips law-views">
            {VIEWS.map((v) => (
              <button type="button" key={v.key} className={v.key === view ? 'on' : ''} aria-pressed={v.key === view} onClick={() => setParams(v.key === 'guide' ? {} : { v: v.key })}>
                {v.label}
              </button>
            ))}
          </div>

          {view === 'guide' && (
            <>
              <p className="law-note">
                ده شرح مبسّط من عندنا مش النص الرسمي. اضغط على رقم المادة جنب أي نقطة عشان تقرا نصها.
              </p>
              {TOPICS.map((t) => (
                <details key={t.id} className="more panel" open={t.id === openTopic || undefined} id={`topic-${t.id}`}>
                  <summary>{t.title}</summary>
                  <Points topic={t} onRef={openRef} />
                </details>
              ))}
              {NOTICES.map((n) => (
                <div key={n.text} className="law-note warn">
                  {n.text}
                  <Sources list={n.sources} />
                </div>
              ))}
            </>
          )}

          {(view === 'law' || view === 'reg') && (
            <>
              <h2>{LAW_SOURCES[view].title}</h2>
              <p className="muted">{LAW_SOURCES[view].about}</p>
              <Sources list={LAW_SOURCES[view].sources} />
              {ARTICLES.filter((a) => a.part === view).map((a) => (
                <ArticleCard key={a.n} a={a} />
              ))}
              {view === 'reg' && (
                <section className="law-article">
                  <h3>النظام النموذجي لاتحاد الشاغلين</h3>
                  <p>{MODEL_STATUTE}</p>
                </section>
              )}
            </>
          )}

          {view === 'city' && (
            <>
              <p className="law-note">الكلام ده عن المدينة، ومنفصل عن نص القانون. القانون نفسه في الأقسام التانية.</p>
              {CITY_SECTIONS.map((s) => (
                <section key={s.title} className="law-article">
                  <h3>{s.title}</h3>
                  <ul className="law-points">
                    {s.items.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                  <Sources list={s.sources} />
                </section>
              ))}
            </>
          )}
        </>
      )}

      <p className="law-foot">
        آخر مراجعة: {CHECKED_ON}. المعلومات دي للتوعية ومش استشارة قانونية. لو عندك نزاع أو إجراء رسمي، اسأل محامي أو جهاز المدينة.
      </p>

      {shown && (
        <Sheet title={`مادة ${shown.n} من ${LAW_SOURCES[shown.part].title}`} onClose={() => set('m', null, true)}>
          <p className="law-text" dir="rtl" lang="ar">
            {shown.text}
          </p>
          <p className="law-sources">
            <Link to={`/law?v=${shown.part}`} onClick={() => setQ('')}>كل المواد ومصدرها</Link>
          </p>
        </Sheet>
      )}
    </div>
  );
}
