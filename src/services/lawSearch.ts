import { normArea } from './city';

/** Folds each character the way normArea() folds a name, and remembers where it came from, so a match can be highlighted. */
function fold(text: string): { s: string; at: number[] } {
  let s = '';
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const f = /\s/.test(c) ? ' ' : /[٠-٩]/.test(c) ? String(c.charCodeAt(0) - 0x660) : normArea(c);
    for (const x of f) {
      s += x;
      at.push(i);
    }
  }
  return { s, at };
}

/** Words to look for. A leading "ال" is dropped so that "الغرامة" also finds "غرامة". */
export function searchWords(q: string): string[] {
  return fold(q)
    .s.split(/[^\p{L}\p{N}]+/u)
    .map((w) => (w.length > 4 && w.startsWith('ال') ? w.slice(2) : w))
    .filter((w) => w.length > 1 || /\d/.test(w));
}

export function matches(text: string, words: string[]): boolean {
  const { s } = fold(text);
  return words.length > 0 && words.every((w) => s.includes(w));
}

/** "مادة 87" or just "87": the person wants that article, not every text with the number in it. */
export function articleNumber(q: string): number | null {
  const m = /^(?:(?:ال)?ماده ?)?\(?(\d{2,3})\)?$/.exec(fold(q).s.trim());
  return m ? Number(m[1]) : null;
}

/** Splits a text into plain and matching pieces, in order. */
export function highlight(text: string, words: string[]): { text: string; hit: boolean }[] {
  const { s, at } = fold(text);
  const hit = new Array<boolean>(text.length).fill(false);
  for (const w of words)
    for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + w.length)) hit.fill(true, at[i], at[i + w.length - 1] + 1);
  const out: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = out[out.length - 1];
    if (last && last.hit === hit[i]) last.text += text[i];
    else out.push({ text: text[i], hit: hit[i] });
  }
  return out;
}
