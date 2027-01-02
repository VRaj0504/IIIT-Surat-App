import {onCall, HttpsError, CallableRequest} from "firebase-functions/v2/https";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {defineSecret} from "firebase-functions/params";
import * as logger from "firebase-functions/logger";
import {getFirestore, FieldValue} from "firebase-admin/firestore";
import {
  attendanceColumns, cell, colIndex, colLetter, findLayout, guessBlank, isAbsentCell, marksColumns, matchIds, shapeGrid, suggestComponent, suggestMax, tokensOf,
  type Grid, type Layout, type Settings, type Student,
} from "./sheetParse";
import {geminiJson, requireAi} from "./gemini";
import {useDailyQuota} from "./quota";
import {checkSubject} from "./curriculumScheme";

const REGION = "asia-south1";
const OPTS = {region: REGION, timeoutSeconds: 120, memory: "512MiB" as const, maxInstances: 5};
const geminiKey = defineSecret("GEMINI_API_KEY");
const db = () => getFirestore();
const META = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default";

type Target = {branch: string; section: string | null};
type MarkMap = {col: string; header: string; component: string; label: string; max: number};
type Link = {
  ownerUid: string;
  ownerName: string;
  url: string;
  spreadsheetId: string;
  tab: string;
  type: "attendance" | "marks";
  admissionYear: number;
  semester: number;
  targets: Target[];
  classLabel: string;
  subjectCode: string;
  subjectName: string;
  rollCol: string;
  settings?: Settings;
  marks?: MarkMap[];
};

async function serviceEmail(): Promise<string> {
  const r = await fetch(`${META}/email`, {headers: {"Metadata-Flavor": "Google"}});
  return (await r.text()).trim();
}

async function token(): Promise<string> {
  const r = await fetch(`${META}/token?scopes=https://www.googleapis.com/auth/spreadsheets.readonly`, {headers: {"Metadata-Flavor": "Google"}});
  if (!r.ok) throw new Error(`token ${r.status}`);
  return ((await r.json()) as {access_token: string}).access_token;
}

async function sheets(path: string): Promise<any> {
  const r = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${path}`, {headers: {Authorization: `Bearer ${await token()}`}});
  const body: any = await r.json().catch(() => ({}));
  if (r.ok) return body;
  const msg = String(body?.error?.message ?? "");
  logger.warn("sheets api", {status: r.status, msg});
  if (r.status === 403 && /has not been used|disabled/i.test(msg)) throw new HttpsError("failed-precondition", "The Google Sheets API isn't turned on for CollegeGo yet. Ask the admin to enable it.");
  if (r.status === 403) throw new HttpsError("permission-denied", `CollegeGo can't open this sheet. Click Share in the sheet and add ${await serviceEmail()} as Viewer.`);
  if (r.status === 404) throw new HttpsError("not-found", "Sheet not found. Check the link.");
  if (/not supported for this document/i.test(msg)) throw new HttpsError("failed-precondition", "This is an Excel file in Drive. Open it, choose File → Save as Google Sheets, and link that copy.");
  if (r.status === 400) throw new HttpsError("invalid-argument", "Couldn't read that tab. Pick the tab again.");
  throw new HttpsError("unavailable", "Google Sheets didn't answer. Try again in a minute.");
}

const sheetIdOf = (url: string) => /\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/.exec(url)?.[1] ?? (/^[A-Za-z0-9_-]{30,}$/.test(url) ? url : null);

async function tabsOf(id: string): Promise<string[]> {
  const meta = await sheets(`${id}?fields=sheets.properties.title`);
  return (meta.sheets ?? []).map((s: any) => String(s.properties?.title ?? "")).filter(Boolean);
}

async function gridOf(id: string, tab: string): Promise<Grid> {
  const range = encodeURIComponent(`'${tab.replace(/'/g, "''")}'!A1:ZZ600`);
  const v = await sheets(`${id}/values/${range}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
  return ((v.values ?? []) as unknown[][]).map((r) => r.map((c) => String(c ?? "")));
}

const startYearOf = (admissionYear: number, semester: number) => admissionYear + Math.floor((semester - 1) / 2);
const norm = (c: string) => String(c ?? "").replace(/\s+/g, "").toUpperCase();
const safeCode = (c: string) => norm(c).replace(/\//g, "-");
const sessionId = (t: Target, y: number, code: string, date: string, lecture: number) => {
  const base = `${t.branch}_${y}_${t.section || "NONE"}_${code.replace(/\//g, "-")}_${date}`;
  return lecture > 1 ? `${base}_L${lecture}` : base;
};

async function staff(req: CallableRequest): Promise<{uid: string; name: string; admin: boolean}> {
  if (!req.auth) throw new HttpsError("unauthenticated", "Log in first.");
  const u = await db().collection("users").doc(req.auth.uid).get();
  const role = String(u.get("role") ?? "");
  const admin = role === "admin" || u.get("isAdmin") === true;
  if (!admin && role !== "faculty") throw new HttpsError("permission-denied", "Only faculty can link sheets.");
  return {uid: req.auth.uid, name: String(u.get("name") ?? req.auth.token.email ?? "Faculty"), admin};
}

async function classStudents(y: number, targets: Target[]): Promise<Student[]> {
  const snap = await db().collection("roster").where("admissionYear", "==", y).get();
  return snap.docs.map((d) => ({regNo: d.id.toUpperCase(), name: String(d.get("name") ?? d.id), branch: String(d.get("branch") ?? ""), section: (d.get("section") as string | null) ?? null}))
    .filter((s) => targets.some((t) => t.branch === s.branch && (t.section ?? null) === ((s.section ?? "").trim() || null)));
}

const TOKEN = /^[^,;]{1,12}$/;
function cleanSettings(raw: any, legacyRoll?: string): Settings {
  const s = raw && typeof raw === "object" ? raw : {};
  const idx = (v: unknown, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < max ? v : null);
  const toks = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter((x) => TOKEN.test(x)).slice(0, 10) : null);
  const out: Settings = {
    orientation: s.orientation === "rows" || s.orientation === "cols" ? s.orientation : null,
    headerRow: idx(s.headerRow, 600),
    idCol: idx(s.idCol, 700),
    idKind: s.idKind === "roll" || s.idKind === "name" ? s.idKind : null,
    firstCol: idx(s.firstCol, 700),
    lastCol: idx(s.lastCol, 700),
    present: toks(s.present),
    absent: toks(s.absent),
    blank: s.blank === "present" || s.blank === "absent" ? s.blank : "auto",
    leave: s.leave === "absent" ? "absent" : "present",
    exclude: Array.isArray(s.exclude) ? s.exclude.filter((x: unknown) => typeof x === "number" && x >= 0 && x < 700).slice(0, 200) : [],
  };
  if (out.idCol === null && legacyRoll) out.idCol = colIndex(legacyRoll);
  return out;
}

function cleanGrid(raw: unknown): Grid {
  if (!Array.isArray(raw)) throw new HttpsError("invalid-argument", "The file couldn't be read.");
  const g = raw.slice(0, 800).map((r) => (Array.isArray(r) ? r.slice(0, 200).map((c) => String(c ?? "").slice(0, 200)) : []));
  if (JSON.stringify(g).length > 4000000) throw new HttpsError("invalid-argument", "This file is too big. Keep one class per sheet.");
  return g;
}

type Analysis = {
  g: Grid; flipped: boolean; L: Layout; settings: Settings;
  att: ReturnType<typeof attendanceColumns>; blank: "present" | "absent"; marks: ReturnType<typeof marksColumns>;
};

function analyse(raw: Grid, settings: Settings, admissionYear: number, semester: number): Analysis {
  const {g, flipped} = shapeGrid(raw, settings);
  const L = findLayout(g, settings);
  if (!L) throw new HttpsError("failed-precondition", "Couldn't find the students in this sheet. Open \"Adjust how it reads the sheet\" and pick the column with roll numbers or names.");
  const att = attendanceColumns(g, L, settings, startYearOf(admissionYear, semester));
  const blank = settings.blank === "present" || settings.blank === "absent" ? settings.blank : guessBlank(g, L, att.cols.map((c) => c.col), tokensOf(settings));
  return {g, flipped, L, settings, att, blank, marks: marksColumns(g, L, settings)};
}

const absentOf = (a: Analysis, col: number, r: number) => isAbsentCell(cell(a.g, r, col), tokensOf(a.settings), a.blank, a.settings.leave ?? "present");

async function defaultsFor(uid: string): Promise<Partial<Settings>> {
  const d = await db().collection("sheetDefaults").doc(uid).get();
  return d.exists ? (d.data() as Partial<Settings>) : {};
}

async function rememberDefaults(uid: string, s: Settings) {
  await db().collection("sheetDefaults").doc(uid).set({
    present: s.present ?? null, absent: s.absent ?? null, blank: s.blank ?? "auto", leave: s.leave ?? "present", updatedAt: FieldValue.serverTimestamp(),
  });
}

function snippet(a: Analysis, k: ReturnType<typeof tokensOf>) {
  const rows = Math.min(a.g.length, 22);
  const cols = Math.min(Math.max(0, ...a.g.slice(0, rows).map((r) => r.length)), 30);
  const classCols = new Set(a.att.cols.map((c) => c.col));
  const markCols = new Set(a.marks.map((m) => m.col));
  const data = new Set(a.L.dataRows);
  return {
    cells: Array.from({length: rows}, (_, r) => Array.from({length: cols}, (_, c) => cell(a.g, r, c).slice(0, 18))),
    idCol: a.L.idCol, nameCol: a.L.nameCol, dateRow: a.att.dateRow, headerRow: a.settings.headerRow ?? null,
    dataRows: Array.from({length: rows}, (_, r) => r).filter((r) => data.has(r)),
    classCols: [...classCols].filter((c) => c < cols), markCols: [...markCols].filter((c) => c < cols),
    skipped: a.att.skipped.filter((c) => c < cols), excluded: (a.settings.exclude ?? []).filter((c) => c < cols),
    absentCells: a.att.cols.filter((c) => c.col < cols).flatMap((c) => a.L.dataRows.filter((r) => r < rows && absentOf(a, c.col, r)).map((r) => [r, c.col])),
    width: Math.max(0, ...a.g.map((r) => r.length)), tokens: {present: [...k.present].slice(0, 6), absent: [...k.absent].slice(0, 6)},
  };
}

async function loadGrid(d: any): Promise<{grid: Grid; id: string | null; tabs: string[]; tab: string}> {
  if (d?.grid) return {grid: cleanGrid(d.grid), id: null, tabs: [], tab: String(d.tab ?? "")};
  const url = String(d?.url ?? "").trim();
  const id = sheetIdOf(url);
  if (!id) throw new HttpsError("invalid-argument", "That doesn't look like a Google Sheets link.");
  const tabs = await tabsOf(id);
  const tab = typeof d?.tab === "string" && tabs.includes(d.tab) ? d.tab : tabs[0];
  return {grid: await gridOf(id, tab), id, tabs, tab};
}

export const sheetPreview = onCall(OPTS, async (req) => {
  const me = await staff(req);
  const email = await serviceEmail();
  if (!req.data?.url && !req.data?.grid) return {email};
  const {grid, id, tabs, tab} = await loadGrid(req.data);
  const y = Number(req.data?.admissionYear) || new Date().getFullYear();
  const sem = Number(req.data?.semester) || 1;
  const defs = req.data?.settings ? {} : await defaultsFor(me.uid);
  const settings = cleanSettings({...defs, ...req.data?.settings}, req.data?.rollCol);
  const a = analyse(grid, settings, y, sem);
  const targets = Array.isArray(req.data?.targets) ? (req.data.targets as Target[]) : [];
  let match: {matched: number; unknown: string[]; missing: number} | null = null;
  if (targets.length && req.data?.admissionYear) {
    const cls = await classStudents(y, targets);
    const m = matchIds(a.g, a.L, cls);
    const got = new Set(m.byRow.values());
    match = {matched: m.byRow.size, unknown: m.unmatched.slice(0, 10), missing: cls.filter((s) => !got.has(s.regNo)).length};
  }
  const k = tokensOf(settings);
  const first = a.att.cols[0];
  return {
    email, spreadsheetId: id, tabs, tab, flipped: a.flipped,
    guess: a.att.cols.length >= 2 ? "attendance" : a.marks.length ? "marks" : null,
    rollCol: colLetter(a.L.idCol), idKind: a.L.idKind, students: a.L.dataRows.length,
    columns: Array.from({length: Math.min(a.L.width, 80)}, (_, c) => ({col: colLetter(c), index: c, header: [a.L.dataRows[0] - 1, a.L.dataRows[0] - 2].map((r) => (r >= 0 ? cell(a.g, r, c) : "")).find(Boolean) ?? ""})),
    attendance: {
      classes: a.att.cols.length, first: first?.date ?? null, last: a.att.cols[a.att.cols.length - 1]?.date ?? null,
      skipped: a.att.skipped.map(colLetter), absentsFirst: first ? a.L.dataRows.filter((r) => absentOf(a, first.col, r)).length : 0, blank: a.blank,
    },
    marks: a.marks.map((m) => ({col: colLetter(m.col), header: m.header, component: suggestComponent(m.header), max: suggestMax(m.maxSeen), fromSheet: m.fromSheet, filled: m.filled})),
    match, settings, grid: snippet(a, k),
  };
});

export const sheetAiRead = onCall({...OPTS, secrets: [geminiKey]}, async (req) => {
  const me = await staff(req);
  requireAi("Use \"Adjust how it reads the sheet\" to set it by hand.");
  await useDailyQuota(me.uid, "sheetAiRead", 25, "AI sheet reads");
  const {grid} = await loadGrid(req.data);
  const kind = req.data?.type === "marks" ? "marks" : "attendance";
  const rows = grid.slice(0, 40).map((r, i) => `${i}: ` + r.slice(0, 30).map((c, j) => `${colLetter(j)}=${String(c).slice(0, 20)}`).filter((x) => !x.endsWith("=")).join(" | "));
  try {
    const out = (await geminiJson({
      apiKey: geminiKey.value(),
      systemInstruction: "You read a teacher's spreadsheet of student " + kind + " and say how it is laid out. Rows are numbered from 0, columns are letters. " +
        "Reply as JSON: {\"orientation\": \"rows\"|\"cols\", \"headerRow\": number|null, \"idCol\": letter, \"idKind\": \"roll\"|\"name\", \"firstCol\": letter|null, \"lastCol\": letter|null, \"present\": [strings], \"absent\": [strings], \"blank\": \"present\"|\"absent\"|\"auto\", \"exclude\": [letters], \"note\": string}. " +
        "orientation is rows when each student is one row, cols when each student is one column (then give positions as if the sheet were turned so students are rows: idCol becomes the row of student ids written as a letter of that row number, and so on; if unsure use rows). " +
        "headerRow is the row with dates (attendance) or test names (marks). idCol is the column with enrollment numbers like UG25CSE001, or names if there are none. firstCol and lastCol bound the class or test columns. " +
        "present and absent list exactly how the sheet writes them (for example P and A, or 1 and 0). blank says what an empty cell means if clear. exclude lists total, percentage or remark columns inside the range. note is one short sentence for the teacher.",
      parts: [{text: rows.join("\n").slice(0, 30000)}],
      maxOutputTokens: 1200,
    })) as Record<string, any>;
    const letterAt = (v: unknown) => (typeof v === "string" && /^[A-Z]{1,2}$/i.test(v) ? colIndex(v) : null);
    const settings = cleanSettings({
      orientation: out.orientation, headerRow: typeof out.headerRow === "number" ? out.headerRow : null, idCol: letterAt(out.idCol), idKind: out.idKind,
      firstCol: letterAt(out.firstCol), lastCol: letterAt(out.lastCol), present: out.present, absent: out.absent, blank: out.blank,
      exclude: Array.isArray(out.exclude) ? out.exclude.map(letterAt).filter((x: number | null) => x !== null) : [],
    });
    return {settings, note: typeof out.note === "string" ? out.note.slice(0, 300) : ""};
  } catch (err: any) {
    logger.error("sheetAiRead failed", {error: err?.message});
    throw new HttpsError("unavailable", "The AI couldn't read this sheet right now. Try again, or adjust it by hand.");
  }
});

type Conf = Pick<Link, "type" | "admissionYear" | "semester" | "targets" | "classLabel" | "subjectCode" | "subjectName" | "ownerUid" | "ownerName" | "marks"> & {settings: Settings};

async function writeData(raw: Grid, conf: Conf, linkId: string | null): Promise<{summary: string; warnings: string[]}> {
  const a = analyse(raw, conf.settings, conf.admissionYear, conf.semester);
  const cls = await classStudents(conf.admissionYear, conf.targets);
  const byReg = new Map(cls.map((s) => [s.regNo, s]));
  const {byRow, unmatched} = matchIds(a.g, a.L, cls);
  const warnings: string[] = [];
  if (unmatched.length) warnings.push(`${unmatched.length} student(s) in the sheet aren't in ${conf.classLabel}: ${unmatched.slice(0, 5).join(", ")}${unmatched.length > 5 ? "…" : ""}`);
  const rowsOk = a.L.dataRows.filter((r) => byRow.has(r) && byReg.has(byRow.get(r)!));
  const store = db();
  const source = linkId ? "sheet" : "upload";

  if (conf.type === "attendance") {
    if (!a.att.cols.length) throw new HttpsError("failed-precondition", "No class dates found. Open \"Adjust how it reads the sheet\" and pick the row with the dates.");
    if (a.att.skipped.length) warnings.push(`Couldn't read a date for column(s) ${a.att.skipped.map(colLetter).join(", ")}; they were skipped.`);
    const old = new Map<string, any>();
    if (linkId) (await store.collection("attendanceSessions").where("sheetLinkId", "==", linkId).get()).docs.forEach((d) => old.set(d.id, d.data()));
    const wanted = new Set<string>();
    let batch = store.batch();
    let n = 0;
    let written = 0;
    for (const dc of a.att.cols) {
      const absent = rowsOk.filter((r) => absentOf(a, dc.col, r)).map((r) => byRow.get(r)!);
      for (const t of conf.targets) {
        const members = cls.filter((s) => s.branch === t.branch && (t.section ?? null) === ((s.section ?? "").trim() || null));
        if (!members.length) continue;
        const mine = absent.filter((r) => byReg.get(r)!.branch === t.branch).sort();
        const sid = sessionId(t, conf.admissionYear, conf.subjectCode, dc.date, dc.lecture);
        wanted.add(sid);
        const prev = old.get(sid);
        if (prev && JSON.stringify([...(prev.absentEnrollmentNumbers ?? [])].sort()) === JSON.stringify(mine) && prev.classSize === members.length) continue;
        batch.set(store.collection("attendanceSessions").doc(sid), {
          branch: t.branch, admissionYear: conf.admissionYear, section: t.section ?? null,
          subjectCode: conf.subjectCode, subjectName: conf.subjectName, date: dc.date, lecture: dc.lecture, semester: conf.semester,
          absentEnrollmentNumbers: mine, classSize: members.length, source, ...(linkId ? {sheetLinkId: linkId} : {}),
          markedBy: conf.ownerUid, markedByName: conf.ownerName, markedAt: FieldValue.serverTimestamp(),
        });
        written++;
        if (++n >= 400) {
          await batch.commit(); batch = store.batch(); n = 0;
        }
      }
    }
    if (linkId) {
      for (const sid of old.keys()) {
        if (wanted.has(sid)) continue;
        batch.delete(store.collection("attendanceSessions").doc(sid));
        if (++n >= 400) {
          await batch.commit(); batch = store.batch(); n = 0;
        }
      }
    }
    if (n) await batch.commit();
    return {summary: `${a.att.cols.length} classes (${a.att.cols[0].date} to ${a.att.cols[a.att.cols.length - 1].date}), ${written} updated`, warnings};
  }

  const maps = (conf.marks ?? []).filter((m) => m.component);
  if (!maps.length) throw new HttpsError("failed-precondition", "Pick at least one marks column.");
  const found = new Map(a.marks.map((m) => [m.header.toLowerCase(), m.col]));
  const missingCols: string[] = [];
  const colFor = maps.map((m) => {
    const c = found.get(m.header.toLowerCase()) ?? colIndex(m.col);
    if (!found.has(m.header.toLowerCase())) missingCols.push(m.header);
    return {...m, c};
  });
  if (missingCols.length) warnings.push(`Column(s) not found by name, used the saved position instead: ${missingCols.join(", ")}`);
  const k = tokensOf(a.settings);
  let batch = store.batch();
  let n = 0;
  let students = 0;
  for (const r of rowsOk) {
    const reg = byRow.get(r)!;
    const st = byReg.get(reg)!;
    const comps: Record<string, unknown> = {};
    for (const m of colFor) {
      const t = cell(a.g, r, m.c);
      if (!t) continue;
      const v = Number(t);
      if (k.absent.has(t.toUpperCase())) comps[m.component] = {label: m.label, max: m.max, score: null, absent: true, source, updatedAt: FieldValue.serverTimestamp()};
      else if (!isNaN(v)) comps[m.component] = {label: m.label, max: m.max, score: Math.max(0, Math.min(m.max, v)), absent: false, source, updatedAt: FieldValue.serverTimestamp()};
    }
    if (!Object.keys(comps).length) continue;
    batch.set(store.collection("marks").doc(`${reg}_${safeCode(conf.subjectCode)}`), {
      enrollmentNumber: reg, studentName: st.name, branch: st.branch, section: st.section ?? null, admissionYear: conf.admissionYear,
      semester: conf.semester, subjectCode: conf.subjectCode, subjectName: conf.subjectName, components: comps,
      updatedAt: FieldValue.serverTimestamp(), updatedBy: conf.ownerUid, updatedByName: conf.ownerName,
    }, {merge: true});
    students++;
    if (++n >= 400) {
      await batch.commit(); batch = store.batch(); n = 0;
    }
  }
  if (n) await batch.commit();
  return {summary: `${colFor.map((m) => m.label).join(", ")} for ${students} students`, warnings};
}

async function syncLink(id: string, link: Link): Promise<{summary: string; warnings: string[]}> {
  const g = await gridOf(link.spreadsheetId, link.tab);
  return writeData(g, {...link, settings: cleanSettings(link.settings, link.rollCol)}, id);
}

async function runAndRecord(id: string, link: Link) {
  const ref = db().collection("sheetLinks").doc(id);
  try {
    await guardSubject(link);
    const r = await syncLink(id, link);
    await ref.update({lastSyncAt: FieldValue.serverTimestamp(), lastStatus: "ok", lastMessage: r.summary, warnings: r.warnings});
    return r;
  } catch (e: any) {
    const msg = e instanceof HttpsError ? e.message : "Sync failed. It will try again next hour.";
    if (!(e instanceof HttpsError)) logger.error("sheet sync", {id, error: e?.message});
    await ref.update({lastSyncAt: FieldValue.serverTimestamp(), lastStatus: "error", lastMessage: msg});
    throw e instanceof HttpsError ? e : new HttpsError("unavailable", msg);
  }
}

const TYPES = ["attendance", "marks"];

function confOf(d: any, me: {uid: string; name: string}): Conf {
  if (!TYPES.includes(d.type)) throw new HttpsError("invalid-argument", "Choose Attendance or Marks.");
  const targets = (Array.isArray(d.targets) ? d.targets : []).slice(0, 6).map((t: any) => ({branch: String(t.branch ?? "").slice(0, 20), section: t.section ? String(t.section).slice(0, 30) : null}));
  if (!targets.length || !targets.every((t: Target) => t.branch)) throw new HttpsError("invalid-argument", "Choose the class.");
  const admissionYear = Number(d.admissionYear);
  const semester = Number(d.semester);
  if (!(admissionYear > 2000 && admissionYear < 2100) || !(semester >= 1 && semester <= 8)) throw new HttpsError("invalid-argument", "Choose the batch and semester.");
  const subjectCode = String(d.subjectCode ?? "").trim().slice(0, 30);
  if (!subjectCode) throw new HttpsError("invalid-argument", "Choose the subject.");
  const marks: MarkMap[] = d.type === "marks" ? (Array.isArray(d.marks) ? d.marks : []).slice(0, 20).map((m: any) => ({
    col: String(m.col ?? "").toUpperCase().slice(0, 3), header: String(m.header ?? "").slice(0, 80), component: String(m.component ?? "").slice(0, 40),
    label: String(m.label ?? m.header ?? "").slice(0, 60), max: Math.max(1, Math.min(200, Number(m.max) || 10)),
  })).filter((m: MarkMap) => m.component) : [];
  if (d.type === "marks" && !marks.length) throw new HttpsError("invalid-argument", "Pick at least one marks column.");
  return {
    type: d.type, admissionYear, semester, targets, classLabel: String(d.classLabel ?? targets.map((t: Target) => t.section ?? t.branch).join(", ")).slice(0, 80),
    subjectCode, subjectName: String(d.subjectName ?? subjectCode).slice(0, 120), ownerUid: me.uid, ownerName: me.name,
    settings: cleanSettings(d.settings, d.rollCol), ...(marks.length ? {marks} : {}),
  };
}

async function guardSubject(conf: Pick<Link, "admissionYear" | "semester" | "targets" | "subjectCode" | "subjectName">) {
  const wrong = await checkSubject({admissionYear: conf.admissionYear, semester: conf.semester, branches: conf.targets.map((t) => t.branch), code: conf.subjectCode, name: conf.subjectName});
  if (wrong) throw new HttpsError("invalid-argument", wrong);
}

export const sheetLinkSave = onCall(OPTS, async (req) => {
  const me = await staff(req);
  const d = req.data ?? {};
  const spreadsheetId = sheetIdOf(String(d.url ?? ""));
  if (!spreadsheetId) throw new HttpsError("invalid-argument", "That doesn't look like a Google Sheets link.");
  const conf = confOf(d, me);
  await guardSubject(conf);
  const link: Link = {
    ...conf, url: String(d.url).slice(0, 400), spreadsheetId, tab: String(d.tab ?? "").slice(0, 100),
    rollCol: conf.settings.idCol != null ? colLetter(conf.settings.idCol) : "",
  };
  const dup = await db().collection("sheetLinks").where("spreadsheetId", "==", spreadsheetId).where("tab", "==", link.tab).where("type", "==", link.type).get();
  if (dup.docs.some((x) => x.get("subjectCode") === conf.subjectCode)) throw new HttpsError("already-exists", "This tab is already linked for this subject.");
  const ref = await db().collection("sheetLinks").add({...link, createdAt: FieldValue.serverTimestamp(), lastStatus: "new"});
  try {
    const r = await runAndRecord(ref.id, link);
    await rememberDefaults(me.uid, conf.settings);
    return {id: ref.id, ...r};
  } catch (e) {
    await ref.delete();
    throw e;
  }
});

export const sheetImportFile = onCall(OPTS, async (req) => {
  const me = await staff(req);
  const d = req.data ?? {};
  const conf = confOf(d, me);
  await guardSubject(conf);
  const r = await writeData(cleanGrid(d.grid), conf, null);
  await rememberDefaults(me.uid, conf.settings);
  logger.info("sheetImportFile", {uid: me.uid, type: conf.type, subject: conf.subjectCode});
  return r;
});

async function ownLink(req: CallableRequest) {
  const me = await staff(req);
  const id = String(req.data?.id ?? "");
  const snap = id ? await db().collection("sheetLinks").doc(id).get() : null;
  if (!snap?.exists) throw new HttpsError("not-found", "Link not found.");
  if (snap.get("ownerUid") !== me.uid && !me.admin) throw new HttpsError("permission-denied", "Only the teacher who linked it can change it.");
  return {id, link: snap.data() as Link};
}

export const sheetSyncNow = onCall(OPTS, async (req) => {
  const {id, link} = await ownLink(req);
  return runAndRecord(id, link);
});

export const sheetUnlink = onCall(OPTS, async (req) => {
  const {id} = await ownLink(req);
  await db().collection("sheetLinks").doc(id).delete();
  return {ok: true};
});

export const sheetSyncAll = onSchedule({schedule: "every 60 minutes", region: REGION, timeoutSeconds: 540, memory: "512MiB", timeZone: "Asia/Kolkata"}, async () => {
  const snap = await db().collection("sheetLinks").get();
  for (const d of snap.docs) {
    try {
      await runAndRecord(d.id, d.data() as Link);
    } catch {
      continue;
    }
  }
  logger.info("sheetSyncAll", {links: snap.size});
});
