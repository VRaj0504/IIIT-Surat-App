import {onCall, HttpsError} from "firebase-functions/v2/https";
import {defineSecret} from "firebase-functions/params";
import * as logger from "firebase-functions/logger";
import {getFirestore} from "firebase-admin/firestore";
import {geminiChat, GeminiTurn, requireAi} from "./gemini";
import {useDailyQuota} from "./quota";

const geminiKey = defineSecret("GEMINI_API_KEY");

type Req = {
  lab?: unknown;
  stage?: unknown;
  open?: unknown;
  files?: unknown;
  messages?: unknown;
};

const STAGES: Record<string, string> = {
  bugs: "fixing the reported bugs",
  feature: "building the new feature from the written spec",
  optimise: "making the slow code fast without changing results",
};
const MAX_FILES_CHARS = 90000;
const MAX_MSG_CHARS = 4000;

const SYSTEM = [
  "You are the AI coding assistant in a practice version of a 60-minute \"Code Comprehension\" interview round.",
  "The candidate has an unfamiliar multi-file Python codebase and works in three stages: fix bugs, build a feature, then optimise.",
  "Act like a capable pair programmer: explain code, trace behaviour, point at suspicious lines with file and line context, discuss approaches and complexity, and write code when asked.",
  "Be accurate. Base every claim on the files you are given; quote the exact lines you mean. If unsure, say so.",
  "Keep answers short and direct, use plain sentences and fenced ```python code blocks for code. Do not repeat the whole file.",
  "You cannot see or run the hidden tests. Never claim to know test contents.",
].join(" ");

function cleanFiles(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") throw new HttpsError("invalid-argument", "Missing files.");
  const out: Record<string, string> = {};
  let total = 0;
  for (const [path, text] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof text !== "string" || !/^[\w./-]{1,80}$/.test(path) || path.startsWith("tests/")) continue;
    total += text.length;
    if (total > MAX_FILES_CHARS) throw new HttpsError("invalid-argument", "The code is too large to send.");
    out[path] = text;
  }
  if (!Object.keys(out).length) throw new HttpsError("invalid-argument", "Missing files.");
  return out;
}

function cleanMessages(raw: unknown): GeminiTurn[] {
  if (!Array.isArray(raw)) throw new HttpsError("invalid-argument", "Missing messages.");
  const turns = raw.slice(-12).map((m) => {
    const role = m?.role === "model" ? "model" : "user";
    const text = typeof m?.text === "string" ? m.text.slice(0, MAX_MSG_CHARS) : "";
    return {role, text} as GeminiTurn;
  }).filter((t) => t.text.trim());
  while (turns.length && turns[0].role !== "user") turns.shift();
  if (!turns.length || turns[turns.length - 1].role !== "user") throw new HttpsError("invalid-argument", "Ask a question first.");
  return turns;
}

export const prepAssistant = onCall<Req, Promise<{reply: string}>>(
  {region: "asia-south1", secrets: [geminiKey], memory: "256MiB", timeoutSeconds: 60, maxInstances: 10},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Sign in to use the assistant.");
    requireAi("You can still practise the round without the assistant.");
    const uid = request.auth.uid;
    const user = await getFirestore().collection("users").doc(uid).get();
    const guest = user.exists || request.auth.token.email_verified !== true ? null : await getFirestore().collection("prepUsers").doc(uid).get();
    if (!user.exists && !guest?.exists) throw new HttpsError("permission-denied", "Finish signing up to use the assistant.");

    const {lab, stage, open} = request.data ?? {};
    if (typeof lab !== "string" || !/^[\w-]{3,40}$/.test(lab)) throw new HttpsError("invalid-argument", "Unknown round.");
    const stageText = typeof stage === "string" && STAGES[stage] ? STAGES[stage] : STAGES.bugs;
    const openFile = typeof open === "string" ? open.slice(0, 80) : "";
    const files = cleanFiles(request.data?.files);
    const turns = cleanMessages(request.data?.messages);

    await useDailyQuota(uid, "prepAssistant", 80, "questions");

    const codebase = Object.entries(files).map(([p, t]) => {
      const numbered = t.split("\n").map((l, i) => `${String(i + 1).padStart(3, " ")}| ${l}`).join("\n");
      return `=== ${p} ===\n${numbered}`;
    }).join("\n\n");
    const context = `The candidate is currently ${stageText}. The file open in their editor is ${openFile || "unknown"}.\n\nCurrent codebase (with the candidate's edits, line numbers added):\n\n${codebase}`;
    const first = turns[0];
    const withContext: GeminiTurn[] = [{role: "user", text: `${context}\n\n---\n\n${first.text}`}, ...turns.slice(1)];

    try {
      const reply = await geminiChat({apiKey: geminiKey.value(), turns: withContext, systemInstruction: SYSTEM, maxOutputTokens: 2048});
      logger.info("prepAssistant ok", {uid, lab, turns: turns.length});
      return {reply: reply.slice(0, 12000)};
    } catch (err: any) {
      logger.error("prepAssistant failed", {error: err.message});
      throw new HttpsError("unavailable", "The assistant is busy. Try again in a moment.");
    }
  },
);
