import {onCall, HttpsError} from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import {getFirestore} from "firebase-admin/firestore";
import {caller, isOrganiserOf, loadContest} from "./contest";

const BASE = "https://huggingface.co/datasets/open-r1/codeforces/resolve/main/";
const SHARDS = [
  ...Array.from({length: 10}, (_, i) => `verifiable/train-${String(i).padStart(5, "0")}-of-00010.parquet`),
  "verifiable/test-00000-of-00001.parquet",
];
const OPTS = {region: "asia-south1", memory: "2GiB" as const, timeoutSeconds: 540, maxInstances: 5};
const MAX_TEST = 900000;
const MAX_TOTAL = 40000000;
const LIMITS_MS = [500, 1000, 2000, 3000, 5000];
const MEMORY = [128, 256, 512];

type Row = Record<string, any>;
type Case = {in: string; out: string};

const db = () => getFirestore();
const nearest = (list: number[], v: number) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));

async function parquet() {
  const hp = await import("hyparquet");
  const hc = await import("hyparquet-compressors");
  return {hp, compressors: hc.compressors};
}

async function openFile(path: string) {
  const {hp} = await parquet();
  const head = await fetch(BASE + path, {method: "HEAD", redirect: "follow"});
  if (head.status === 404) return null;
  if (!head.ok) throw new HttpsError("unavailable", `The problem library is not reachable right now (${head.status}). Try again later.`);
  const url = head.url || BASE + path;
  const len = Number(head.headers.get("content-length") ?? 0);
  const file = await hp.asyncBufferFromUrl({url, byteLength: len || undefined});
  return hp.cachedAsyncBuffer(file);
}

async function readRows(file: any, columns: string[], rowStart?: number, rowEnd?: number): Promise<Row[]> {
  const {hp, compressors} = await parquet();
  return hp.parquetReadObjects({file, columns, rowStart, rowEnd, compressors}) as Promise<Row[]>;
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const docIdOf = (contestId: unknown, index: unknown) => `${Number(contestId)}${str(index).toUpperCase()}`.replace(/[^0-9A-Z]/g, "");
const cleanText = (s: unknown) => str(s).replace(/\$\$\$\$\$\$([\s\S]*?)\$\$\$\$\$\$/g, "$$$1$$").replace(/\$\$\$([\s\S]*?)\$\$\$/g, "$$$1$$").replace(/\r/g, "").trim();
const asCases = (v: unknown): Case[] => (Array.isArray(v) ? v : [])
  .map((x: any) => ({in: str(x?.input), out: str(x?.output)}))
  .filter((x) => x.in.length > 0 && x.out.length > 0);

async function requireAdmin(req: any) {
  const {admin} = await caller(req);
  if (!admin) throw new HttpsError("permission-denied", "Only an admin can do this.");
}

export const libraryBuild = onCall(OPTS, async (req) => {
  await requireAdmin(req);
  const shard = Math.floor(Number(req.data?.shard));
  if (!(shard >= 0 && shard < SHARDS.length)) throw new HttpsError("invalid-argument", "Unknown part.");
  const file = await openFile(SHARDS[shard]);
  if (!file) throw new HttpsError("not-found", "The library files have moved. Tell the developer.");
  const cols = ["id", "contest_id", "contest_name", "contest_start_year", "index", "title", "rating", "tags", "time_limit", "memory_limit", "input_mode", "generated_checker", "official_tests_complete", "generated_tests"];
  const rows = await readRows(file, cols);
  let batch = db().batch();
  let n = 0;
  let kept = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const id = docIdOf(r.contest_id, r.index);
    if (!id || !r.title) continue;
    batch.set(db().collection("cfLibrary").doc(id), {
      pid: str(r.id), code: id, contestId: Number(r.contest_id), index: str(r.index).toUpperCase(), title: str(r.title).slice(0, 200),
      contestName: str(r.contest_name).slice(0, 200), year: Number(r.contest_start_year) || null,
      rating: typeof r.rating === "number" || typeof r.rating === "bigint" ? Number(r.rating) : null,
      tags: Array.isArray(r.tags) ? r.tags.map(str).slice(0, 12) : [],
      timeLimitMs: Math.round(Number(r.time_limit ?? 1) * 1000), memoryMb: Number(r.memory_limit ?? 256),
      stdio: str(r.input_mode || "stdio") === "stdio", checker: !!str(r.generated_checker).trim(),
      complete: r.official_tests_complete === true, generated: Number(r.generated_tests ?? 0),
      shard, row: i,
    });
    kept++;
    if (++n >= 400) {
      await batch.commit();
      batch = db().batch();
      n = 0;
    }
  }
  await batch.commit();
  await db().collection("cfLibraryMeta").doc("main").set({builtAt: Date.now(), parts: {[String(shard)]: kept}}, {merge: true});
  logger.info("libraryBuild", {shard, kept});
  return {shard, kept, parts: SHARDS.length};
});

async function generatedTests(contestId: number, pid: string): Promise<Case[]> {
  const file = (await openFile(`generated_tests/test_cases_${contestId}.parquet`)) ?? (await openFile(`generated_tests/test_cases_${String(contestId).padStart(4, "0")}.parquet`));
  if (!file) return [];
  const ids = await readRows(file, ["problem_id"]);
  const hits = ids.map((r, i) => (str(r.problem_id) === pid ? i : -1)).filter((i) => i >= 0);
  if (!hits.length) return [];
  const start = hits[0];
  const end = hits[hits.length - 1] + 1;
  const rows = await readRows(file, ["problem_id", "input", "output", "test_case_i"], start, end);
  return rows
    .filter((r) => str(r.problem_id) === pid)
    .sort((a, b) => Number(a.test_case_i ?? 0) - Number(b.test_case_i ?? 0))
    .map((r) => ({in: str(r.input), out: str(r.output)}))
    .filter((x) => x.in.length > 0 && x.out.length > 0);
}

function pick(official: Case[], generated: Case[], max: number): Case[] {
  const seen = new Set<string>();
  const out: Case[] = [];
  let total = 0;
  const fits = (c: Case) => c.in.length + c.out.length <= MAX_TEST;
  const add = (c: Case) => {
    const k = c.in;
    if (seen.has(k) || !fits(c) || total + c.in.length + c.out.length > MAX_TOTAL) return;
    seen.add(k);
    out.push(c);
    total += c.in.length + c.out.length;
  };
  official.forEach((c) => out.length < max && add(c));
  if (out.length < max && generated.length) {
    const room = max - out.length;
    const step = Math.max(1, generated.length / room);
    for (let i = 0; i < generated.length && out.length < max; i += step) add(generated[Math.floor(i)]);
    for (const c of generated) {
      if (out.length >= max) break;
      add(c);
    }
  }
  return out;
}

export const libraryImport = onCall(OPTS, async (req) => {
  const {uid, admin} = await caller(req);
  const {ref, c} = await loadContest(req.data?.cid);
  if (!isOrganiserOf(c, uid, admin)) throw new HttpsError("permission-denied", "Only the organiser can do this.");
  if (c.kind !== "dsa") throw new HttpsError("failed-precondition", "Library problems only go in problem contests.");
  const code = str(req.data?.code).toUpperCase().replace(/[^0-9A-Z]/g, "");
  const max = [20, 30, 50].includes(Number(req.data?.max)) ? Number(req.data.max) : 30;
  const meta = await db().collection("cfLibrary").doc(code || "x").get();
  if (!meta.exists) throw new HttpsError("not-found", "That problem is not in the library.");
  const m = meta.data()!;
  if (!m.stdio) throw new HttpsError("failed-precondition", "This problem reads from files, not normal input. Pick another one.");
  if (m.checker) throw new HttpsError("failed-precondition", "This problem accepts more than one right answer, and our judge can't check that yet. Pick another one.");

  const existing = await ref.collection("problems").get();
  if (existing.size >= 26) throw new HttpsError("failed-precondition", "This contest already has 26 problems.");
  const used = new Set(existing.docs.map((d) => str(d.get("letter"))));
  let letter = "A";
  for (let i = 0; i < 26; i++) {
    const l = String.fromCharCode(65 + i);
    if (!used.has(l)) {
      letter = l;
      break;
    }
  }

  const file = await openFile(SHARDS[Number(m.shard)]);
  if (!file) throw new HttpsError("not-found", "The library files have moved. Tell the developer.");
  const [row] = await readRows(file, ["id", "title", "description", "input_format", "output_format", "note", "examples", "official_tests", "official_tests_complete", "time_limit", "memory_limit"], Number(m.row), Number(m.row) + 1);
  if (!row || str(row.id) !== m.pid) throw new HttpsError("failed-precondition", "The library is out of date. Ask the admin to rebuild it in Admin → Tools.");

  const official = row.official_tests_complete === true ? asCases(row.official_tests) : [];
  let generated: Case[] = [];
  try {
    generated = await generatedTests(Number(m.contestId), m.pid);
  } catch (err: any) {
    logger.warn("libraryImport generated tests failed", {code, error: err.message});
    if (!official.length) throw new HttpsError("unavailable", "Couldn't load this problem's tests right now. Try again, or pick another one.");
  }
  const tests = pick(official, generated, max);
  if (tests.length < 5) throw new HttpsError("failed-precondition", "This problem doesn't have enough usable tests in the library. Pick another one.");

  const examples = (Array.isArray(row.examples) ? row.examples : []).slice(0, 10).map((x: any) => ({in: str(x?.input), out: str(x?.output)})).filter((x: Case) => x.in || x.out);
  const note = cleanText(row.note);
  const pRef = ref.collection("problems").doc();
  await pRef.set({
    letter, title: str(row.title).slice(0, 100), statement: cleanText(row.description) + (note ? `\n\n**Note**\n\n${note}` : ""),
    input: cleanText(row.input_format), output: cleanText(row.output_format), constraints: "",
    examples, timeLimitMs: nearest(LIMITS_MS, Math.round(Number(row.time_limit ?? 1) * 1000)), memoryMb: nearest(MEMORY, Number(row.memory_limit ?? 256)),
    points: 100, cases: tests.length,
  });
  let batch = db().batch();
  let n = 0;
  let bytes = 0;
  for (let i = 0; i < tests.length; i++) {
    const size = tests[i].in.length + tests[i].out.length;
    if (n >= 100 || (n > 0 && bytes + size > 7000000)) {
      await batch.commit();
      batch = db().batch();
      n = 0;
      bytes = 0;
    }
    batch.set(ref.collection("cases").doc(`${pRef.id}_${i}`), {pid: pRef.id, n: i, in: tests[i].in, out: tests[i].out});
    n++;
    bytes += size;
  }
  batch.set(ref.collection("credits").doc(pRef.id), {source: "codeforces", link: `https://codeforces.com/problemset/problem/${m.contestId}/${m.index}`});
  batch.set(ref.collection("kits").doc(pRef.id), {library: code, official: Math.min(official.length, tests.length), made: false, verified: true}, {merge: true});
  await batch.commit();
  logger.info("libraryImport", {cid: ref.id, code, tests: tests.length, official: official.length, generated: generated.length});
  return {pid: pRef.id, letter, tests: tests.length, official: Math.min(official.length, tests.length)};
});
