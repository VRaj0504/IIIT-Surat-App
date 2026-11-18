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

export const PLUS_PRICES: Record<PlusPlan, { amount: number; label: string; per: string }> = {
  monthly: { amount: 49, label: "Monthly", per: "month" },
  yearly: { amount: 399, label: "Yearly", per: "year" },
};
export const FIRST_YEAR_PRICE = 199;
export function isFirstYear(admissionYear?: number | null) {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const intake = ist.getUTCMonth() >= 6 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
  return !!admissionYear && Number(admissionYear) === intake;
}
export const TRIAL_DAYS = 7;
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

export function subscribeToPlusAccess(uid: string, cb: (open: boolean) => void) {
  let all = false;
  let mine = false;
  const push = () => cb(all || mine);
  const u1 = onSnapshot(doc(db, "plusConfig", "main"), (s) => { all = s.exists() && s.get("enabled") === true; push(); }, () => {});
  const u2 = onSnapshot(doc(db, "plusAccess", uid), (s) => { mine = s.exists(); push(); }, () => {});
  return () => { u1(); u2(); };
}

export const isEntitled = (s: PlusSub | null) => !!s?.entitledUntil && s.entitledUntil.getTime() > Date.now();

export async function startPlusCheckout(plan: PlusPlan) {
  const call = httpsCallable<{ plan: PlusPlan }, { subscriptionId: string; keyId: string; trial: boolean }>(
    functions,
    "createPlusSubscription",
  );
  return (await call({ plan })).data;
}

export async function cancelPlus() {
  const call = httpsCallable<unknown, { ok: boolean; endsAtCycleEnd?: boolean }>(functions, "cancelPlusSubscription");
  return (await call({})).data;
}

let scriptLoading: Promise<void> | null = null;
export function loadRazorpay(): Promise<void> {
  const g = globalThis as any;
  if (g.Razorpay) return Promise.resolve();
  if (scriptLoading) return scriptLoading;
  scriptLoading = new Promise<void>((resolve, reject) => {
    const s = g.document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve();
    s.onerror = () => {
      scriptLoading = null;
      reject(new Error("Couldn't load the payment window. Check your connection."));
    };
    g.document.head.appendChild(s);
  });
  return scriptLoading;
}

export function openRazorpay(opts: {
  keyId: string;
  subscriptionId: string;
  name: string;
  email: string;
  onPaid: () => void;
  onDismiss: () => void;
}) {
  const g = globalThis as any;
  const rzp = new g.Razorpay({
    key: opts.keyId,
    subscription_id: opts.subscriptionId,
    name: "CollegeGo Plus",
    description: "Campus app subscription",
    prefill: { name: opts.name, email: opts.email },
    theme: { color: "#4F46E5" },
    handler: () => opts.onPaid(),
    modal: { ondismiss: () => opts.onDismiss() },
  });
  rzp.open();
}
