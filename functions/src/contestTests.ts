import {onCall, HttpsError} from "firebase-functions/v2/https";
import {defineSecret} from "firebase-functions/params";
import * as logger from "firebase-functions/logger";
import {geminiJson, requireAi} from "./gemini";
import {useDailyQuota} from "./quota";
import {callJudge, caller, checkCode, isOrganiserOf, judgeToken, judgeUrl, loadContest, problemOf} from "./contest";

const geminiKey = defineSecret("GEMINI_API_KEY");
const OPTS = {region: "asia-south1", secrets: [judgeUrl, judgeToken, geminiKey], memory: "512MiB" as const, timeoutSeconds: 300, maxInstances: 10};

const MAX_TEST = 900000;
const MAX_CHUNK = 5;
const RUN_MS = 10000;
const CUT_SIZES = new Set([32768, 65536, 131072, 262144, 524288, 1048576]);
type Size = "small" | "medium" | "max";
const MIX: Record<string, Size[]> = {
  balanced: ["small", "small", "small", "medium", "medium", "medium", "medium", "medium", "max", "max"],
  small: ["small", "small", "small", "small", "small", "small", "small", "medium", "medium", "max"],
  max: ["small", "medium", "medium", "max", "max", "max", "max", "max", "max", "max"],
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const norm = (s: string) => s.replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+$/, "")).join("\n").replace(/\n+$/, "");

type RunOut = {status: string; ms: number; stdout: string; stderr: string};

async function run(what: string, lang: string, code: string, input: string, memoryMb: number): Promise<RunOut> {
  let r: any;
  for (let i = 0; ; i++) {
    try {
      r = await callJudge("/run", {lang, code, input, timeLimitMs: RUN_MS, memoryMb});
      break;
    } catch (e: any) {
      if (e instanceof HttpsError && e.code === "resource-exhausted" && i < 3) {
        await sleep(1500 * (i + 1));
        continue;
      }
      throw e;
    }
  }
  if (r?.compileError) throw new HttpsError("failed-precondition", `${what} does not compile:\n${String(r.compileError).slice(0, 1500)}`);
  const stdout = String(r?.stdout ?? "");
  const status = String(r?.status ?? "error");
  if (r?.truncated === true || CUT_SIZES.has(stdout.length)) throw new HttpsError("failed-precondition", `The judge cut off the output of the ${what.toLowerCase()}. Make the max tests a little smaller.`);
  return {status, ms: Number(r?.ms ?? 0), stdout, stderr: String(r?.stderr ?? "").slice(0, 600)};
}

function codeOf(c: any, lang: unknown, code: unknown, what: string) {
  if (typeof code !== "string" || !code.trim()) throw new HttpsError("invalid-argument", `Write the ${what.toLowerCase()} first.`);
  return checkCode({...c, languages: []}, lang, code);
}

async function generate(gen: {lang: string; code: string}, seed: number, size: Size, n: number) {
  const g = await run("Generator", gen.lang, gen.code, `${seed} ${size}\n`, 512);
  if (g.status !== "OK") throw new HttpsError("failed-precondition", `Generator failed on test ${n} (${g.status}, size ${size}).${g.stderr ? `\n${g.stderr}` : ""}`);
  if (!g.stdout.trim()) throw new HttpsError("failed-precondition", `Generator printed nothing for test ${n} (size ${size}).`);
  if (g.stdout.length > MAX_TEST) throw new HttpsError("failed-precondition", `Test ${n} input is over 900 KB. Make the max size a little smaller.`);
  return g.stdout;
}

export const contestTests = onCall(OPTS, async (req) => {
  const {uid, admin} = await caller(req);
  const {ref, c} = await loadContest(req.data?.cid);
  if (!isOrganiserOf(c, uid, admin)) throw new HttpsError("permission-denied", "Only the organiser can do this.");
  const action = String(req.data?.action ?? "");
  const p = await problemOf(ref, req.data?.pid);
  const memoryMb = Number(p.memoryMb ?? 256);
  const limitMs = Number(p.timeLimitMs ?? 1000);
  const from = Math.max(0, Math.min(500, Math.floor(Number(req.data?.from) || 0)));
  const count = Math.max(1, Math.min(MAX_CHUNK, Math.floor(Number(req.data?.count) || 1)));
  const seedBase = Math.max(1, Math.min(1e9, Math.floor(Number(req.data?.seedBase) || 1)));

  if (action === "make") {
    const gen = codeOf(c, req.data?.genLang, req.data?.gen, "Generator");
    const sol = codeOf(c, req.data?.solLang, req.data?.sol, "Solution");
    const mix = MIX[String(req.data?.mix)] ?? MIX.balanced;
    const cases: {in: string; out: string; size: Size; ms: number}[] = [];
    let total = 0;
    for (let i = from; i < from + count; i++) {
      const size = mix[i % mix.length];
      const input = await generate(gen, seedBase + i, size, i + 1);
      const s = await run("Solution", sol.lang, sol.code, input, memoryMb);
      if (s.status !== "OK") throw new HttpsError("failed-precondition", `Your solution failed on generated test ${i + 1} (${s.status}, size ${size}).${s.stderr ? `\n${s.stderr}` : ""}`);
      if (!s.stdout.trim()) throw new HttpsError("failed-precondition", `Your solution printed nothing on generated test ${i + 1}.`);
      if (input.length + s.stdout.length > MAX_TEST) throw new HttpsError("failed-precondition", `Test ${i + 1} is over 900 KB. Make the max size a little smaller.`);
      total += input.length + s.stdout.length;
      if (total > 6000000) throw new HttpsError("failed-precondition", "These tests are too big to make together. Make the max size smaller.");
      cases.push({in: input, out: s.stdout, size, ms: s.ms});
    }
    logger.info("contestTests make", {cid: ref.id, pid: req.data?.pid, from, count});
    return {cases, limitMs};
  }

  if (action === "stress") {
    const gen = codeOf(c, req.data?.genLang, req.data?.gen, "Generator");
    const sol = codeOf(c, req.data?.solLang, req.data?.sol, "Solution");
    const brute = codeOf(c, req.data?.bruteLang, req.data?.brute, "Brute force");
    for (let i = from; i < from + count; i++) {
      const input = await generate(gen, seedBase + 100000 + i, "small", i + 1);
      const [a, b] = await Promise.all([run("Solution", sol.lang, sol.code, input, memoryMb), run("Brute force", brute.lang, brute.code, input, memoryMb)]);
      if (b.status !== "OK") throw new HttpsError("failed-precondition", `Brute force failed on small test ${i + 1} (${b.status}).${b.stderr ? `\n${b.stderr}` : ""}`);
      if (a.status !== "OK" || norm(a.stdout) !== norm(b.stdout)) {
        return {mismatch: {test: i + 1, input: input.slice(0, 4000), sol: a.status === "OK" ? a.stdout.slice(0, 4000) : `(${a.status}) ${a.stderr}`, brute: b.stdout.slice(0, 4000)}};
      }
    }
    return {mismatch: null};
  }

  if (action === "draft") {
    if (String(p.statement ?? "").trim().length < 20) throw new HttpsError("failed-precondition", "Write the statement, formats and constraints first, then save.");
    requireAi("You can write this by hand.");
    await useDailyQuota(uid, "contestDraft", 20, "AI drafts");
    const text = [
      `Title: ${p.title ?? ""}`, `Statement:\n${p.statement ?? ""}`, `Input format:\n${p.input ?? ""}`, `Output format:\n${p.output ?? ""}`,
      `Constraints:\n${p.constraints ?? ""}`, `Time limit: ${limitMs} ms`,
      `Examples:\n${(Array.isArray(p.examples) ? p.examples : []).map((e: any, i: number) => `#${i + 1} input:\n${e.in}\noutput:\n${e.out}`).join("\n")}`,
    ].join("\n\n").slice(0, 20000);
    try {
      const out = (await geminiJson({
        apiKey: geminiKey.value(),
        systemInstruction: "You prepare competitive programming problems. Reply as JSON: {\"generator\": string, \"solution\": string, \"brute\": string, \"notes\": string}. " +
          "generator: a Python 3 program. It reads one line from stdin: an integer seed and a size word (small, medium or max). It calls random.seed(seed) and prints exactly one valid test input that follows the input format and constraints. " +
          "small means tiny values a brute force can handle (for example n up to 8). medium means moderate values. max means values at or near the upper constraints, including worst cases for slow solutions. Keep the printed input under 800 KB. " +
          "solution: a correct and efficient C++17 solution that reads stdin and writes stdout and fits the time limit. " +
          "brute: a simple, obviously correct Python 3 solution for small inputs only. " +
          "notes: one or two short sentences on edge cases to add by hand. Plain code only, no markdown fences.",
        parts: [{text}],
        maxOutputTokens: 8000,
      })) as Record<string, unknown>;
      const pick = (k: string) => (typeof out?.[k] === "string" ? String(out[k]).replace(/^```\w*\n?|```\s*$/g, "").slice(0, 60000) : "");
      const draft = {generator: pick("generator"), solution: pick("solution"), brute: pick("brute"), notes: pick("notes").slice(0, 600)};
      if (!draft.generator || !draft.solution) throw new Error("empty draft");
      return draft;
    } catch (err: any) {
      logger.error("contestTests draft failed", {error: err.message});
      throw new HttpsError("unavailable", "Couldn't draft right now. Try again in a moment.");
    }
  }

  if (action === "reword") {
    if (String(p.statement ?? "").trim().length < 20) throw new HttpsError("failed-precondition", "Write or import the statement first, then save.");
    requireAi("You can write this by hand.");
    await useDailyQuota(uid, "contestDraft", 20, "AI drafts");
    const text = [`Title: ${p.title ?? ""}`, `Statement:\n${p.statement ?? ""}`, `Input format:\n${p.input ?? ""}`, `Output format:\n${p.output ?? ""}`].join("\n\n").slice(0, 20000);
    try {
      const out = (await geminiJson({
        apiKey: geminiKey.value(),
        systemInstruction: "You disguise competitive programming problems so they can't be found by searching the original text. Reply as JSON: {\"title\": string, \"statement\": string}. " +
          "Write a new short title and rewrite only the story: new characters, names, objects and setting. The task must stay exactly the same: keep every variable name, symbol, formula, number, limit and the meaning of the input and output, so the existing input format, output format, examples and tests still fit. " +
          "Keep maths inside $...$ the same way. Use blank lines between paragraphs. If the statement has a part starting with **Note** that explains examples, keep it and rewrite its story words too. Simple English.",
        parts: [{text}],
        maxOutputTokens: 4000,
      })) as Record<string, unknown>;
      const title = typeof out?.title === "string" ? out.title.trim().slice(0, 100) : "";
      const statement = typeof out?.statement === "string" ? out.statement.trim().slice(0, 30000) : "";
      if (!title || statement.length < 20) throw new Error("empty reword");
      return {title, statement};
    } catch (err: any) {
      logger.error("contestTests reword failed", {error: err.message});
      throw new HttpsError("unavailable", "Couldn't reword right now. Try again in a moment.");
    }
  }

  throw new HttpsError("invalid-argument", "Unknown action.");
});
