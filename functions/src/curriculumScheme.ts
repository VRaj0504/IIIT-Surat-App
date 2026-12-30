import {getFirestore} from "firebase-admin/firestore";

export type Scheme = "2023" | "2025";
export type CurDoc = {branch: string; semester: number; code: string; name: string; scheme: Scheme};

export const schemeOf = (admissionYear: number): Scheme => (admissionYear <= 2024 ? "2023" : "2025");
export const schemeLabel = (s: Scheme) => (s === "2023" ? "2023 curriculum, batches up to 2024" : "2025 curriculum, batches from 2025");
export const normCode = (c: unknown) => String(c ?? "").replace(/\s+/g, "").toUpperCase();
export const normName = (n: unknown) =>
  String(n ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b(lab|laboratory|theory)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

let cache: {at: number; docs: CurDoc[]} | null = null;

export async function curriculumDocs(): Promise<CurDoc[]> {
  if (cache && Date.now() - cache.at < 5 * 60000) return cache.docs;
  const s = await getFirestore().collection("curriculum").get();
  const docs = s.docs.map((d) => {
    const x = d.data();
    return {branch: String(x.branch ?? ""), semester: Number(x.semester), code: normCode(x.code), name: String(x.name ?? x.code ?? ""), scheme: (x.scheme === "2023" ? "2023" : "2025") as Scheme};
  }).filter((d) => d.code);
  cache = {at: Date.now(), docs};
  return docs;
}

export function allowedFor(docs: CurDoc[], admissionYear: number, branch?: string | null, semester?: number | null): CurDoc[] {
  const want = schemeOf(admissionYear);
  const scope = docs.filter((d) => (!branch || d.branch === branch) && (!semester || d.semester === semester));
  const mine = scope.filter((d) => d.scheme === want);
  if (mine.length || want === "2025") return mine;
  return scope.filter((d) => d.scheme === "2025");
}

export type Verdict = {ok: true} | {ok: false; message: string; fix: CurDoc | null};

export function judge(docs: CurDoc[], p: {admissionYear: number; branch?: string | null; semester?: number | null; code: string; name?: string}): Verdict {
  const code = normCode(p.code);
  if (!code || !(p.admissionYear > 2000)) return {ok: true};
  const inBranch = allowedFor(docs, p.admissionYear, p.branch, null);
  if (!inBranch.length) return {ok: true};
  const anyBranch = [...new Set(docs.map((d) => d.branch))].flatMap((b) => allowedFor(docs, p.admissionYear, b, null));
  if (anyBranch.some((d) => d.code === code)) return {ok: true};
  const want = schemeOf(p.admissionYear);
  const other = docs.find((d) => d.code === code && d.scheme !== want);
  if (!other && !docs.some((d) => d.code === code)) return {ok: true};
  const name = normName(other?.name || p.name);
  const pool = p.semester ? allowedFor(docs, p.admissionYear, p.branch, p.semester) : inBranch;
  const hits = name ? pool.filter((d) => normName(d.name) === name) : [];
  const codes = new Set(hits.map((h) => h.code));
  const fix = codes.size === 1 ? hits[0] : null;
  const sem = p.semester ? ` in semester ${p.semester}` : "";
  return {
    ok: false,
    fix,
    message: `${code} isn't a subject for the ${p.admissionYear} batch${sem} (${schemeLabel(want)}).` +
      (fix ? ` Did you mean ${fix.code} ${fix.name}? Pick that subject and try again.` : " Pick the subject from the list for this batch."),
  };
}

export async function checkSubject(p: {admissionYear: number; branches?: (string | null)[]; semester?: number | null; code: string; name?: string}): Promise<string | null> {
  const docs = await curriculumDocs();
  for (const b of p.branches?.length ? p.branches : [null]) {
    const v = judge(docs, {...p, branch: b});
    if (!v.ok) return v.message;
  }
  return null;
}
