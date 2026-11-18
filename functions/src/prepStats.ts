import {onCall, HttpsError, CallableRequest} from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import {getFirestore, FieldValue, Timestamp, DocumentSnapshot} from "firebase-admin/firestore";

const OPTS = {region: "asia-south1", memory: "256MiB" as const, timeoutSeconds: 60, maxInstances: 20};
const CAMPUS = "Campus (app users)";
const DAY = 86400000;

const db = () => getFirestore();
const istDay = (ms: number) => new Date(ms + 5.5 * 3600000).toISOString().slice(0, 10);

async function who(req: CallableRequest) {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const uid = req.auth.uid;
  const member = await db().collection("users").doc(uid).get();
  if (member.exists) {
    const u = member.data()!;
    return {uid, guest: false, college: CAMPUS, admin: u.role === "admin" || u.isAdmin === true, name: String(u.name ?? ""), email: String(u.email ?? req.auth.token.email ?? "")};
  }
  const g = req.auth.token.email_verified === true ? await db().collection("prepUsers").doc(uid).get() : null;
  if (!g?.exists) throw new HttpsError("permission-denied", "Finish signing up first.");
  return {uid, guest: true, college: String(g.get("college") ?? "").trim().slice(0, 80) || "Not given", admin: false, name: String(g.get("name") ?? ""), email: String(g.get("email") ?? req.auth.token.email ?? "")};
}

export const prepSeen = onCall(OPTS, async (req) => {
  const me = await who(req);
  const now = Date.now();
  const day = istDay(now);
  const ref = db().collection("prepSeen").doc(me.uid);
  const dailyRef = db().collection("prepDaily").doc(day);
  const fresh = await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists && snap.get("lastDay") === day) return false;
    const isNew = !snap.exists;
    tx.set(ref, {
      ...(isNew ? {first: Timestamp.fromMillis(now), firstDay: day} : {}),
      last: Timestamp.fromMillis(now), lastDay: day, guest: me.guest, college: me.college, days: FieldValue.increment(1),
      name: me.name.slice(0, 80), email: me.email.slice(0, 120),
    }, {merge: true});
    tx.set(dailyRef, {day, active: FieldValue.increment(1), ...(isNew ? {new: FieldValue.increment(1)} : {}), ...(me.guest ? {guests: FieldValue.increment(1)} : {})}, {merge: true});
    return true;
  });
  return {ok: true, fresh};
});

const count = async (q: FirebaseFirestore.Query) => (await q.count().get()).data().count;

export const prepStats = onCall(OPTS, async (req) => {
  const me = await who(req);
  if (!me.admin) throw new HttpsError("permission-denied", "Only an admin can see stats.");
  const period = [7, 30, 90].includes(Number(req.data?.days)) ? Number(req.data.days) : 30;
  const now = Date.now();
  const since = (d: number) => Timestamp.fromMillis(now - d * DAY);
  const seen = db().collection("prepSeen");
  const startDay = istDay(now - (period - 1) * DAY);

  try {
    const [total, guests, today, week, month, inPeriod, newInPeriod, signups, progress, mocks, entries, dailySnap, collegeSnap, subsSnap] = await Promise.all([
      count(seen),
      count(seen.where("guest", "==", true)),
      count(seen.where("lastDay", "==", istDay(now))),
      count(seen.where("last", ">=", since(7))),
      count(seen.where("last", ">=", since(30))),
      count(seen.where("last", ">=", since(period))),
      count(seen.where("first", ">=", since(period))),
      count(db().collection("prepUsers")),
      count(db().collection("prepProgress")),
      count(db().collection("prepMocks")),
      count(db().collectionGroup("entries")),
      db().collection("prepDaily").where("day", ">=", startDay).get(),
      seen.where("last", ">=", since(period)).select("college").limit(5000).get(),
      db().collection("subscriptions").where("entitledUntil", ">", Timestamp.fromMillis(now)).select("status", "plan").get(),
    ]);

    const byDay = new Map(dailySnap.docs.map((d) => [d.id, d.data()]));
    const daily = Array.from({length: period}, (_, i) => {
      const day = istDay(now - (period - 1 - i) * DAY);
      const x = byDay.get(day) ?? {};
      return {day, active: Number(x.active ?? 0), new: Number(x.new ?? 0), guests: Number(x.guests ?? 0)};
    });

    const colleges = new Map<string, number>();
    collegeSnap.docs.forEach((d) => {
      const c = String(d.get("college") ?? "Not given");
      colleges.set(c, (colleges.get(c) ?? 0) + 1);
    });
    const topColleges = [...colleges.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([name, users]) => ({name, users}));

    let plusActive = 0;
    let plusTrial = 0;
    let plusYearly = 0;
    subsSnap.docs.forEach((d) => {
      const s = String(d.get("status") ?? "");
      if (s === "trial") plusTrial++;
      else plusActive++;
      if (d.get("plan") === "yearly" && s !== "trial") plusYearly++;
    });

    return {
      period, total, guests, members: total - guests, today, week, month, inPeriod, newInPeriod,
      signups, progress, mocks, entries, daily, topColleges, colleges: colleges.size,
      plus: {active: plusActive, trial: plusTrial, yearly: plusYearly, monthly: plusActive - plusYearly},
      at: now,
    };
  } catch (err: any) {
    logger.error("prepStats failed", {error: err.message});
    throw new HttpsError("internal", "Couldn't load stats. Try again in a moment.");
  }
});

type Person = {uid: string; name: string; email: string; college: string; guest: boolean; first: number; last: number; days: number; plus: boolean};

const toPerson = (d: DocumentSnapshot): Person => ({
  uid: d.id, name: String(d.get("name") ?? ""), email: String(d.get("email") ?? ""), college: String(d.get("college") ?? ""),
  guest: d.get("guest") === true, first: d.get("first")?.toMillis?.() ?? 0, last: d.get("last")?.toMillis?.() ?? 0, days: Number(d.get("days") ?? 0), plus: false,
});

const PAGE = 50;

export const prepPeople = onCall(OPTS, async (req) => {
  const me = await who(req);
  if (!me.admin) throw new HttpsError("permission-denied", "Only an admin can see this.");
  const filter = ["all", "campus", "other", "plus"].includes(String(req.data?.filter)) ? String(req.data.filter) : "all";
  const q = String(req.data?.q ?? "").trim().toLowerCase().slice(0, 60);
  const after = typeof req.data?.after === "string" ? req.data.after.slice(0, 128) : "";
  const seen = db().collection("prepSeen");
  const now = Date.now();

  const subs = await db().collection("subscriptions").where("entitledUntil", ">", Timestamp.fromMillis(now)).select().get();
  const plusIds = new Set(subs.docs.map((d) => d.id));
  const mark = (list: Person[]) => list.map((p) => ({...p, plus: plusIds.has(p.uid)}));
  const match = (p: Person) => !q || p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q) || p.college.toLowerCase().includes(q);

  try {
    if (filter === "plus") {
      const ids = [...plusIds].slice(0, 500);
      const docs = ids.length ? await db().getAll(...ids.map((id) => seen.doc(id))) : [];
      const people = mark(docs.filter((d) => d.exists).map(toPerson)).filter(match).sort((a, b) => b.last - a.last);
      return {people, more: null, plusWithoutVisit: ids.length - docs.filter((d) => d.exists).length};
    }
    let base: FirebaseFirestore.Query = seen;
    if (filter === "campus") base = base.where("guest", "==", false);
    if (filter === "other") base = base.where("guest", "==", true);
    base = base.orderBy("last", "desc");

    if (q) {
      const snap = await base.limit(3000).get();
      const people = mark(snap.docs.map(toPerson)).filter(match).slice(0, 200);
      return {people, more: null};
    }
    if (after) {
      const cur = await seen.doc(after).get();
      if (cur.exists) base = base.startAfter(cur);
    }
    const snap = await base.limit(PAGE + 1).get();
    const docs = snap.docs.slice(0, PAGE);
    return {people: mark(docs.map(toPerson)), more: snap.docs.length > PAGE ? docs[docs.length - 1].id : null};
  } catch (err: any) {
    logger.error("prepPeople failed", {error: err.message});
    throw new HttpsError("internal", "Couldn't load people. Try again in a moment.");
  }
});
