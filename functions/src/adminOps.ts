import {onCall, HttpsError, CallableRequest} from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import {getFirestore, FieldValue, Timestamp, DocumentData} from "firebase-admin/firestore";
import {getAuth, UserRecord} from "firebase-admin/auth";
import {curriculumDocs, judge, normCode} from "./curriculumScheme";

const OPTS = {region: "asia-south1", memory: "512MiB" as const, timeoutSeconds: 300, maxInstances: 10};
const DOMAIN = "@iiitsurat.ac.in";
const BRANCHES = ["CSE", "ECE", "MNC"];

export const APP_FEATURES = [
  "attendance", "marks", "exams", "resources", "curriculum", "calendar", "rooms", "mess", "idcard", "notices",
  "announcements", "clubs", "placements", "directory", "meetings", "leave", "excusal", "complaints", "counselling",
  "sos", "prep", "planners",
];
export const PORTAL_FEATURES = [
  "resources", "notices", "announcements", "myTimetable", "roster", "attendance", "exams", "quizzes", "examNotices",
  "marks", "grades", "examResults", "examStatus", "cgpa", "sos", "medicalLeaves", "complaints", "timetable", "holidays",
  "roomCleanup", "classChanges", "curriculum", "messSubscribers",
];
const ROLE_KEYS = ["admin", "examCell", "leadership", "complaints", "sosResponders", "organiser", "prepReviewer", "timetableEditor"] as const;
type RoleKey = typeof ROLE_KEYS[number];
const LIST_ROLES: Record<string, {doc: string; field: string}> = {
  examCell: {doc: "exams", field: "examCellEmails"},
  leadership: {doc: "leadership", field: "emails"},
  complaints: {doc: "complaints", field: "committeeEmails"},
  sosResponders: {doc: "sos", field: "responderEmails"},
};

const db = () => getFirestore();
const istDay = (ms: number) => new Date(ms + 5.5 * 3600000).toISOString().slice(0, 10);
const str = (v: unknown, max = 120) => String(v ?? "").trim().slice(0, max);
const mail = (v: unknown) => str(v, 160).toLowerCase();
const isMail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const ms = (v: unknown): number | null => {
  if (v instanceof Timestamp) return v.toMillis();
  if (v && typeof (v as {toMillis?: unknown}).toMillis === "function") return (v as Timestamp).toMillis();
  return null;
};
const cleanInitials = (v: unknown) => str(v, 12).toUpperCase().replace(/[^A-Z0-9. ]/g, "").replace(/\s+/g, " ").trim();
const looseInitials = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

type Me = {uid: string; email: string; name: string; owner: boolean};

async function caller(req: CallableRequest): Promise<Me> {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const [u, owner] = await Promise.all([
    db().collection("users").doc(req.auth.uid).get(),
    db().collection("adminMeta").doc("owner").get(),
  ]);
  const d = u.data() ?? {};
  if (!(d.role === "admin" || d.isAdmin === true)) throw new HttpsError("permission-denied", "Admins only.");
  const email = mail(d.email ?? req.auth.token.email);
  return {uid: req.auth.uid, email, name: str(d.name) || email, owner: !!email && mail(owner.get("email")) === email};
}

async function log(me: Me, op: string, target: string, detail: Record<string, unknown> = {}) {
  await db().collection("adminLog").add({at: FieldValue.serverTimestamp(), by: me.uid, byEmail: me.email, byName: me.name, op, target: target.slice(0, 160), detail});
}

async function userByEmail(email: string) {
  const q = await db().collection("users").where("email", "==", email).limit(1).get();
  return q.empty ? null : q.docs[0];
}

async function authByEmail(email: string): Promise<UserRecord | null> {
  try {
    return await getAuth().getUserByEmail(email);
  } catch {
    return null;
  }
}

async function count(q: FirebaseFirestore.Query): Promise<number | null> {
  try {
    return (await q.count().get()).data().count;
  } catch (e) {
    logger.warn("count failed", e);
    return null;
  }
}

async function overview() {
  const now = Date.now();
  const today = istDay(now);
  const yesterday = istDay(now - 86400000);
  const [students, faculty, admins, complaints, sos, plus, usage, owner, feats, recent] = await Promise.all([
    count(db().collection("users").where("role", "==", "student")),
    count(db().collection("allowlist").where("role", "==", "faculty")),
    count(db().collection("users").where("isAdmin", "==", true)),
    count(db().collection("complaints").where("status", "==", "pending")),
    count(db().collection("sosAlerts").where("status", "in", ["open", "acknowledged"])),
    count(db().collection("subscriptions").where("entitledUntil", ">", Timestamp.fromMillis(now))),
    db().getAll(db().collection("usageDaily").doc(today), db().collection("usageDaily").doc(yesterday)),
    db().collection("adminMeta").doc("owner").get(),
    db().collection("config").doc("features").get(),
    db().collection("adminLog").orderBy("at", "desc").limit(8).get(),
  ]);
  const f = feats.data() ?? {};
  const offApp = Object.values((f.app ?? {}) as Record<string, boolean>).filter((v) => v === false).length;
  const offPortal = Object.values((f.portal ?? {}) as Record<string, boolean>).filter((v) => v === false).length;
  return {
    students, faculty, admins, openComplaints: complaints, activeSos: sos, plusActive: plus,
    opensToday: Number(usage[0].get("opens") ?? 0), opensYesterday: Number(usage[1].get("opens") ?? 0),
    ownerSet: owner.exists, featuresOff: offApp + offPortal, bannerOn: f.banner?.on === true,
    recent: recent.docs.map(logRow),
  };
}

function logRow(d: FirebaseFirestore.QueryDocumentSnapshot) {
  const x = d.data();
  return {id: d.id, at: ms(x.at), byEmail: str(x.byEmail, 160), byName: str(x.byName), op: str(x.op, 40), target: str(x.target, 160), detail: x.detail ?? {}};
}

type Legend = {map: Record<string, string>; by: Record<string, string>};

async function readLegend(tx?: FirebaseFirestore.Transaction): Promise<Legend> {
  const ref = db().collection("config").doc("facultyLegend");
  const s = tx ? await tx.get(ref) : await ref.get();
  return {map: {...(s.get("map") ?? {})}, by: {...(s.get("by") ?? {})}};
}

function writeLegend(tx: FirebaseFirestore.Transaction, l: Legend) {
  tx.set(db().collection("config").doc("facultyLegend"), {map: l.map, by: l.by, updatedAt: FieldValue.serverTimestamp()});
}

function findKey(l: Legend, initials: string): string | null {
  const exact = Object.keys(l.map).find((k) => k.trim().toUpperCase() === initials);
  if (exact) return exact;
  return Object.keys(l.map).find((k) => looseInitials(k) === looseInitials(initials)) ?? null;
}

async function teachers() {
  const [allow, legend] = await Promise.all([
    db().collection("allowlist").where("role", "==", "faculty").get(),
    readLegend(),
  ]);
  const emails = allow.docs.map((d) => d.id.toLowerCase());
  const accounts = new Map<string, UserRecord>();
  for (let i = 0; i < emails.length; i += 100) {
    const res = await getAuth().getUsers(emails.slice(i, i + 100).map((email) => ({email})));
    res.users.forEach((u) => u.email && accounts.set(u.email.toLowerCase(), u));
  }
  const list = allow.docs.map((d) => {
    const x = d.data();
    const email = d.id.toLowerCase();
    const a = accounts.get(email);
    const signIn = a?.metadata.lastSignInTime ? Date.parse(a.metadata.lastSignInTime) : null;
    const active = a?.metadata.lastRefreshTime ? Date.parse(a.metadata.lastRefreshTime) : signIn;
    const initials = str(x.initials, 12) || (Object.entries(legend.by).find(([, e]) => e === email)?.[0] ?? "");
    return {
      email, name: str(x.name) || a?.displayName || "", department: str(x.department, 60), initials,
      nonTeaching: x.nonTeaching === true, canEditTimetables: x.canEditTimetables === true, hideFromDirectory: x.hideFromDirectory === true,
      hasAccount: !!a, lastActive: active, created: a?.metadata.creationTime ? Date.parse(a.metadata.creationTime) : null,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const entries = Object.entries(legend.map).map(([initials, name]) => ({initials, name: String(name).trim(), email: legend.by[initials] ?? ""}))
    .sort((a, b) => a.name.localeCompare(b.name));
  const departments = Array.from(new Set(["CSE", "ECE", "MNC", "Science and Humanities", "Administration", ...list.map((t) => t.department).filter(Boolean)])).sort();
  return {teachers: list, legend: entries, departments};
}

async function teacherSave(me: Me, data: Record<string, unknown>) {
  const email = mail(data.email);
  const name = str(data.name, 80);
  const department = str(data.department, 60);
  const initials = cleanInitials(data.initials);
  const isNew = data.isNew === true;
  if (!email.endsWith(DOMAIN) || !isMail(email)) throw new HttpsError("invalid-argument", `Use an institute email (${DOMAIN}).`);
  if (!name) throw new HttpsError("invalid-argument", "Enter the teacher's name.");
  const flags = {
    nonTeaching: data.nonTeaching === true,
    canEditTimetables: data.canEditTimetables === true && data.nonTeaching !== true,
    hideFromDirectory: data.hideFromDirectory === true,
  };
  const ref = db().collection("allowlist").doc(email);
  await db().runTransaction(async (tx) => {
    const [cur, legend] = await Promise.all([tx.get(ref), readLegend(tx)]);
    if (isNew && cur.exists && cur.get("role") === "faculty") throw new HttpsError("already-exists", `${email} is already on the teacher list.`);
    for (const [k, e] of Object.entries(legend.by)) {
      if (e === email) delete legend.by[k];
    }
    if (initials) {
      const key = findKey(legend, initials);
      if (key && legend.by[key] && legend.by[key] !== email) {
        throw new HttpsError("already-exists", `${initials} is already used by ${legend.map[key]} (${legend.by[key]}).`);
      }
      if (key && key !== initials) delete legend.map[key];
      legend.map[initials] = name;
      legend.by[initials] = email;
    }
    for (const [k, n] of Object.entries(legend.map)) {
      if (k !== initials && !legend.by[k] && cur.get("initials") === k && n) delete legend.map[k];
    }
    tx.set(ref, {role: "faculty", name, ...(department ? {department} : {department: FieldValue.delete()}), initials: initials || FieldValue.delete(), ...flags, updatedAt: FieldValue.serverTimestamp()}, {merge: true});
    writeLegend(tx, legend);
  });
  const u = await userByEmail(email);
  if (u) await u.ref.update({facultyInitials: initials || FieldValue.delete(), hideFromDirectory: flags.hideFromDirectory, ...(u.get("role") === "faculty" ? {name} : {})});
  await log(me, isNew ? "teacher.add" : "teacher.edit", email, {name, department, initials, ...flags});
  return {ok: true};
}

async function teacherRemove(me: Me, data: Record<string, unknown>) {
  const email = mail(data.email);
  if (!email) throw new HttpsError("invalid-argument", "Missing email.");
  await db().runTransaction(async (tx) => {
    const legend = await readLegend(tx);
    for (const [k, e] of Object.entries(legend.by)) if (e === email) delete legend.by[k];
    writeLegend(tx, legend);
    tx.delete(db().collection("allowlist").doc(email));
  });
  const users = await db().collection("users").where("email", "==", email).get();
  for (const d of users.docs) {
    if (d.get("role") !== "faculty") continue;
    await db().recursiveDelete(d.ref);
    await getAuth().revokeRefreshTokens(d.id).catch(() => undefined);
  }
  await log(me, "teacher.remove", email);
  return {ok: true};
}

async function legendSave(me: Me, data: Record<string, unknown>) {
  const initials = cleanInitials(data.initials);
  const old = cleanInitials(data.oldInitials);
  const name = str(data.name, 80);
  if (!initials || !name) throw new HttpsError("invalid-argument", "Enter both the initials and the name.");
  await db().runTransaction(async (tx) => {
    const legend = await readLegend(tx);
    const oldKey = old ? findKey(legend, old) : null;
    if (oldKey && legend.by[oldKey]) throw new HttpsError("failed-precondition", "This one belongs to a teacher account. Edit it from the teacher list.");
    const key = findKey(legend, initials);
    if (key && key !== oldKey) throw new HttpsError("already-exists", `${initials} is already used by ${legend.map[key]}.`);
    if (oldKey) delete legend.map[oldKey];
    legend.map[initials] = name;
    writeLegend(tx, legend);
  });
  await log(me, old ? "initials.edit" : "initials.add", initials, {name});
  return {ok: true};
}

async function legendRemove(me: Me, data: Record<string, unknown>) {
  const initials = cleanInitials(data.initials);
  await db().runTransaction(async (tx) => {
    const legend = await readLegend(tx);
    const key = findKey(legend, initials);
    if (!key) return;
    if (legend.by[key]) throw new HttpsError("failed-precondition", "This one belongs to a teacher account. Edit it from the teacher list.");
    delete legend.map[key];
    writeLegend(tx, legend);
  });
  await log(me, "initials.remove", initials);
  return {ok: true};
}

type RosterRow = {regNo: string; name: string; branch: string; section: string; admissionYear: number | null};
let rosterCache: {at: number; rows: RosterRow[]} | null = null;

async function roster(fresh = false): Promise<RosterRow[]> {
  if (!fresh && rosterCache && Date.now() - rosterCache.at < 5 * 60000) return rosterCache.rows;
  const snap = await db().collection("roster").select("name", "branch", "section", "admissionYear").get();
  const rows = snap.docs.map((d) => ({regNo: d.id, name: str(d.get("name"), 100), branch: str(d.get("branch"), 10), section: str(d.get("section"), 20), admissionYear: Number(d.get("admissionYear")) || null}));
  rosterCache = {at: Date.now(), rows};
  return rows;
}

async function studentSearch(data: Record<string, unknown>) {
  const q = str(data.q, 60).toLowerCase();
  const branch = str(data.branch, 10);
  const year = Number(data.year) || null;
  const rows = await roster();
  const hits = rows.filter((r) =>
    (!branch || r.branch === branch) && (!year || r.admissionYear === year) &&
    (!q || r.regNo.toLowerCase().includes(q) || r.name.toLowerCase().includes(q)),
  ).sort((a, b) => a.regNo.localeCompare(b.regNo));
  const sections: Record<string, string[]> = {};
  const years = new Set<number>();
  rows.forEach((r) => {
    if (r.admissionYear) years.add(r.admissionYear);
    if (!r.branch || !r.section) return;
    const list = (sections[r.branch] ??= []);
    if (!list.includes(r.section)) list.push(r.section);
  });
  Object.values(sections).forEach((l) => l.sort());
  return {total: hits.length, rows: hits.slice(0, 60), sections, branches: BRANCHES, years: Array.from(years).sort((a, b) => b - a)};
}

async function studentGet(data: Record<string, unknown>) {
  const regNo = str(data.regNo, 30).toUpperCase();
  const [r, claim] = await Promise.all([db().collection("roster").doc(regNo).get(), db().collection("enrollmentClaims").doc(regNo).get()]);
  if (!r.exists) throw new HttpsError("not-found", `${regNo} is not on the roster.`);
  const uid = str(claim.get("uid"), 128);
  let account: Record<string, unknown> | null = null;
  if (uid) {
    const [u, a, plus, sub] = await Promise.all([
      db().collection("users").doc(uid).get(),
      getAuth().getUser(uid).catch(() => null),
      db().collection("plusAccess").doc(uid).get(),
      db().collection("subscriptions").doc(uid).get(),
    ]);
    const ud: DocumentData = u.data() ?? {};
    const until = ms(sub.get("entitledUntil"));
    account = {
      uid, profile: u.exists, name: str(ud.name), email: str(ud.email ?? a?.email, 160), phone: str(ud.phone, 20),
      branch: str(ud.branch, 10), section: str(ud.section, 20),
      lastActive: a?.metadata.lastRefreshTime ? Date.parse(a.metadata.lastRefreshTime) : a?.metadata.lastSignInTime ? Date.parse(a.metadata.lastSignInTime) : null,
      created: a?.metadata.creationTime ? Date.parse(a.metadata.creationTime) : null,
      disabled: a?.disabled === true,
      plusTester: plus.exists, plusUntil: until && until > Date.now() ? until : null, plusPlan: str(sub.get("plan"), 30),
    };
  }
  const x = r.data() ?? {};
  return {regNo, name: str(x.name, 100), branch: str(x.branch, 10), section: str(x.section, 20), admissionYear: Number(x.admissionYear) || null, specialization: str(x.specialization, 80), email: str(x.email, 160), account};
}

async function studentUpdate(me: Me, data: Record<string, unknown>) {
  const regNo = str(data.regNo, 30).toUpperCase();
  const branch = str(data.branch, 10);
  const section = str(data.section, 20);
  if (!BRANCHES.includes(branch)) throw new HttpsError("invalid-argument", "Pick a branch.");
  if (!section) throw new HttpsError("invalid-argument", "Pick a section.");
  const ref = db().collection("roster").doc(regNo);
  const r = await ref.get();
  if (!r.exists) throw new HttpsError("not-found", `${regNo} is not on the roster.`);
  await ref.update({branch, section});
  const claim = await db().collection("enrollmentClaims").doc(regNo).get();
  const uid = str(claim.get("uid"), 128);
  if (uid) {
    const u = db().collection("users").doc(uid);
    if ((await u.get()).exists) await u.update({branch, section});
  }
  rosterCache = null;
  await log(me, "student.edit", regNo, {from: {branch: r.get("branch"), section: r.get("section")}, to: {branch, section}});
  return {ok: true};
}

async function studentFree(me: Me, data: Record<string, unknown>) {
  const regNo = str(data.regNo, 30).toUpperCase();
  const ref = db().collection("enrollmentClaims").doc(regNo);
  const claim = await ref.get();
  if (!claim.exists) return {ok: true};
  const uid = str(claim.get("uid"), 128);
  let email = "";
  if (uid) {
    const u = db().collection("users").doc(uid);
    const us = await u.get();
    email = str(us.get("email"), 160);
    if (us.exists && str(us.get("enrollmentNumber"), 30).toUpperCase() === regNo && us.get("role") === "student") await u.delete();
    await getAuth().revokeRefreshTokens(uid).catch(() => undefined);
  }
  await ref.delete();
  await log(me, "student.free", regNo, {uid, email});
  return {ok: true};
}

async function plusSet(me: Me, data: Record<string, unknown>) {
  const uid = str(data.uid, 128);
  if (!uid) throw new HttpsError("invalid-argument", "Missing account.");
  const a = await getAuth().getUser(uid).catch(() => null);
  if (!a) throw new HttpsError("not-found", "No account found.");
  const ref = db().collection("plusAccess").doc(uid);
  if (data.on === true) await ref.set({email: a.email ?? "", grantedAt: FieldValue.serverTimestamp(), by: me.email});
  else await ref.delete();
  await log(me, data.on === true ? "plus.grant" : "plus.revoke", a.email ?? uid);
  return {ok: true};
}

async function roles() {
  const [admins, roleAdmins, cfg, organisers, reviewers, editors, owner] = await Promise.all([
    db().collection("users").where("isAdmin", "==", true).get(),
    db().collection("users").where("role", "==", "admin").get(),
    db().getAll(...Object.values(LIST_ROLES).map((r) => db().collection("config").doc(r.doc))),
    db().collection("organisers").get(),
    db().collection("prepReviewers").get(),
    db().collection("allowlist").where("canEditTimetables", "==", true).get(),
    db().collection("adminMeta").doc("owner").get(),
  ]);
  const ownerEmail = mail(owner.get("email"));
  const seen = new Set<string>();
  const adminList = [...admins.docs, ...roleAdmins.docs].filter((d) => !seen.has(d.id) && seen.add(d.id)).map((d) => {
    const email = mail(d.get("email"));
    return {email, name: str(d.get("name")), owner: email === ownerEmail};
  });
  const out: Record<string, {email: string; name: string; owner?: boolean}[]> = {admin: adminList};
  Object.keys(LIST_ROLES).forEach((k, i) => {
    out[k] = ((cfg[i].get(LIST_ROLES[k].field) ?? []) as string[]).map((e) => ({email: mail(e), name: ""}));
  });
  out.organiser = organisers.docs.map((d) => ({email: mail(d.get("email")), name: str(d.get("name"))}));
  out.prepReviewer = reviewers.docs.map((d) => ({email: mail(d.get("email")), name: ""}));
  out.timetableEditor = editors.docs.map((d) => ({email: d.id.toLowerCase(), name: str(d.get("name"))}));
  const names = new Map<string, string>();
  const missing = Array.from(new Set(Object.values(out).flat().filter((p) => !p.name && p.email).map((p) => p.email)));
  for (let i = 0; i < missing.length; i += 30) {
    const q = await db().collection("users").where("email", "in", missing.slice(i, i + 30)).select("name", "email").get();
    q.docs.forEach((d) => names.set(mail(d.get("email")), str(d.get("name"))));
  }
  Object.values(out).forEach((l) => l.forEach((p) => {
    if (!p.name) p.name = names.get(p.email) ?? "";
  }));
  return {roles: out, ownerEmail};
}

async function roleSet(me: Me, data: Record<string, unknown>) {
  const role = str(data.role, 30) as RoleKey;
  const email = mail(data.email);
  const on = data.on === true;
  if (!ROLE_KEYS.includes(role)) throw new HttpsError("invalid-argument", "Unknown role.");
  if (!isMail(email)) throw new HttpsError("invalid-argument", "Enter a valid email.");
  if (role === "admin") {
    if (!me.owner) throw new HttpsError("permission-denied", "Only the owner can add or remove admins.");
    const u = await userByEmail(email);
    if (!u) throw new HttpsError("not-found", `${email} hasn't signed in yet. Ask them to sign in to the portal once, then try again.`);
    if (!on && email === me.email) throw new HttpsError("failed-precondition", "You can't remove yourself.");
    if (on && u.get("role") === "student") throw new HttpsError("failed-precondition", "That's a student account. Use a staff or separate account for admin.");
    await u.ref.update({isAdmin: on});
    await getAuth().revokeRefreshTokens(u.id).catch(() => undefined);
  } else if (LIST_ROLES[role]) {
    const r = LIST_ROLES[role];
    if (on && !email.endsWith(DOMAIN)) throw new HttpsError("invalid-argument", `Use an institute email (${DOMAIN}).`);
    await db().collection("config").doc(r.doc).set({[r.field]: on ? FieldValue.arrayUnion(email) : FieldValue.arrayRemove(email), updatedAt: FieldValue.serverTimestamp()}, {merge: true});
  } else if (role === "organiser") {
    const u = await userByEmail(email);
    if (!u) throw new HttpsError("not-found", `${email} hasn't signed in yet.`);
    const ref = db().collection("organisers").doc(u.id);
    if (on) await ref.set({name: str(u.get("name")) || email, email, kind: "faculty", club: null, addedBy: me.uid, addedAt: FieldValue.serverTimestamp()});
    else await ref.delete();
  } else if (role === "prepReviewer") {
    const a = await authByEmail(email);
    if (!a) throw new HttpsError("not-found", `${email} hasn't signed in yet.`);
    const ref = db().collection("prepReviewers").doc(a.uid);
    if (on) await ref.set({email, grantedAt: FieldValue.serverTimestamp()});
    else await ref.delete();
  } else if (role === "timetableEditor") {
    const ref = db().collection("allowlist").doc(email);
    const s = await ref.get();
    if (!s.exists || s.get("role") !== "faculty") throw new HttpsError("not-found", `${email} is not on the teacher list. Add them as a teacher first.`);
    if (on && s.get("nonTeaching") === true) throw new HttpsError("failed-precondition", "This account is non-teaching. Turn that off first in Teachers.");
    await ref.update({canEditTimetables: on});
  }
  await log(me, `role.${on ? "add" : "remove"}`, email, {role});
  return {ok: true};
}

async function featuresGet() {
  const s = await db().collection("config").doc("features").get();
  const x = s.data() ?? {};
  return {app: x.app ?? {}, portal: x.portal ?? {}, banner: x.banner ?? {on: false, text: "", tone: "info", where: "both"}, updatedAt: ms(x.updatedAt), updatedBy: str(x.updatedBy, 160)};
}

async function featuresSet(me: Me, data: Record<string, unknown>) {
  const pick = (src: unknown, keys: string[]) => {
    const out: Record<string, boolean> = {};
    const o = (src ?? {}) as Record<string, unknown>;
    keys.forEach((k) => {
      if (o[k] === false) out[k] = false;
    });
    return out;
  };
  const b = (data.banner ?? {}) as Record<string, unknown>;
  const banner = {
    on: b.on === true && !!str(b.text, 240),
    text: str(b.text, 240),
    tone: ["info", "warning", "danger"].includes(String(b.tone)) ? String(b.tone) : "info",
    where: ["both", "app", "portal"].includes(String(b.where)) ? String(b.where) : "both",
  };
  const next = {app: pick(data.app, APP_FEATURES), portal: pick(data.portal, PORTAL_FEATURES), banner, updatedAt: FieldValue.serverTimestamp(), updatedBy: me.email};
  const ref = db().collection("config").doc("features");
  const before = (await ref.get()).data() ?? {};
  await ref.set(next);
  const changed: string[] = [];
  const diff = (scope: string, keys: string[], a: Record<string, boolean>, c: Record<string, boolean>) =>
    keys.forEach((k) => (a?.[k] === false) !== (c[k] === false) && changed.push(`${scope}:${k}:${c[k] === false ? "off" : "on"}`));
  diff("app", APP_FEATURES, before.app ?? {}, next.app);
  diff("portal", PORTAL_FEATURES, before.portal ?? {}, next.portal);
  if (JSON.stringify(before.banner ?? {}) !== JSON.stringify(banner)) changed.push(`banner:${banner.on ? "on" : "off"}`);
  await log(me, "features.set", changed.join(", ").slice(0, 160) || "no change", {changed});
  return {ok: true};
}

async function logList(data: Record<string, unknown>) {
  let q = db().collection("adminLog").orderBy("at", "desc").limit(50);
  const before = Number(data.before);
  if (before > 0) q = q.startAfter(Timestamp.fromMillis(before));
  const s = await q.get();
  return {rows: s.docs.map(logRow), more: s.size === 50};
}

type Kind = "attendance" | "marks" | "grades" | "sheetLink";
const KINDS: {kind: Kind; col: string; sem: string; fields: string[]}[] = [
  {kind: "attendance", col: "attendanceSessions", sem: "semester", fields: ["branch", "admissionYear", "semester", "subjectCode", "subjectName", "markedByName"]},
  {kind: "marks", col: "marks", sem: "semester", fields: ["branch", "admissionYear", "semester", "subjectCode", "subjectName", "updatedByName"]},
  {kind: "grades", col: "grades", sem: "subjectSemester", fields: ["branch", "admissionYear", "subjectSemester", "subjectCode", "subjectName", "enteredByName"]},
  {kind: "sheetLink", col: "sheetLinks", sem: "semester", fields: ["targets", "admissionYear", "semester", "subjectCode", "subjectName", "ownerName"]},
];
const safeCode = (c: string) => normCode(c).replace(/\//g, "-");
const branchOf = (kind: Kind, x: DocumentData) => kind === "sheetLink" ? String((x.targets ?? [])[0]?.branch ?? "") : String(x.branch ?? "");

type Group = {key: string; kind: Kind; admissionYear: number; branch: string; semester: number; code: string; name: string; count: number; by: string[]; ids: string[]; fix: {code: string; name: string} | null; message: string};

async function scanGroups(only?: {kind: Kind; key: string}): Promise<Group[]> {
  const docs = await curriculumDocs();
  const out = new Map<string, Group>();
  for (const k of KINDS) {
    if (only && only.kind !== k.kind) continue;
    const snap = await db().collection(k.col).select(...k.fields).get();
    for (const d of snap.docs) {
      const x = d.data();
      const year = Number(x.admissionYear);
      const code = normCode(x.subjectCode);
      const branch = branchOf(k.kind, x);
      const semester = Number(x[k.sem]) || 0;
      if (!year || !code) continue;
      const key = `${k.kind}|${year}|${branch}|${semester}|${code}`;
      if (only && only.key !== key) continue;
      let g = out.get(key);
      if (!g) {
        const v = judge(docs, {admissionYear: year, branch: branch || null, semester: semester || null, code, name: String(x.subjectName ?? "")});
        if (v.ok) continue;
        g = {key, kind: k.kind, admissionYear: year, branch, semester, code, name: String(x.subjectName ?? ""), count: 0, by: [], ids: [], fix: v.fix ? {code: v.fix.code, name: v.fix.name} : null, message: v.message};
        out.set(key, g);
      }
      g.count++;
      g.ids.push(d.id);
      const who = String(x.markedByName ?? x.updatedByName ?? x.enteredByName ?? x.ownerName ?? "").trim();
      if (who && !g.by.includes(who) && g.by.length < 4) g.by.push(who);
    }
  }
  return [...out.values()].sort((a, b) => a.admissionYear - b.admissionYear || a.code.localeCompare(b.code) || a.kind.localeCompare(b.kind));
}

async function dataChecks() {
  const groups = await scanGroups();
  return {rows: groups.map(({ids, ...g}) => g)};
}

async function moveDoc(col: string, from: string, to: string, patch: Record<string, unknown>, merge?: (old: DocumentData, cur: DocumentData) => DocumentData | null): Promise<"moved" | "conflict"> {
  const store = db();
  const src = store.collection(col).doc(from);
  return store.runTransaction(async (t) => {
    const [a, b] = await Promise.all([t.get(src), from === to ? Promise.resolve(null) : t.get(store.collection(col).doc(to))]);
    if (!a.exists) return "moved";
    if (from === to) {
      t.update(src, patch);
      return "moved";
    }
    if (b?.exists) {
      const m = merge ? merge(a.data()!, b.data()!) : null;
      if (!m) return "conflict";
      t.set(b.ref, m, {merge: true});
      t.delete(src);
      return "moved";
    }
    t.set(store.collection(col).doc(to), {...a.data(), ...patch});
    t.delete(src);
    return "moved";
  });
}

async function dataFix(me: Me, data: Record<string, unknown>) {
  const kind = str(data.kind, 20) as Kind;
  const key = str(data.key, 200);
  const to = normCode(data.to);
  if (!KINDS.some((k) => k.kind === kind) || !key) throw new HttpsError("invalid-argument", "Pick a row to fix.");
  const [g] = await scanGroups({kind, key});
  if (!g) return {fixed: 0, conflicts: 0, note: "Already fixed."};
  if (!g.fix || g.fix.code !== to) throw new HttpsError("failed-precondition", "There's no single clear match for this subject, so it wasn't changed.");
  const col = KINDS.find((k) => k.kind === kind)!.col;
  const patch = {subjectCode: g.fix.code, subjectName: g.fix.name};
  let fixed = 0;
  let conflicts = 0;
  for (const id of g.ids) {
    let next = id;
    if (kind === "attendance") {
      const s = (await db().collection(col).doc(id).get()).data();
      const prefix = s ? `${s.branch}_${s.admissionYear}_${s.section || "NONE"}_` : "";
      if (prefix && id.startsWith(prefix + safeCode(g.code) + "_")) next = prefix + safeCode(g.fix.code) + id.slice(prefix.length + safeCode(g.code).length);
    } else if (kind === "marks" || kind === "grades") {
      const enc = kind === "marks" ? safeCode(g.code) : g.code;
      const reg = id.endsWith("_" + enc) ? id.slice(0, -enc.length - 1) : "";
      if (reg) next = `${reg}_${kind === "marks" ? safeCode(g.fix.code) : g.fix.code}`;
    }
    const merge = kind === "marks" ? (old: DocumentData, cur: DocumentData) => ({...patch, components: {...(old.components ?? {}), ...(cur.components ?? {})}}) : undefined;
    const r = await moveDoc(col, id, next, patch, merge);
    if (r === "moved") fixed++;
    else conflicts++;
  }
  await log(me, "data.fix", `${kind} ${g.admissionYear} ${g.branch} ${g.code} → ${g.fix.code}`, {fixed, conflicts});
  return {fixed, conflicts};
}

export const adminOps = onCall(OPTS, async (req) => {
  const me = await caller(req);
  const data = (req.data ?? {}) as Record<string, unknown>;
  const op = str(data.op, 40);
  switch (op) {
  case "whoami": return {email: me.email, name: me.name, owner: me.owner};
  case "overview": return overview();
  case "teachers": return teachers();
  case "teacherSave": return teacherSave(me, data);
  case "teacherRemove": return teacherRemove(me, data);
  case "legendSave": return legendSave(me, data);
  case "legendRemove": return legendRemove(me, data);
  case "studentSearch": return studentSearch(data);
  case "studentGet": return studentGet(data);
  case "studentUpdate": return studentUpdate(me, data);
  case "studentFree": return studentFree(me, data);
  case "plusSet": return plusSet(me, data);
  case "roles": return roles();
  case "roleSet": return roleSet(me, data);
  case "featuresGet": return featuresGet();
  case "featuresSet": return featuresSet(me, data);
  case "log": return logList(data);
  case "dataChecks": return dataChecks();
  case "dataFix": return dataFix(me, data);
  default: throw new HttpsError("invalid-argument", "Unknown action.");
  }
});
