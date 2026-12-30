import {createHmac, timingSafeEqual} from "crypto";

// The QR on the Thali Pass and Digital ID: "CG1.<uid>.<step>.<code>".
// `code` comes from a secret key that belongs to one student, and changes every STEP_SECONDS.
// src/utils/passCode.ts in the app makes the same code. Keep the two files in step.
export const STEP_SECONDS = 30;
// One step either side allows for a slightly wrong phone clock and the time it takes to scan.
const DRIFT_STEPS = 1;

export type ParsedPass = {uid: string; step: number; code: string};

export const stepAt = (ms: number) => Math.floor(ms / 1000 / STEP_SECONDS);

export const passCodeFor = (key: string, uid: string, step: number) =>
  createHmac("sha256", key).update(`${uid}.${step}`).digest("hex").slice(0, 16);

export function parsePass(raw: unknown): ParsedPass | null {
  const m = /^CG1\.([A-Za-z0-9_-]{6,128})\.(\d{1,12})\.([0-9a-f]{16})$/.exec(String(raw ?? "").trim());
  return m ? {uid: m[1], step: Number(m[2]), code: m[3]} : null;
}

export function checkPass(p: ParsedPass, key: string, nowMs: number): "ok" | "expired" | "bad" {
  if (!timingSafeEqual(Buffer.from(passCodeFor(key, p.uid, p.step)), Buffer.from(p.code))) return "bad";
  return Math.abs(stepAt(nowMs) - p.step) <= DRIFT_STEPS ? "ok" : "expired";
}

const IST_MS = 5.5 * 3600000;
const LUNCH = {slot: "lunch", start: 12 * 60, end: 14 * 60 + 30};

/** Meal slot and document keys for this moment in India. Same ids as src/firebase/messSubscriptionService.ts. */
export function mealKeys(nowMs: number) {
  const d = new Date(nowMs + IST_MS);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  return {
    slot: mins >= LUNCH.start && mins <= LUNCH.end ? LUNCH.slot : null,
    dateKey: `${y}-${m}-${d.getUTCDate()}`,
    term: m >= 7 ? `${y}-odd` : `${y}-even`,
    month: `${y}-${String(m).padStart(2, "0")}`,
  };
}
