import { describe, expect, it } from 'vitest';
import { TOPICS } from '../../content/lawGuide';
import { ARTICLES } from '../../content/unionLaw';
import { articleNumber, highlight, matches, searchWords } from '../lawSearch';

describe('law content', () => {
  it('has every union article once, with text', () => {
    const nums = (part: string) => ARTICLES.filter((a) => a.part === part).map((a) => a.n);
    expect(nums('law')).toEqual([...Array.from({ length: 21 }, (_, i) => 69 + i), 109]);
    expect(nums('reg')).toEqual(Array.from({ length: 20 }, (_, i) => 155 + i));
    expect(ARTICLES.every((a) => a.text.length > 30 && a.text === a.text.trim())).toBe(true);
  });
  it('backs every explanation with an article that exists', () => {
    for (const t of TOPICS)
      for (const p of t.points) {
        expect(p.refs.length, p.text).toBeGreaterThan(0);
        for (const [part, n] of p.refs) expect(ARTICLES.some((a) => a.part === part && a.n === n), `${part} ${n}`).toBe(true);
      }
  });
});

describe('law search', () => {
  it('ignores spelling differences', () => {
    expect(matches('المبانى والمنشآت', searchWords('مباني المنشات'))).toBe(true);
    expect(matches('بغرامة شهرية', searchWords('الغرامه'))).toBe(true);
    expect(matches('بغرامة شهرية', searchWords('غرامة سنوية'))).toBe(false);
    expect(matches('أي نص', searchWords('  ؟ '))).toBe(false);
  });
  it('reads an article number, in either kind of digits', () => {
    expect(articleNumber('مادة 87')).toBe(87);
    expect(articleNumber('المادة (٨٧)')).toBe(87);
    expect(articleNumber('157')).toBe(157);
    expect(articleNumber('87 جنيه')).toBeNull();
  });
  it('highlights the original spelling and keeps the text whole', () => {
    const parts = highlight('عن أداءِ الصيانة', searchWords('اداء صيانه'));
    expect(parts.map((p) => p.text).join('')).toBe('عن أداءِ الصيانة');
    expect(parts.filter((p) => p.hit).map((p) => p.text)).toEqual(['أداء', 'صيانة']);
  });
});
