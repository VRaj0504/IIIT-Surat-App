export type Scheme = '2023' | '2025';

export const OLD_SCHEME_LAST_BATCH = 2024;

export function batchInSemester(semester: number, today: Date = new Date()): number {
  const odd = today.getMonth() >= 6;
  const step = Math.floor((semester - 1) / 2);
  return odd ? today.getFullYear() - step : today.getFullYear() - 1 - step;
}

export const schemeOf = (admissionYear: number): Scheme => (admissionYear <= OLD_SCHEME_LAST_BATCH ? '2023' : '2025');

export const schemeForSemester = (semester: number, today: Date = new Date()): Scheme => schemeOf(batchInSemester(semester, today));

export const docScheme = (d: { scheme?: unknown }): Scheme => (d.scheme === '2023' ? '2023' : '2025');

export function pickScheme<T extends { scheme?: unknown }>(docs: T[], semester: number, admissionYear?: number | null): T[] {
  const want = admissionYear ? schemeOf(admissionYear) : schemeForSemester(semester);
  const mine = docs.filter((d) => docScheme(d) === want);
  if (mine.length || want === '2025') return mine;
  return docs.filter((d) => docScheme(d) === '2025');
}

export const normCode = (c: string) => String(c ?? '').replace(/\s+/g, '').toUpperCase();

export const normName = (n: string) =>
  String(n ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\b(lab|laboratory|theory)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function resolveSubject<S extends { code: string; name: string }>(code: string, name: string | undefined, subjects: S[]): S | null {
  const c = normCode(code);
  const exact = subjects.find((s) => normCode(s.code) === c);
  if (exact) return exact;
  const n = normName(name ?? '');
  if (!n) return null;
  const byName = subjects.filter((s) => normName(s.name) === n);
  return byName.length === 1 ? byName[0] : null;
}
