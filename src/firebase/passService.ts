import { httpsCallable } from "firebase/functions";
import { functions } from "./functionsClient";
import { readCached, writeCached } from "./liveCache";
import type { MealSlot } from "./messSubscriptionService";

/** `offset` is server time minus phone time, so a phone with the wrong clock still makes a valid code. */
export type PassKey = { key: string; offset: number };

const cacheKey = (uid: string) => `passkey:${uid}`;

export const cachedPassKey = (uid: string) => readCached<PassKey>(cacheKey(uid));

export async function fetchPassKey(uid: string): Promise<PassKey> {
  const sentAt = Date.now();
  const { data } = await httpsCallable<unknown, { key: string; now: number }>(functions, "passKey")({});
  const value = { key: data.key, offset: Math.round(data.now - (sentAt + Date.now()) / 2) };
  writeCached(cacheKey(uid), value);
  return value;
}

export type ScanMode = "meal" | "id";
export type ScannedStudent = { name: string; enrollmentNumber: string; photoUrl: string | null; branch: string | null; section: string | null };
export type ScanStatus = "valid" | "not_subscribed" | "already_used" | "outside_meal_hours" | "expired" | "invalid" | "old_code";
export type ScanResult = { status: ScanStatus; student?: ScannedStudent; mealSlot?: MealSlot };

export async function scanPass(code: string, mode: ScanMode): Promise<ScanResult> {
  return (await httpsCallable<{ code: string; mode: ScanMode }, ScanResult>(functions, "passScan")({ code, mode })).data;
}
