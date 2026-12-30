import { doc, getDoc } from "firebase/firestore";
import { db } from "./firestore";

export type MealSlot = "lunch" ;

const MEAL_WINDOWS: { slot: MealSlot; startMinutes: number; endMinutes: number }[] = [

  { slot: "lunch", startMinutes: 12 * 60, endMinutes: 14 * 60 + 30 },

];

function currentMonthKey(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function currentTermKey(now: Date = new Date()): string {
  return now.getMonth() + 1 >= 7 ? `${now.getFullYear()}-odd` : `${now.getFullYear()}-even`;
}

export function termLabel(termKey: string): string {
  const [y, half] = termKey.split("-");
  return half === "odd" ? `Odd semester (Jul–Dec ${y})` : `Even semester (Jan–Jun ${y})`;
}

export function termEndLabel(termKey: string): string {
  const [y, half] = termKey.split("-");
  return half === "odd" ? `31 Dec ${y}` : `30 Jun ${y}`;
}

export function monthLabel(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(year, month - 1, 1);
  return date.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function monthEndLabel(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(year, month, 0).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function currentDateKey(now: Date = new Date()): string {
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

export type SubscriptionCheck = {
  active: boolean;
  name?: string;
  period?: string;
  validTill?: string;
};

export async function checkMySubscription(enrollmentNumber: string): Promise<SubscriptionCheck> {
  const term = currentTermKey();
  const month = currentMonthKey();
  const [termSnap, monthSnap] = await Promise.all([
    getDoc(doc(db, "messSubscriptions", `${enrollmentNumber}_${term}`)),
    getDoc(doc(db, "messSubscriptions", `${enrollmentNumber}_${month}`)),
  ]);
  const t = termSnap.exists() ? (termSnap.data() as { active: boolean; name: string }) : null;
  if (t?.active) return { active: true, name: t.name, period: termLabel(term), validTill: termEndLabel(term) };
  const m = monthSnap.exists() ? (monthSnap.data() as { active: boolean; name: string }) : null;
  if (m?.active) return { active: true, name: m.name, period: monthLabel(month), validTill: monthEndLabel(month) };
  return { active: false };
}

export type MealStatus = "scanned" | "missed" | "ongoing" | "upcoming";

export async function getTodaysMealStatus(
  enrollmentNumber: string,
): Promise<Record<MealSlot, MealStatus>> {
  const now = new Date();
  const dateKey = currentDateKey(now);
  const minutesOfDay = now.getHours() * 60 + now.getMinutes();

  const results = await Promise.all(
    MEAL_WINDOWS.map(async (w) => {
      const snap = await getDoc(doc(db, "messMealScans", `${enrollmentNumber}_${dateKey}_${w.slot}`));
      if (snap.exists()) return [w.slot, "scanned"] as const;
      if (minutesOfDay < w.startMinutes) return [w.slot, "upcoming"] as const;
      if (minutesOfDay <= w.endMinutes) return [w.slot, "ongoing"] as const;
      return [w.slot, "missed"] as const;
    }),
  );

  return Object.fromEntries(results) as Record<MealSlot, MealStatus>;
}
