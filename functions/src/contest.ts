import {onCall, HttpsError, CallableRequest} from "firebase-functions/v2/https";
import {defineSecret} from "firebase-functions/params";
import * as logger from "firebase-functions/logger";
import {getFirestore, FieldValue, Timestamp, DocumentData} from "firebase-admin/firestore";
import {rateLimit} from "./rateLimit";
import {RUNNER_PY} from "./labRunner";

export const judgeUrl = defineSecret("JUDGE_URL");
export const judgeToken = defineSecret("JUDGE_TOKEN");
const OPTS = {region: "asia-south1", secrets: [judgeUrl, judgeToken], memory: "512MiB" as const, timeoutSeconds: 180, maxInstances: 30};
const LIGHT = {region: "asia-south1", memory: "256MiB" as const, timeoutSeconds: 30, maxInstances: 30};

const LANGS = new Set(["c", "cpp", "java", "python"]);
const MAX_CODE = 64 * 1024;
const LAB_WEIGHT: Record<string, number> = {bugs: 40, feature: 35, optimise: 25};
const WRONG_PENALTY = 20;

export type Contest = DocumentData & {
  title: string;
  kind: "dsa" | "lab";
  organiserUid: string;
  startAt: Timestamp;
  durationMin: number;
  published?: boolean;
  audience?: {type: "all" | "batch" | "rolls"; batch?: number | null; branch?: string | null; rolls?: string[]};
  scoring?: "icpc" | "points";
  freezeMin?: number;
  strikeLimit?: number;
  lockNetwork?: boolean;
  allowedIps?: string[];
  languages?: string[];
  labRoundId?: string | null;
};

type Per = {tries: number; ok: boolean; okAt: number | null; pts: number; passed: number; total: number};
type Entry = DocumentData & {
  uid: string; name: string; roll: string; sessionId: string; strikes: number; dq: boolean; extraMin: number;
  solved: number; penalty: number; score: number; lastImprove: number; per: Record<string, Per>; events: {t: number; kind: string}[];
};

const db = () => getFirestore();

function callerIp(req: CallableRequest): string {
  const hops = String(req.rawRequest?.headers?.["x-forwarded-for"] ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  return hops[hops.length - 1] || req.rawRequest?.ip || "unknown";
}

function need<T>(v: T | undefined | null, msg: string, code: "invalid-argument" | "not-found" | "failed-precondition" | "permission-denied" = "invalid-argument"): T {
  if (v === undefined || v === null || v === "") throw new HttpsError(code, msg);
  return v;
}

export async function caller(req: CallableRequest): Promise<{uid: string; user: DocumentData; admin: boolean}> {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const snap = await db().collection("users").doc(req.auth.uid).get();
  if (snap.exists) {
    const user = snap.data()!;
    return {uid: req.auth.uid, user, admin: user.role === "admin" || user.isAdmin === true};
  }
  const guest = req.auth.token.email_verified === true ? await db().collection("prepUsers").doc(req.auth.uid).get() : null;
  if (!guest?.exists) throw new HttpsError("permission-denied", "Finish signing up on CollegeGo Prep first.");
  const g = guest.data()!;
  return {uid: req.auth.uid, user: {name: g.name, enrollmentNumber: String(g.college ?? "").slice(0, 40), guest: true}, admin: false};
}

export async function loadContest(cid: unknown): Promise<{ref: FirebaseFirestore.DocumentReference; c: Contest}> {
  if (typeof cid !== "string" || !/^[\w-]{4,60}$/.test(cid)) throw new HttpsError("invalid-argument", "Unknown contest.");
  const ref = db().collection("contests").doc(cid);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError("not-found", "Contest not found.");
  return {ref, c: snap.data() as Contest};
}

const startMs = (c: Contest) => c.startAt.toMillis();
const endMs = (c: Contest, extraMin = 0) => startMs(c) + (c.durationMin + extraMin) * 60000;
const freezeMs = (c: Contest) => endMs(c) - (c.freezeMin ?? 0) * 60000;

function audienceOk(c: Contest, user: DocumentData): boolean {
  if (user.guest === true) return c.openToAll === true;
  const a = c.audience;
  if (!a || a.type === "all") return true;
  if (a.type === "batch") {
    if (a.batch && Number(user.admissionYear) !== Number(a.batch)) return false;
    if (a.branch && String(user.branch ?? "").toUpperCase() !== a.branch.toUpperCase()) return false;
    return true;
  }
  const roll = String(user.enrollmentNumber ?? "").toUpperCase();
  return !!roll && (a.rolls ?? []).map((r) => r.toUpperCase()).includes(roll);
}

function ipOk(c: Contest, req: CallableRequest): boolean {
  if (!c.lockNetwork) return true;
  return (c.allowedIps ?? []).includes(callerIp(req));
}

export function isOrganiserOf(c: Contest, uid: string, admin: boolean) {
  return admin || c.organiserUid === uid;
}

function boardRow(e: Entry) {
  return {name: e.name, roll: e.roll, solved: e.solved, penalty: e.penalty, score: e.score, lastImprove: e.lastImprove, per: e.per, dq: e.dq};
}

export async function callJudge(path: string, body: unknown): Promise<any> {
  const base = judgeUrl.value().replace(/\/+$/, "");
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method: "POST",
      headers: {"Content-Type": "application/json", "Authorization": `Bearer ${judgeToken.value()}`},
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(170000),
    });
  } catch (e: any) {
    logger.error("judge unreachable", {error: e.message});
    throw new HttpsError("unavailable", "The judge is not reachable. Tell the organiser.");
  }
  if (res.status === 503) throw new HttpsError("resource-exhausted", "The judge is busy. Try again in a few seconds.");
  if (!res.ok) throw new HttpsError("internal", `Judge error ${res.status}`);
  return res.json();
}

type Live = {ref: FirebaseFirestore.DocumentReference; c: Contest; uid: string; user: DocumentData; entryRef: FirebaseFirestore.DocumentReference; entry: Entry};

async function liveEntry(req: CallableRequest, sessionId: unknown): Promise<Live> {
  const {uid, user} = await caller(req);
  const {ref, c} = await loadContest(req.data?.cid);
  if (!c.published) throw new HttpsError("failed-precondition", "This contest is not open.");
  const entryRef = ref.collection("entries").doc(uid);
  const snap = await entryRef.get();
  if (!snap.exists) throw new HttpsError("failed-precondition", "Join the contest first.");
  const entry = snap.data() as Entry;
  if (entry.dq) throw new HttpsError("permission-denied", "You were disqualified from this contest.");
  if (typeof sessionId !== "string" || entry.sessionId !== sessionId) throw new HttpsError("failed-precondition", "This contest is open on another device. Only one device is allowed.");
  const now = Date.now();
  if (now < startMs(c)) throw new HttpsError("failed-precondition", "The contest has not started.");
  if (now > endMs(c, entry.extraMin)) throw new HttpsError("failed-precondition", "The contest has ended.");
  if (!ipOk(c, req)) throw new HttpsError("permission-denied", "You must be on the venue Wi-Fi to take part.");
  return {ref, c, uid, user, entryRef, entry};
}

export const contestJoin = onCall(LIGHT, async (req) => {
  const {uid, user} = await caller(req);
  const {ref, c} = await loadContest(req.data?.cid);
  const sessionId = need(req.data?.sessionId as string, "Missing session.");
  if (!c.published) throw new HttpsError("failed-precondition", "This contest is not open.");
  if (!audienceOk(c, user)) throw new HttpsError("permission-denied", "This contest is not open to you.");
  const now = Date.now();
  if (now < startMs(c)) throw new HttpsError("failed-precondition", "The contest has not started.");
  const ip = callerIp(req);
  const entryRef = ref.collection("entries").doc(uid);
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(entryRef);
    const prev = snap.exists ? (snap.data() as Entry) : null;
    if (now > endMs(c, prev?.extraMin ?? 0)) throw new HttpsError("failed-precondition", "The contest has ended.");
    if (!ipOk(c, req)) throw new HttpsError("permission-denied", "Connect to the venue Wi-Fi to join. Mobile data and hotspots are blocked.");
    if (prev?.dq) return {dq: true, reason: prev.dqReason ?? ""};
    if (!prev) {
      const e: Entry = {
        uid, name: String(user.name ?? "Student").slice(0, 80), roll: String(user.enrollmentNumber ?? "").toUpperCase(),
        branch: user.branch ?? null, batch: user.admissionYear ?? null, joinedAt: now, sessionId, ip, strikes: 0, dq: false,
        dqReason: "", extraMin: 0, lastBeat: now, solved: 0, penalty: 0, score: 0, lastImprove: 0, per: {}, events: [],
      };
      tx.set(entryRef, e);
      tx.set(ref.collection("board").doc(uid), boardRow(e));
      return {endsAt: endMs(c), strikes: 0, strikeLimit: c.strikeLimit ?? 0};
    }
    const update: DocumentData = {sessionId, ip, lastBeat: now};
    let strikes = prev.strikes;
    if (prev.sessionId !== sessionId) {
      strikes += 1;
      update.strikes = strikes;
      update.events = [...(prev.events ?? []), {t: now, kind: "new device"}].slice(-60);
      if ((c.strikeLimit ?? 0) > 0 && strikes >= (c.strikeLimit ?? 0)) {
        update.dq = true;
        update.dqReason = "Too many fair-play strikes";
        tx.set(ref.collection("board").doc(uid), {dq: true}, {merge: true});
      }
    }
    tx.update(entryRef, update);
    if (update.dq) return {dq: true, reason: update.dqReason};
    return {endsAt: endMs(c, prev.extraMin), strikes, strikeLimit: c.strikeLimit ?? 0};
  });
});

const STRIKE_KINDS = new Set(["tab", "window", "fullscreen", "paste", "devtools", "offline"]);

export const contestBeat = onCall(LIGHT, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const uid = req.auth.uid;
  const {ref, c} = await loadContest(req.data?.cid);
  const sessionId = String(req.data?.sessionId ?? "");
  const kinds = (Array.isArray(req.data?.events) ? req.data.events : []).map(String).filter((k: string) => STRIKE_KINDS.has(k)).slice(0, 5);
  const entryRef = ref.collection("entries").doc(uid);
  const now = Date.now();
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(entryRef);
    if (!snap.exists) return {missing: true};
    const e = snap.data() as Entry;
    if (e.dq) return {dq: true, reason: e.dqReason ?? ""};
    if (e.sessionId !== sessionId) return {locked: true};
    const events = [...kinds];
    if (!ipOk(c, req)) events.push("network");
    const update: DocumentData = {lastBeat: now, ip: callerIp(req)};
    let strikes = e.strikes;
    if (events.length) {
      strikes += events.length;
      update.strikes = strikes;
      update.events = [...(e.events ?? []), ...events.map((kind) => ({t: now, kind}))].slice(-60);
      const limit = c.strikeLimit ?? 0;
      if (limit > 0 && strikes >= limit) {
        update.dq = true;
        update.dqReason = events.includes("network") ? "Left the venue Wi-Fi" : "Too many fair-play strikes";
        tx.set(ref.collection("board").doc(uid), {dq: true}, {merge: true});
      }
    }
    tx.update(entryRef, update);
    if (update.dq) return {dq: true, reason: update.dqReason};
    return {strikes, strikeLimit: c.strikeLimit ?? 0, endsAt: endMs(c, e.extraMin), network: !events.includes("network")};
  });
});

export async function problemOf(ref: FirebaseFirestore.DocumentReference, pid: unknown) {
  if (typeof pid !== "string" || !/^[\w-]{1,40}$/.test(pid)) throw new HttpsError("invalid-argument", "Unknown problem.");
  const p = await ref.collection("problems").doc(pid).get();
  if (!p.exists) throw new HttpsError("not-found", "Unknown problem.");
  return p.data()!;
}

async function casesOf(ref: FirebaseFirestore.DocumentReference, pid: string) {
  const snap = await ref.collection("cases").where("pid", "==", pid).get();
  return snap.docs.map((d) => d.data()).sort((a, b) => Number(a.n) - Number(b.n)).map((d) => ({in: String(d.in ?? ""), out: String(d.out ?? "")}));
}

export function checkCode(c: Contest, lang: unknown, code: unknown): {lang: string; code: string} {
  if (typeof lang !== "string" || !LANGS.has(lang) || (c.languages?.length && !c.languages.includes(lang))) throw new HttpsError("invalid-argument", "That language is not allowed here.");
  if (typeof code !== "string" || !code.trim()) throw new HttpsError("invalid-argument", "Write some code first.");
  if (code.length > MAX_CODE) throw new HttpsError("invalid-argument", "Code is over 64 KB.");
  return {lang, code};
}

export const contestRun = onCall(OPTS, async (req) => {
  const live = await liveEntry(req, req.data?.sessionId);
  if (live.c.kind !== "dsa") throw new HttpsError("failed-precondition", "Not a problem contest.");
  await rateLimit(`crun:${live.uid}`, 6, 60000, "Too many runs. Wait a few seconds.");
  const p = await problemOf(live.ref, req.data?.pid);
  const {lang, code} = checkCode(live.c, req.data?.lang, req.data?.code);
  if (req.data?.examples === true) {
    const tests = (Array.isArray(p.examples) ? p.examples : []).slice(0, 10).map((x: any) => ({in: String(x.in ?? ""), out: String(x.out ?? "")}));
    return callJudge("/judge", {lang, code, tests, timeLimitMs: p.timeLimitMs ?? 1000, memoryMb: p.memoryMb ?? 256, stopOnFail: false});
  }
  const input = String(req.data?.input ?? "").slice(0, 256 * 1024);
  return callJudge("/run", {lang, code, input, timeLimitMs: p.timeLimitMs ?? 1000, memoryMb: p.memoryMb ?? 256});
});

export const contestSubmit = onCall(OPTS, async (req) => {
  const live = await liveEntry(req, req.data?.sessionId);
  const {ref, c, uid, entryRef} = live;
  if (c.kind !== "dsa") throw new HttpsError("failed-precondition", "Not a problem contest.");
  await rateLimit(`csub:${uid}`, 1, 8000, "Wait a few seconds between submissions.");
  const pid = String(req.data?.pid ?? "");
  const p = await problemOf(ref, pid);
  const {lang, code} = checkCode(c, req.data?.lang, req.data?.code);
  const tests = await casesOf(ref, pid);
  if (!tests.length) throw new HttpsError("failed-precondition", "This problem has no test cases yet. Tell the organiser.");
  const scoring = c.scoring ?? "icpc";
  const r = await callJudge("/judge", {lang, code, tests, timeLimitMs: p.timeLimitMs ?? 1000, memoryMb: p.memoryMb ?? 256, stopOnFail: scoring === "icpc"});
  const now = Date.now();
  const minute = Math.floor((now - startMs(c)) / 60000);
  const passed = Number(r.passed ?? 0);
  const total = tests.length;
  const verdict = String(r.verdict ?? "error");
  const subRef = ref.collection("subs").doc();
  await subRef.set({uid, name: live.entry.name, roll: live.entry.roll, pid, lang, code, verdict, passed, total, firstFail: r.firstFail ?? null, maxMs: r.maxMs ?? 0, minute, at: now});

  await db().runTransaction(async (tx) => {
    const snap = await tx.get(entryRef);
    const e = snap.data() as Entry;
    const per: Per = e.per?.[pid] ?? {tries: 0, ok: false, okAt: null, pts: 0, passed: 0, total};
    const next = {...per, total};
    let {solved, penalty, score, lastImprove} = e;
    if (scoring === "icpc") {
      if (!per.ok) {
        if (verdict === "AC") {
          next.ok = true;
          next.okAt = minute;
          next.passed = total;
          solved += 1;
          penalty += minute + WRONG_PENALTY * per.tries;
          lastImprove = minute;
        } else if (verdict !== "CE") {
          next.tries = per.tries + 1;
          next.passed = Math.max(per.passed, passed);
        }
      }
    } else {
      const pts = Math.round((Number(p.points ?? 100) * passed) / total);
      if (verdict !== "CE") next.tries = per.tries + 1;
      if (pts > per.pts) {
        score += pts - per.pts;
        next.pts = pts;
        next.passed = passed;
        lastImprove = minute;
      }
      if (passed === total) {
        if (!per.ok) {
          next.ok = true;
          next.okAt = minute;
          solved += 1;
        }
      }
    }
    const updated = {...e, per: {...e.per, [pid]: next}, solved, penalty, score, lastImprove};
    tx.update(entryRef, {per: updated.per, solved, penalty, score, lastImprove});
    if (now < freezeMs(c)) tx.set(ref.collection("board").doc(uid), boardRow(updated as Entry));
  });
  logger.info("contestSubmit", {cid: ref.id, uid, pid, lang, verdict, passed, total});
  return {id: subRef.id, verdict, passed, total, firstFail: r.firstFail ?? null, maxMs: r.maxMs ?? 0, compileError: r.compileError ?? null};
});

export const labContestSubmit = onCall(OPTS, async (req) => {
  const live = await liveEntry(req, req.data?.sessionId);
  const {ref, c, uid, entryRef} = live;
  if (c.kind !== "lab" || !c.labRoundId) throw new HttpsError("failed-precondition", "Not a Code Lab contest.");
  await rateLimit(`clab:${uid}`, 1, 12000, "Wait a few seconds between test runs.");
  const stage = String(req.data?.stage ?? "");
  const [roundSnap, testsSnap] = await Promise.all([
    db().collection("labRounds").doc(c.labRoundId).get(),
    db().collection("labRoundTests").doc(c.labRoundId).get(),
  ]);
  if (!roundSnap.exists || !testsSnap.exists) throw new HttpsError("failed-precondition", "The round is missing. Tell the organiser.");
  const round = roundSnap.data()!;
  const st = (round.stages as {key: string; module: string}[]).find((s) => s.key === stage);
  if (!st) throw new HttpsError("invalid-argument", "Unknown stage.");
  const original = round.files as Record<string, string>;
  const readonly = new Set<string>(round.readonly ?? []);
  const sent = (req.data?.files ?? {}) as Record<string, unknown>;
  const files: Record<string, string> = {};
  let size = 0;
  for (const [p, text] of Object.entries(original)) {
    const mine = !readonly.has(p) && typeof sent[p] === "string" ? String(sent[p]) : text;
    size += mine.length;
    files[p] = mine;
  }
  if (size > 400000) throw new HttpsError("invalid-argument", "Your code is too large.");
  const tests = (testsSnap.data()!.tests ?? {}) as Record<string, string>;
  const r = await callJudge("/lab", {files: {...files, ...tests, "runner.py": RUNNER_PY}, module: st.module, timeoutMs: 25000});
  const results = Array.isArray(r.results) ? r.results : [];
  const passed = results.filter((x: any) => x.ok).length;
  const total = results.length;
  const now = Date.now();
  const minute = Math.floor((now - startMs(c)) / 60000);
  await ref.collection("subs").doc().set({uid, name: live.entry.name, roll: live.entry.roll, pid: stage, lang: "python", code: JSON.stringify(files).slice(0, 400000), verdict: total && passed === total ? "AC" : r.timedOut ? "TLE" : r.error ? "RE" : "WA", passed, total, minute, at: now});
  if (total) {
    await db().runTransaction(async (tx) => {
      const e = (await tx.get(entryRef)).data() as Entry;
      const per: Per = e.per?.[stage] ?? {tries: 0, ok: false, okAt: null, pts: 0, passed: 0, total};
      const pts = Math.round(((LAB_WEIGHT[stage] ?? 0) * passed) / total);
      const next: Per = {...per, tries: per.tries + 1, total};
      let {score, solved, lastImprove} = e;
      if (pts > per.pts) {
        score += pts - per.pts;
        next.pts = pts;
        next.passed = passed;
        lastImprove = minute;
      }
      if (passed === total && !per.ok) {
        next.ok = true;
        next.okAt = minute;
        solved += 1;
      }
      const updated = {...e, per: {...e.per, [stage]: next}, score, solved, lastImprove};
      tx.update(entryRef, {per: updated.per, score, solved, lastImprove});
      if (now < freezeMs(c)) tx.set(ref.collection("board").doc(uid), boardRow(updated as Entry));
    });
  }
  return {results: results.map((x: any) => ({name: x.name, doc: x.doc, ok: x.ok, msg: x.msg, ms: x.ms})), stdout: "", error: r.error ?? undefined, timedOut: !!r.timedOut};
});

function tokens(code: string): string[] {
  const noComments = code.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ").replace(/#[^\n]*/g, (m) => (m.startsWith("#include") ? m : " "));
  const KW = new Set(("int long short char bool boolean void double float for while if else return break continue class public static private new auto const using namespace std " +
    "vector string map set unordered_map unordered_set pair queue stack deque priority_queue def in range len print import from and or not None True False elif lambda yield struct include scanf printf cin cout endl main final throws").split(" "));
  return (noComments.match(/[A-Za-z_]\w*|\d+|[^\s\w]/g) ?? []).map((t) => (/^[A-Za-z_]/.test(t) && !KW.has(t) ? "v" : /^\d+$/.test(t) ? "0" : t));
}

function shingles(t: string[], k = 6): Set<string> {
  const s = new Set<string>();
  for (let i = 0; i + k <= t.length; i++) s.add(t.slice(i, i + k).join(" "));
  return s;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  const [small, big] = a.size < b.size ? [a, b] : [b, a];
  small.forEach((x) => { if (big.has(x)) inter++; });
  return inter / (a.size + b.size - inter);
}

export const contestAdmin = onCall(OPTS, async (req) => {
  const {uid, admin} = await caller(req);
  const {ref, c} = await loadContest(req.data?.cid);
  if (!isOrganiserOf(c, uid, admin)) throw new HttpsError("permission-denied", "Only the organiser can do this.");
  const action = String(req.data?.action ?? "");
  const target = typeof req.data?.uid === "string" ? req.data.uid : "";

  if (action === "lockHere") {
    const ip = callerIp(req);
    await ref.update({lockNetwork: true, allowedIps: FieldValue.arrayUnion(ip)});
    return {ip};
  }
  if (action === "allowIp") {
    const ip = String(req.data?.ip ?? "").trim();
    if (!/^[\d.:a-fA-F]{3,45}$/.test(ip)) throw new HttpsError("invalid-argument", "Not an IP address.");
    await ref.update({lockNetwork: true, allowedIps: FieldValue.arrayUnion(ip)});
    return {ip};
  }
  if (action === "unlockNetwork") {
    await ref.update({lockNetwork: false, allowedIps: []});
    return {ok: true};
  }
  if (action === "dq" || action === "reinstate") {
    need(target, "Pick a participant.");
    const dq = action === "dq";
    await ref.collection("entries").doc(target).update(dq ? {dq: true, dqReason: String(req.data?.reason ?? "Disqualified by the organiser").slice(0, 200)} : {dq: false, dqReason: "", strikes: 0});
    await ref.collection("board").doc(target).set({dq}, {merge: true});
    return {ok: true};
  }
  if (action === "extraTime") {
    need(target, "Pick a participant.");
    const minutes = Math.max(-60, Math.min(120, Number(req.data?.minutes) || 0));
    await ref.collection("entries").doc(target).update({extraMin: FieldValue.increment(minutes)});
    return {ok: true};
  }
  if (action === "finalize") {
    const entries = await ref.collection("entries").get();
    let batch = db().batch();
    let n = 0;
    for (const d of entries.docs) {
      batch.set(ref.collection("board").doc(d.id), boardRow(d.data() as Entry));
      if (++n % 400 === 0) { await batch.commit(); batch = db().batch(); }
    }
    batch.update(ref, {finalized: true, finalizedAt: Date.now()});
    await batch.commit();
    return {ok: true, rows: entries.size};
  }
  if (action === "verify") {
    const pid = String(req.data?.pid ?? "");
    const p = await problemOf(ref, pid);
    const {lang, code} = checkCode({...c, languages: []}, req.data?.lang, req.data?.code);
    const tests = await casesOf(ref, pid);
    if (!tests.length) throw new HttpsError("failed-precondition", "Add test cases first.");
    return callJudge("/judge", {lang, code, tests, timeLimitMs: p.timeLimitMs ?? 1000, memoryMb: p.memoryMb ?? 256, stopOnFail: false});
  }
  if (action === "run") {
    const p = await problemOf(ref, req.data?.pid);
    const {lang, code} = checkCode({...c, languages: []}, req.data?.lang, req.data?.code);
    return callJudge("/run", {lang, code, input: String(req.data?.input ?? "").slice(0, 256 * 1024), timeLimitMs: p.timeLimitMs ?? 1000, memoryMb: p.memoryMb ?? 256});
  }
  if (action === "copyCheck") {
    const subs = await ref.collection("subs").get();
    const latest = new Map<string, DocumentData>();
    subs.docs.forEach((d) => {
      const s = d.data();
      if (Number(s.passed ?? 0) === 0) return;
      const k = `${s.pid}|${s.uid}`;
      const prev = latest.get(k);
      if (!prev || Number(prev.at) < Number(s.at)) latest.set(k, s);
    });
    const byProblem = new Map<string, {s: DocumentData; sh: Set<string>; len: number}[]>();
    latest.forEach((s) => {
      const t = tokens(String(s.code ?? ""));
      if (t.length < 40) return;
      const arr = byProblem.get(s.pid) ?? [];
      arr.push({s, sh: shingles(t), len: t.length});
      byProblem.set(s.pid, arr);
    });
    const old = await ref.collection("flags").get();
    let batch = db().batch();
    old.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    batch = db().batch();
    let n = 0;
    for (const [pid, arr] of byProblem) {
      for (let i = 0; i < arr.length; i++) {
        for (let j = i + 1; j < arr.length; j++) {
          if (arr[i].s.uid === arr[j].s.uid) continue;
          const sim = jaccard(arr[i].sh, arr[j].sh);
          if (sim < 0.8) continue;
          const a = arr[i].s, b = arr[j].s;
          batch.set(ref.collection("flags").doc(), {
            pid, similarity: Math.round(sim * 100),
            a: {uid: a.uid, name: a.name, roll: a.roll, lang: a.lang, code: a.code, at: a.at},
            b: {uid: b.uid, name: b.name, roll: b.roll, lang: b.lang, code: b.code, at: b.at},
          });
          if (++n % 400 === 0) { await batch.commit(); batch = db().batch(); }
          if (n >= 500) break;
        }
      }
    }
    await batch.commit();
    return {flags: n};
  }
  throw new HttpsError("invalid-argument", "Unknown action.");
});
