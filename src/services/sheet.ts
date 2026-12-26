import Papa from 'papaparse';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** Arabic-Indic digits and decimal mark to ASCII, thousands separators removed. */
export const normDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d))).replace(/[٬,]/g, '').replace(/٫/g, '.');

/** The value of the first column whose header starts with one of the keys (case-insensitive). */
export const pick = (row: Record<string, string>, ...keys: string[]) => {
  for (const k of Object.keys(row)) if (keys.some((x) => k.trim().toLowerCase().startsWith(x))) return (row[k] ?? '').trim();
  return '';
};

/** Excel cells come typed: dates as Date, amounts as numbers. */
function cellText(v: unknown): string {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v);
}

/** Reads the first sheet of an .xlsx file into rows keyed by the header row. */
export async function readXlsxRows(file: File): Promise<Record<string, string>[]> {
  const { readSheet } = await import('read-excel-file/browser');
  const [head, ...body] = await readSheet(file);
  const keys = (head ?? []).map((h) => String(h ?? '').trim());
  return body.map((row) => Object.fromEntries(keys.map((k, i) => [k, cellText(row[i])])));
}

/** Rows of an Excel or CSV file, keyed by the header row. */
export async function readRows(file: File): Promise<Record<string, string>[]> {
  if (/\.xlsx$/i.test(file.name)) return readXlsxRows(file);
  return new Promise((done, fail) =>
    Papa.parse<Record<string, string>>(file, { header: true, skipEmptyLines: true, complete: (r) => done(r.data), error: fail }),
  );
}
