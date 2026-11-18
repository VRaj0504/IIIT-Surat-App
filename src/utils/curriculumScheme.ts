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

export function pickScheme<T extends { scheme?: unknown }>(docs: T[], semester: number): T[] {
  if (schemeForSemester(semester) === '2025') return docs.filter((d) => docScheme(d) === '2025');
  const old = docs.filter((d) => docScheme(d) === '2023');
  return old.length ? old : docs.filter((d) => docScheme(d) === '2025');
}
