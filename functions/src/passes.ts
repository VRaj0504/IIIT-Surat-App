import {randomBytes} from "crypto";
import {onCall, HttpsError, CallableRequest} from "firebase-functions/v2/https";
import {FieldValue, getFirestore} from "firebase-admin/firestore";
import {checkPass, mealKeys, parsePass} from "./passCode";
import {rateLimit} from "./rateLimit";

const OPTS = {region: "asia-south1", memory: "256MiB" as const, timeoutSeconds: 30, maxInstances: 20};
const db = () => getFirestore();

/** Gives the signed-in student the key behind their own pass QR. The app keeps it, so the pass works offline. */
export const passKey = onCall(OPTS, async (req) => {
  const uid = req.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
  const user = await db().collection("users").doc(uid).get();
  if (!user.exists) throw new HttpsError("permission-denied", "Finish setting up your profile first.");
  await rateLimit(`passKey:${uid}`, 60, 3600000);
  const ref = db().collection("passKeys").doc(uid);
  const key = await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const have = snap.get("key");
    if (typeof have === "string" && have) return have;
    const fresh = randomBytes(32).toString("hex");
    tx.set(ref, {key: fresh, createdAt: FieldValue.serverTimestamp()});
    return fresh;
  });
  return {key, now: Date.now()};
});

// Same rule as isStaff() in firestore.rules: an admin, or a teacher who is still on the faculty list.
async function requireStaff(req: CallableRequest): Promise<string> {
  const uid = req.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
  const me = await db().collection("users").doc(uid).get();
  if (me.get("role") === "admin" || me.get("isAdmin") === true) return uid;
  if (me.get("role") === "faculty") {
    const listed = await db().collection("allowlist").doc(String(me.get("email") ?? "").toLowerCase() || "-").get();
    if (listed.exists && listed.get("role") === "faculty") return uid;
  }
  throw new HttpsError("permission-denied", "Only staff can scan passes.");
}

/** Checks a scanned QR. mode "id" only says who it is; mode "meal" also uses up today's meal. */
export const passScan = onCall(OPTS, async (req) => {
  const staffUid = await requireStaff(req);
  const pass = parsePass(req.data?.code);
  if (!pass) {
    // The old QR was just the roll number, which anyone could copy.
    return {status: /^[A-Za-z]{2}\d{2}[A-Za-z]{2,6}\d{2,4}$/.test(String(req.data?.code ?? "").trim()) ? "old_code" : "invalid"};
  }
  const now = Date.now();
  const [keySnap, user] = await Promise.all([
    db().collection("passKeys").doc(pass.uid).get(),
    db().collection("users").doc(pass.uid).get(),
  ]);
  const key = keySnap.get("key");
  if (typeof key !== "string" || !key || !user.exists) return {status: "invalid"};
  const verdict = checkPass(pass, key, now);
  if (verdict !== "ok") return {status: verdict === "expired" ? "expired" : "invalid"};

  const reg = String(user.get("enrollmentNumber") ?? "");
  const student = {
    name: String(user.get("name") ?? ""), enrollmentNumber: reg, photoUrl: (user.get("photoUrl") as string | undefined) ?? null,
    branch: user.get("branch") ?? null, section: user.get("section") ?? null,
  };
  if (req.data?.mode === "id") return {status: "valid", student};
  if (!reg) return {status: "not_subscribed", student};

  const {slot, dateKey, term, month} = mealKeys(now);
  if (!slot) return {status: "outside_meal_hours", student};
  const subs = db().collection("messSubscriptions");
  const scanRef = db().collection("messMealScans").doc(`${reg}_${dateKey}_${slot}`);
  const status = await db().runTransaction(async (tx) => {
    const [t, m, used] = await Promise.all([tx.get(subs.doc(`${reg}_${term}`)), tx.get(subs.doc(`${reg}_${month}`)), tx.get(scanRef)]);
    const sub = t.get("active") === true ? t : m;
    if (sub.get("active") !== true) return "not_subscribed";
    if (used.exists) return "already_used";
    tx.set(scanRef, {
      enrollmentNumber: reg, name: String(sub.get("name") ?? student.name), mealSlot: slot, dateKey,
      scannedAt: FieldValue.serverTimestamp(), scannedBy: staffUid,
    });
    return "valid";
  });
  return {status, student, mealSlot: slot};
});
