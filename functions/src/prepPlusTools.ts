import {onCall, HttpsError, CallableRequest} from "firebase-functions/v2/https";
import {defineSecret} from "firebase-functions/params";
import * as logger from "firebase-functions/logger";
import {getFirestore} from "firebase-admin/firestore";
import {geminiJson, requireAi} from "./gemini";
import {useDailyQuota} from "./quota";

const geminiKey = defineSecret("GEMINI_API_KEY");
const REGION = "asia-south1";

async function prepUser(req: CallableRequest): Promise<{uid: string; plus: boolean}> {
  if (!req.auth) throw new HttpsError("unauthenticated", "Log in first.");
  const uid = req.auth.uid;
  const db = getFirestore();
  const [member, sub, reviewer] = await Promise.all([
    db.collection("users").doc(uid).get(),
    db.collection("subscriptions").doc(uid).get(),
    db.collection("prepReviewers").doc(uid).get(),
  ]);
  if (!member.exists) {
    const guest = req.auth.token.email_verified === true ? await db.collection("prepUsers").doc(uid).get() : null;
    if (!guest?.exists) throw new HttpsError("permission-denied", "Finish signing up first.");
  }
  const until = sub.get("entitledUntil");
  const admin = member.get("role") === "admin" || member.get("isAdmin") === true;
  const plus = admin || reviewer.exists || (!!until && typeof until.toMillis === "function" && until.toMillis() > Date.now());
  return {uid, plus};
}

const HINT_LEVELS: Record<number, string> = {
  1: "Give a gentle nudge: which way to think about the problem or which observation matters. One or two sentences. Do not name the exact algorithm.",
  2: "Name the key idea or data structure and why it fits. Two to four sentences. No code.",
  3: "Give the solution steps as a short numbered outline in plain English, with time and space complexity. No code in any language.",
};

export const prepHint = onCall(
  {region: REGION, secrets: [geminiKey], memory: "256MiB", timeoutSeconds: 40, maxInstances: 10},
  async (req) => {
    const {uid, plus} = await prepUser(req);
    requireAi();
    const title = typeof req.data?.title === "string" ? req.data.title.trim().slice(0, 150) : "";
    const link = typeof req.data?.link === "string" ? req.data.link.trim().slice(0, 300) : "";
    const level = [1, 2, 3].includes(Number(req.data?.level)) ? Number(req.data.level) : 1;
    if (title.length < 2) throw new HttpsError("invalid-argument", "Which problem?");
    await useDailyQuota(uid, "prepHint", plus ? 40 : 3, "hints");
    try {
      const out = (await geminiJson({
        apiKey: geminiKey.value(),
        systemInstruction: "You are a patient DSA interview coach. The student is stuck on a coding problem and wants a hint, not the answer. " +
          "Never give full code. Reply as JSON: {\"hint\": string}. Use simple English.",
        parts: [{text: `Problem: ${title}${link ? `\nLink: ${link}` : ""}\n\nHint level ${level}: ${HINT_LEVELS[level]}`}],
        maxOutputTokens: 600,
      })) as {hint?: unknown};
      const hint = typeof out?.hint === "string" ? out.hint.trim().slice(0, 2000) : "";
      if (!hint) throw new Error("empty hint");
      return {hint, plus};
    } catch (err: any) {
      logger.error("prepHint failed", {error: err.message});
      throw new HttpsError("unavailable", "Couldn't get a hint right now. Try again in a moment.");
    }
  },
);

const ROLES: Record<string, string> = {
  sde: "software engineer (SDE) internships and new-grad roles",
  quant: "quant developer and quant research roles at trading firms",
  data: "data science and machine learning roles",
};

export const resumeCheck = onCall(
  {region: REGION, secrets: [geminiKey], memory: "512MiB", timeoutSeconds: 90, maxInstances: 5},
  async (req) => {
    const {uid, plus} = await prepUser(req);
    requireAi();
    if (!plus) throw new HttpsError("permission-denied", "Resume check is part of CollegeGo Plus.");
    const pdf = typeof req.data?.pdf === "string" ? req.data.pdf : "";
    if (!pdf || pdf.length > 4_000_000 || !/^[A-Za-z0-9+/=]+$/.test(pdf.slice(0, 200))) {
      throw new HttpsError("invalid-argument", "Upload a PDF under 3 MB.");
    }
    const role = ROLES[String(req.data?.role ?? "sde")] ?? ROLES.sde;
    await useDailyQuota(uid, "resumeCheck", 5, "resume checks");
    try {
      const out = (await geminiJson({
        apiKey: geminiKey.value(),
        systemInstruction: "You are an experienced tech recruiter reviewing a student's resume for campus placements in India. " +
          "Be specific and honest, refer to what is actually on the resume, and keep each point short. " +
          "Reply as JSON: {\"score\": number 0-100, \"summary\": string, \"strengths\": string[] (max 4), " +
          "\"fixes\": [{\"issue\": string, \"fix\": string}] (max 8, most important first), \"missingKeywords\": string[] (max 10)}.",
        parts: [
          {inline_data: {mime_type: "application/pdf", data: pdf}},
          {text: `Review this resume for ${role}. Score it like an applicant tracking system plus a human screener would.`},
        ],
        maxOutputTokens: 2000,
      })) as Record<string, unknown>;
      const arr = (v: unknown, n: number) => (Array.isArray(v) ? v : []).slice(0, n);
      return {
        score: Math.max(0, Math.min(100, Math.round(Number(out.score) || 0))),
        summary: String(out.summary ?? "").slice(0, 600),
        strengths: arr(out.strengths, 4).map((s) => String(s).slice(0, 300)),
        fixes: arr(out.fixes, 8).map((f: any) => ({issue: String(f?.issue ?? "").slice(0, 300), fix: String(f?.fix ?? "").slice(0, 400)})),
        missingKeywords: arr(out.missingKeywords, 10).map((s) => String(s).slice(0, 40)),
      };
    } catch (err: any) {
      logger.error("resumeCheck failed", {uid, error: err.message});
      throw new HttpsError("unavailable", "Couldn't read this resume. Make sure it's a text PDF (not a scanned photo) and try again.");
    }
  },
);
