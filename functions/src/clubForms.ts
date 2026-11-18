import {onCall, HttpsError, CallableRequest} from "firebase-functions/v2/https";
import {getFirestore, FieldValue, Timestamp, DocumentSnapshot} from "firebase-admin/firestore";
import {sendExpoPush} from "./expoPush";

const OPTS = {region: "asia-south1", maxInstances: 20};
const TYPES = ["short", "long", "single", "multi", "yesno", "number", "link"] as const;
type QType = typeof TYPES[number];
type Question = {id: string; type: QType; label: string; required: boolean; options?: string[]};
const STATUSES = ["submitted", "shortlisted", "selected", "rejected"] as const;
type Status = typeof STATUSES[number];

const db = () => getFirestore();
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);

function tokensOf(u: DocumentSnapshot): string[] {
  const out = new Set<string>();
  const one = u.get("expoPushToken");
  if (typeof one === "string" && one) out.add(one);
  const many = u.get("expoPushTokens");
  if (Array.isArray(many)) many.forEach((t) => typeof t === "string" && t && out.add(t));
  return Array.from(out);
}

async function manager(req: CallableRequest, clubId: string) {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const [club, me] = await Promise.all([db().collection("clubs").doc(clubId).get(), db().collection("users").doc(req.auth.uid).get()]);
  if (!club.exists) throw new HttpsError("not-found", "Club not found.");
  const role = me.get("role");
  const email = str(me.get("email") ?? req.auth.token.email, 160).toLowerCase();
  const extra = ((club.get("additionalLeadEmails") ?? []) as string[]).map((e) => String(e).toLowerCase());
  const ok = role === "admin" || me.get("isAdmin") === true || role === "faculty" || club.get("leadUid") === req.auth.uid ||
    (!!email && (str(club.get("leadEmail"), 160).toLowerCase() === email || extra.includes(email)));
  if (!ok) throw new HttpsError("permission-denied", "Only this club's leads can manage its forms.");
  return {club, me, uid: req.auth.uid};
}

function cleanQuestions(raw: unknown): Question[] {
  if (!Array.isArray(raw)) throw new HttpsError("invalid-argument", "Add at least one question.");
  const out: Question[] = [];
  const ids = new Set<string>();
  for (const q of raw.slice(0, 30)) {
    const type = TYPES.includes(q?.type) ? q.type as QType : "short";
    const label = str(q?.label, 300);
    if (!label) continue;
    let id = str(q?.id, 40).replace(/[^a-zA-Z0-9_-]/g, "") || `q${out.length + 1}`;
    while (ids.has(id)) id = `${id}x`;
    ids.add(id);
    const item: Question = {id, type, label, required: q?.required === true};
    if (type === "single" || type === "multi") {
      const opts = Array.from(new Set((Array.isArray(q?.options) ? q.options : []).map((o: unknown) => str(o, 120)).filter(Boolean))).slice(0, 20) as string[];
      if (opts.length < 2) throw new HttpsError("invalid-argument", `"${label}" needs at least two options.`);
      item.options = opts;
    }
    out.push(item);
  }
  if (out.length === 0) throw new HttpsError("invalid-argument", "Add at least one question.");
  return out;
}

function deadlineOf(v: unknown): Timestamp | null {
  const s = str(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T23:59:59+05:30`);
  return isNaN(d.getTime()) ? null : Timestamp.fromDate(d);
}

export const clubFormSave = onCall(OPTS, async (req) => {
  const data = (req.data ?? {}) as Record<string, unknown>;
  const clubId = str(data.clubId, 128);
  const {club, me, uid} = await manager(req, clubId);
  const formId = str(data.formId, 128);
  const ref = formId ? db().collection("clubForms").doc(formId) : db().collection("clubForms").doc();
  let before: DocumentSnapshot | null = null;
  if (formId) {
    before = await ref.get();
    if (!before.exists || before.get("clubId") !== clubId) throw new HttpsError("not-found", "Form not found.");
  }
  const title = str(data.title, 120);
  if (!title) throw new HttpsError("invalid-argument", "Give the form a title.");
  const seats = Number(data.seatLimit);
  const status = data.status === "closed" ? "closed" : "open";
  const kind = ["event", "recruitment", "blank"].includes(String(data.kind)) ? String(data.kind) : "blank";
  const form = {
    clubId,
    clubName: str(club.get("name"), 120),
    title,
    description: str(data.description, 2000),
    kind,
    questions: cleanQuestions(data.questions),
    deadline: deadlineOf(data.deadline),
    seatLimit: Number.isFinite(seats) && seats > 0 ? Math.min(Math.floor(seats), 100000) : null,
    allowEdit: data.allowEdit !== false,
    status,
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (before) {
    await ref.update(form);
  } else {
    await ref.set({...form, responseCount: 0, createdBy: uid, createdByName: str(me.get("name"), 100), createdAt: FieldValue.serverTimestamp()});
  }
  const eventId = str(data.eventId, 128);
  if (eventId) {
    const ev = db().collection("clubEvents").doc(eventId);
    const evSnap = await ev.get();
    if (evSnap.exists && evSnap.get("clubId") === clubId) await ev.update({formId: ref.id});
  }
  const justOpened = status === "open" && (!before || before.get("status") !== "open");
  if (justOpened && data.notifyFollowers !== false) {
    const followers = await db().collection("users").where("followedClubs", "array-contains", clubId).select("expoPushToken", "expoPushTokens").get();
    const tokens = followers.docs.flatMap(tokensOf);
    await sendExpoPush(tokens, form.clubName || "Club", `${kind === "recruitment" ? "Recruitment open" : "Registration open"}: ${title}`, "clubFormOpen", {screen: "FormFill", formId: ref.id});
  }
  return {formId: ref.id};
});

function checkAnswer(q: Question, v: unknown): string | string[] | number | boolean | null {
  const empty = v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
  if (empty) {
    if (q.required) throw new HttpsError("invalid-argument", `Answer "${q.label}".`);
    return null;
  }
  switch (q.type) {
  case "short": return str(v, 300);
  case "long": return str(v, 4000);
  case "link": {
    const s = str(v, 500);
    if (!/^https?:\/\/\S+\.\S+/i.test(s)) throw new HttpsError("invalid-argument", `"${q.label}" needs a full link starting with https://`);
    return s;
  }
  case "number": {
    const n = Number(v);
    if (!Number.isFinite(n)) throw new HttpsError("invalid-argument", `"${q.label}" needs a number.`);
    return n;
  }
  case "yesno": return v === true || v === "yes" || v === "Yes";
  case "single": {
    const s = str(v, 120);
    if (!q.options?.includes(s)) throw new HttpsError("invalid-argument", `Pick an option for "${q.label}".`);
    return s;
  }
  case "multi": {
    const list = (Array.isArray(v) ? v : [v]).map((x) => str(x, 120)).filter((x) => q.options?.includes(x));
    if (q.required && list.length === 0) throw new HttpsError("invalid-argument", `Pick at least one option for "${q.label}".`);
    return Array.from(new Set(list));
  }
  default: return null;
  }
}

export const clubFormSubmit = onCall(OPTS, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const uid = req.auth.uid;
  const formId = str(req.data?.formId, 128);
  const formRef = db().collection("clubForms").doc(formId);
  const [form, user] = await Promise.all([formRef.get(), db().collection("users").doc(uid).get()]);
  if (!form.exists) throw new HttpsError("not-found", "This form no longer exists.");
  if (!user.exists) throw new HttpsError("permission-denied", "Finish setting up your account first.");
  if (form.get("status") !== "open") throw new HttpsError("failed-precondition", "This form is closed.");
  const deadline = form.get("deadline") as Timestamp | null;
  if (deadline && deadline.toMillis() < Date.now()) throw new HttpsError("failed-precondition", "The deadline for this form has passed.");
  const questions = (form.get("questions") ?? []) as Question[];
  const raw = (req.data?.answers ?? {}) as Record<string, unknown>;
  const answers: Record<string, unknown> = {};
  for (const q of questions) answers[q.id] = checkAnswer(q, raw[q.id]);
  const regNo = str(user.get("enrollmentNumber"), 30).toUpperCase();
  const roster = regNo ? await db().collection("roster").doc(regNo).get() : null;
  const student = {
    name: str(user.get("name"), 100),
    regNo,
    branch: str(user.get("branch") ?? roster?.get("branch"), 10),
    section: str(user.get("section") ?? roster?.get("section"), 20),
    admissionYear: Number(user.get("admissionYear") ?? roster?.get("admissionYear")) || null,
    email: str(user.get("email") ?? req.auth.token.email, 160),
    phone: str(user.get("phone"), 20),
  };
  const respRef = formRef.collection("formResponses").doc(uid);
  const mirror = db().collection("formRegistrations").doc(`${uid}_${formId}`);
  await db().runTransaction(async (tx) => {
    const [f, cur] = await Promise.all([tx.get(formRef), tx.get(respRef)]);
    if (cur.exists && f.get("allowEdit") === false) throw new HttpsError("already-exists", "You've already filled this form.");
    const seats = f.get("seatLimit") as number | null;
    if (!cur.exists && seats && Number(f.get("responseCount") ?? 0) >= seats) throw new HttpsError("resource-exhausted", "All seats are taken.");
    const status = (cur.get("status") as Status | undefined) ?? "submitted";
    tx.set(respRef, {
      uid, formId, clubId: f.get("clubId"), answers, student, status,
      submittedAt: cur.exists ? cur.get("submittedAt") : FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.set(mirror, {
      uid, formId, clubId: f.get("clubId"), clubName: f.get("clubName") ?? "", formTitle: f.get("title") ?? "", status,
      submittedAt: cur.exists ? cur.get("submittedAt") : FieldValue.serverTimestamp(),
    });
    if (!cur.exists) tx.update(formRef, {responseCount: FieldValue.increment(1)});
  });
  return {ok: true};
});

export const clubFormWithdraw = onCall(OPTS, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const uid = req.auth.uid;
  const formId = str(req.data?.formId, 128);
  const formRef = db().collection("clubForms").doc(formId);
  const respRef = formRef.collection("formResponses").doc(uid);
  await db().runTransaction(async (tx) => {
    const [f, cur] = await Promise.all([tx.get(formRef), tx.get(respRef)]);
    if (!cur.exists) return;
    if (cur.get("status") === "selected") throw new HttpsError("failed-precondition", "You've been selected. Ask the club to remove you.");
    tx.delete(respRef);
    tx.delete(db().collection("formRegistrations").doc(`${uid}_${formId}`));
    if (f.exists) tx.update(formRef, {responseCount: FieldValue.increment(-1)});
  });
  return {ok: true};
});

export const clubFormSetStatus = onCall(OPTS, async (req) => {
  const formId = str(req.data?.formId, 128);
  const status = str(req.data?.status, 20) as Status;
  if (!STATUSES.includes(status)) throw new HttpsError("invalid-argument", "Unknown status.");
  const uids = (Array.isArray(req.data?.uids) ? req.data.uids : []).map((u: unknown) => str(u, 128)).filter(Boolean).slice(0, 500) as string[];
  const form = await db().collection("clubForms").doc(formId).get();
  if (!form.exists) throw new HttpsError("not-found", "Form not found.");
  await manager(req, String(form.get("clubId")));
  const changed: string[] = [];
  for (let i = 0; i < uids.length; i += 200) {
    const part = uids.slice(i, i + 200);
    const snaps = await db().getAll(...part.map((u) => form.ref.collection("formResponses").doc(u)));
    const batch = db().batch();
    snaps.forEach((s) => {
      if (!s.exists || s.get("status") === status) return;
      changed.push(s.id);
      batch.update(s.ref, {status, updatedAt: FieldValue.serverTimestamp()});
      batch.set(db().collection("formRegistrations").doc(`${s.id}_${formId}`), {status}, {merge: true});
    });
    await batch.commit();
  }
  if ((status === "selected" || status === "shortlisted") && changed.length) {
    const users = await db().getAll(...changed.map((u) => db().collection("users").doc(u)));
    const tokens = users.filter((u) => u.exists).flatMap(tokensOf);
    const title = str(form.get("title"), 120);
    const body = status === "selected" ? `Congratulations! You've been selected for ${title}.` : `You've been shortlisted for ${title}. Watch for the next steps.`;
    await sendExpoPush(tokens, str(form.get("clubName"), 120) || "Club", body, "clubFormStatus", {screen: "FormFill", formId});
  }
  return {changed: changed.length};
});
