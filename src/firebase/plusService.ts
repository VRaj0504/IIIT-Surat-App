import { doc, onSnapshot, Timestamp } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db } from "./firestore";
import { functions } from "./functionsClient";

export type PlusPlan = "monthly" | "yearly";

export type PlusSub = {
  plan: PlusPlan;
  status: string;
  entitledUntil: Date | null;
  cancelAtCycleEnd: boolean;
  trialUsed: boolean;
};

export const PLUS_ENABLED: boolean = true;
export const PREP_URL = "https://collegego-prep.web.app";
export const PREP_FEATURES: { icon: string; title: string; sub: string }[] = [
  { icon: "briefcase-outline", title: "Company Prep", sub: "Questions asked by each company, sorted by how often they come up" },
  { icon: "list-outline", title: "DSA sheet", sub: "Topic by topic, with progress rings and a streak" },
  { icon: "trophy-outline", title: "Contests", sub: "Timed contests run by faculty and clubs, with a live scoreboard" },
  { icon: "timer-outline", title: "Mock OA", sub: "A timed set of questions, like a real online assessment" },
  { icon: "document-text-outline", title: "Resume Check", sub: "Feedback on your resume for the role you want" },
];

const toDate = (v: unknown): Date | null => (v instanceof Timestamp ? v.toDate() : null);

export function subscribeToPlus(uid: string, cb: (s: PlusSub | null) => void) {
  return onSnapshot(
    doc(db, "subscriptions", uid),
    (snap) => {
      if (!snap.exists()) return cb(null);
      const d = snap.data();
      cb({
        plan: d.plan === "yearly" ? "yearly" : "monthly",
        status: String(d.status ?? ""),
        entitledUntil: toDate(d.entitledUntil),
        cancelAtCycleEnd: d.cancelAtCycleEnd === true,
        trialUsed: d.trialUsed === true,
      });
    },
    () => cb(null),
  );
}

export const isEntitled = (s: PlusSub | null) => !!s?.entitledUntil && s.entitledUntil.getTime() > Date.now();

export async function cancelPlus() {
  const call = httpsCallable<unknown, { ok: boolean; endsAtCycleEnd?: boolean }>(functions, "cancelPlusSubscription");
  return (await call({})).data;
}
