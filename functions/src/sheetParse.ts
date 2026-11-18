export type Grid = string[][];

export const ROLL = /^(UG|PG)\d{2}[A-Z]{2,5}\d{3,4}$/;
const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};
const PRESENT_DEFAULT = ["P", "PR", "PRESENT", "Y", "YES", "✓", "✔", "√", "TRUE"];
const ABSENT_DEFAULT = ["A", "AB", "ABS", "ABSENT", "N", "NO", "✗", "✘", "×", "FALSE"];
const LEAVE_DEFAULT = ["L", "ML", "OD", "DL", "LEAVE", "ON DUTY", "MEDICAL"];
const SKIP_HEADER = /total|%|percent|attended|held|conducted|count|sum|avg|average|grand|aggregate|eligib|remark/i;
const ID_HEADER = /^(s\.?\s*no|sr\.?\s*no|sl\.?\s*no|serial|#|roll|enrol|reg|name|student)/i;

export type Settings = {
  orientation?: "rows" | "cols" | null;
  headerRow?: number | null;
  idCol?: number | null;
  idKind?: "roll" | "name" | null;
  firstCol?: number | null;
  lastCol?: number | null;
  present?: string[] | null;
  absent?: string[] | null;
  blank?: "auto" | "present" | "absent";
  leave?: "present" | "absent";
  exclude?: number[];
};

export const cell = (g: Grid, r: number, c: number) => String(g[r]?.[c] ?? "").replace(/\s+/g, " ").trim();
export const colLetter = (c: number) => {
  let s = "";
  let n = c + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};
export const colIndex = (letter: string) => letter.toUpperCase().replace(/[^A-Z]/g, "").split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
const monthOf = (t: string) => {
  const w = t.toLowerCase().replace(/[^a-z]/g, "");
  return MONTHS[w] ?? MONTHS[w.slice(0, 4)] ?? MONTHS[w.slice(0, 3)];
};
const num = (t: string) => (t !== "" && !isNaN(Number(t)) ? Number(t) : null);
const up = (t: string) => t.trim().toUpperCase();
export const normName = (t: string) => t.toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();

export function shapeGrid(raw: Grid, s: Settings): {g: Grid; flipped: boolean} {
  const g = raw.map((r) => r.map((c) => String(c ?? "").replace(/\s+/g, " ").trim()));
  const flip = s.orientation === "cols" || (s.orientation !== "rows" && looksFlipped(g));
  if (!flip) return {g, flipped: false};
  const w = Math.max(0, ...g.map((r) => r.length));
  return {g: Array.from({length: w}, (_, c) => g.map((r) => r[c] ?? "")), flipped: true};
}

function looksFlipped(g: Grid): boolean {
  const w = Math.max(0, ...g.map((r) => r.length));
  let bestCol = 0;
  for (let c = 0; c < w; c++) bestCol = Math.max(bestCol, g.filter((r) => ROLL.test(up(r[c] ?? ""))).length);
  let bestRow = 0;
  for (const r of g) bestRow = Math.max(bestRow, r.filter((t) => ROLL.test(up(t))).length);
  return bestRow >= 3 && bestRow > bestCol * 1.5;
}

export type Layout = {
  idCol: number;
  idKind: "roll" | "name";
  nameCol: number | null;
  dataRows: number[];
  width: number;
};

const texty = (t: string) => /^[A-Za-z][A-Za-z .'-]{2,}$/.test(t) && !monthOf(t) && !ID_HEADER.test(t) && t.split(" ").length <= 6;

export function findLayout(g: Grid, s: Settings): Layout | null {
  const width = Math.max(0, ...g.map((r) => r.length));
  const rollCount = (c: number) => g.filter((r) => ROLL.test(up(r[c] ?? ""))).length;
  let idCol = s.idCol ?? -1;
  let idKind: "roll" | "name" = s.idKind ?? "roll";
  if (idCol < 0) {
    let best = 0;
    for (let c = 0; c < width; c++) {
      const n = rollCount(c);
      if (n > best) {
        best = n; idCol = c;
      }
    }
    if (best >= 2) idKind = "roll";
    else {
      idCol = -1;
      let bestN = 0;
      for (let c = 0; c < Math.min(width, 8); c++) {
        const n = g.filter((r) => texty(r[c] ?? "")).length;
        if (n > bestN) {
          bestN = n; idCol = c;
        }
      }
      if (bestN < 2) return null;
      idKind = "name";
    }
  } else if (!s.idKind) idKind = rollCount(idCol) >= 2 ? "roll" : "name";

  const startRow = s.headerRow != null && s.headerRow >= 0 ? s.headerRow + 1 : 0;
  const dataRows: number[] = [];
  for (let r = startRow; r < g.length; r++) {
    const t = cell(g, r, idCol);
    if (idKind === "roll" ? ROLL.test(up(t)) : texty(t)) dataRows.push(r);
  }
  if (dataRows.length < 2) return null;
  let nameCol: number | null = null;
  if (idKind === "roll") {
    for (const c of [idCol + 1, idCol - 1, idCol + 2]) {
      if (c < 0 || c >= width) continue;
      if (dataRows.filter((r) => texty(cell(g, r, c))).length >= dataRows.length * 0.6) {
        nameCol = c; break;
      }
    }
  }
  return {idCol, idKind, nameCol, dataRows, width};
}

export type Tokens = {present: Set<string>; absent: Set<string>; leave: Set<string>};
export function tokensOf(s: Settings): Tokens {
  const list = (v: string[] | null | undefined, d: string[]) => new Set((v && v.length ? v : d).map(up));
  return {present: list(s.present, PRESENT_DEFAULT), absent: list(s.absent, ABSENT_DEFAULT), leave: new Set(LEAVE_DEFAULT)};
}

export type Mark = "present" | "absent" | "leave" | "blank" | "other";
export const markOf = (t: string, k: Tokens): Mark => {
  const v = up(t);
  if (!v) return "blank";
  if (k.absent.has(v)) return "absent";
  if (k.present.has(v)) return "present";
  if (k.leave.has(v)) return "leave";
  return "other";
};

export const headerOf = (g: Grid, L: Layout, c: number, s: Settings) => {
  if (s.headerRow != null && s.headerRow >= 0) return cell(g, s.headerRow, c);
  for (let r = L.dataRows[0] - 1; r >= 0; r--) {
    const t = cell(g, r, c);
    if (t) return t;
  }
  return "";
};

const inRange = (c: number, s: Settings) =>
  (s.firstCol == null || s.firstCol < 0 || c >= s.firstCol) && (s.lastCol == null || s.lastCol < 0 || c <= s.lastCol) && !(s.exclude ?? []).includes(c);

export function attendanceCandidates(g: Grid, L: Layout, s: Settings, k: Tokens): number[] {
  const out: number[] = [];
  const binary = (c: number) => {
    const vals = L.dataRows.map((r) => cell(g, r, c)).filter(Boolean);
    return vals.length > 0 && vals.every((v) => v === "0" || v === "1");
  };
  const forced = s.firstCol != null && s.firstCol >= 0;
  for (let c = 0; c < L.width; c++) {
    if (c === L.idCol || c === L.nameCol || !inRange(c, s)) continue;
    if (SKIP_HEADER.test(headerOf(g, L, c, s))) continue;
    const filled = L.dataRows.filter((r) => cell(g, r, c) !== "");
    if (!filled.length) {
      if (forced) out.push(c);
      continue;
    }
    const known = binary(c) ? filled.length : filled.filter((r) => markOf(cell(g, r, c), k) !== "other").length;
    if (known >= filled.length * 0.8 && (forced || filled.length >= L.dataRows.length * 0.3)) out.push(c);
  }
  return out;
}

export type DateCol = { col: number; date: string; lecture: number };

const pad = (n: number) => String(n).padStart(2, "0");
const valid = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 2000 && y < 2100;

export function dateFromText(t: string, yearFor: (m: number) => number): string | null {
  const x = t.trim();
  if (!x) return null;
  const serial = num(x);
  if (serial !== null && serial > 40000 && serial < 60000) {
    return new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000).toISOString().slice(0, 10);
  }
  let m = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(x);
  if (m && valid(+m[1], +m[2], +m[3])) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(x);
  if (m) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    let d = +m[1];
    let mo = +m[2];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    if (valid(y, mo, d)) return `${y}-${pad(mo)}-${pad(d)}`;
  }
  m = /(\d{1,2})(?:st|nd|rd|th)?[\s/.,-]*([A-Za-z]{3,9})\.?(?:[\s/.,-]*(\d{2,4}))?/.exec(x);
  if (m && monthOf(m[2])) {
    const mo = monthOf(m[2])!;
    const y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : yearFor(mo);
    if (valid(y, mo, +m[1])) return `${y}-${pad(mo)}-${pad(+m[1])}`;
  }
  m = /([A-Za-z]{3,9})\.?[\s/.,-]*(\d{1,2})(?:st|nd|rd|th)?(?:[\s/.,-]+(\d{4}))?/.exec(x);
  if (m && monthOf(m[1])) {
    const mo = monthOf(m[1])!;
    const y = m[3] ? +m[3] : yearFor(mo);
    if (valid(y, mo, +m[2])) return `${y}-${pad(mo)}-${pad(+m[2])}`;
  }
  m = /(?:^|\D)(\d{1,2})[/.-](\d{1,2})(?:\D|$)/.exec(x);
  if (m) {
    let d = +m[1];
    let mo = +m[2];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    if (valid(yearFor(mo), mo, d)) return `${yearFor(mo)}-${pad(mo)}-${pad(d)}`;
  }
  return null;
}

export function attendanceColumns(g: Grid, L: Layout, s: Settings, startYear: number): { cols: DateCol[]; skipped: number[]; dateRow: number | null } {
  const k = tokensOf(s);
  const markCols = attendanceCandidates(g, L, s, k);
  const first = L.dataRows[0];
  const yearFor = (m: number) => (m >= 7 ? startYear : startYear + 1);
  const rows = s.headerRow != null && s.headerRow >= 0 ? [s.headerRow] : Array.from({length: first}, (_, i) => first - 1 - i);

  let monthRow = -1;
  let monthHits = 0;
  for (let r = 0; r < first; r++) {
    const hits = (g[r] ?? []).filter((t) => {
      const v = String(t ?? "").trim();
      return v.length <= 14 && monthOf(v) !== undefined && !/\d/.test(v);
    }).length;
    if (hits > monthHits) {
      monthHits = hits; monthRow = r;
    }
  }

  let dayRow = -1;
  for (const r of rows) {
    if (r === monthRow) continue;
    const vals = markCols.map((c) => num(cell(g, r, c)));
    const days = vals.filter((v) => v !== null && Number.isInteger(v) && v >= 1 && v <= 31).length;
    const sequence = vals.every((v, i) => v === i + 1);
    if (markCols.length && days >= markCols.length * 0.6 && !sequence) {
      dayRow = r; break;
    }
  }

  const out: DateCol[] = [];
  const skipped: number[] = [];
  const seen = new Map<string, number>();
  let lastMonth: number | undefined;
  let lastDay = 0;
  let usedRow: number | null = null;
  for (const c of markCols) {
    let date: string | null = null;
    for (const r of rows) {
      if (r === monthRow) continue;
      const t = cell(g, r, c);
      if (!t) continue;
      if (r === dayRow) {
        const d = num(t);
        if (d !== null && Number.isInteger(d) && d >= 1 && d <= 31) {
          let m: number | undefined;
          if (monthRow >= 0) for (let q = c; q >= 0 && m === undefined; q--) m = monthOf(cell(g, monthRow, q));
          if (m === undefined && lastMonth !== undefined) m = d < lastDay ? (lastMonth % 12) + 1 : lastMonth;
          if (m !== undefined) {
            date = `${yearFor(m)}-${pad(m)}-${pad(d)}`; usedRow = r; break;
          }
          continue;
        }
      }
      const found = dateFromText(t, yearFor);
      if (found) {
        date = found; usedRow = r; break;
      }
    }
    if (!date) {
      skipped.push(c); continue;
    }
    const [, mm, dd] = date.split("-").map(Number);
    lastMonth = mm;
    lastDay = dd;
    const n = (seen.get(date) ?? 0) + 1;
    seen.set(date, n);
    out.push({col: c, date, lecture: n});
  }
  return {cols: out, skipped, dateRow: usedRow};
}

export function guessBlank(g: Grid, L: Layout, cols: number[], k: Tokens): "present" | "absent" {
  let p = 0;
  let a = 0;
  for (const c of cols) {
    for (const r of L.dataRows) {
      const t = cell(g, r, c);
      const m = markOf(t, k);
      if (m === "present" || t === "1") p++;
      else if (m === "absent" || t === "0") a++;
    }
  }
  return p > 0 && a === 0 ? "absent" : "present";
}

export function isAbsentCell(t: string, k: Tokens, blank: "present" | "absent", leave: "present" | "absent"): boolean {
  const v = up(t);
  if (v === "0") return true;
  if (v === "1") return false;
  const m = markOf(t, k);
  if (m === "absent") return true;
  if (m === "blank") return blank === "absent";
  if (m === "leave") return leave === "absent";
  return false;
}

export type MarkCol = { col: number; header: string; maxSeen: number; fromSheet: boolean; filled: number };

export function marksColumns(g: Grid, L: Layout, s: Settings): MarkCol[] {
  const first = L.dataRows[0];
  const k = tokensOf(s);
  let maxRow: number | null = null;
  for (let r = 0; r < first; r++) {
    if ((g[r] ?? []).slice(0, Math.max(L.idCol + 3, 4)).some((t) => /^(max|out of|full|mm\b|maximum|total marks)/i.test(String(t ?? "").trim()))) {
      maxRow = r; break;
    }
  }
  const out: MarkCol[] = [];
  for (let c = 0; c < L.width; c++) {
    if (c === L.idCol || c === L.nameCol || !inRange(c, s)) continue;
    const vals = L.dataRows.map((r) => cell(g, r, c)).filter((t) => t !== "");
    if (vals.length < L.dataRows.length * 0.3) continue;
    const nums = vals.filter((t) => num(t) !== null);
    const abs = vals.filter((t) => markOf(t, k) === "absent");
    if (nums.length + abs.length < vals.length * 0.85 || !nums.length) continue;
    let header = "";
    if (s.headerRow != null && s.headerRow >= 0) header = cell(g, s.headerRow, c);
    else for (let r = first - 1; r >= 0 && !header; r--) if (r !== maxRow) header = cell(g, r, c);
    if (!header || ID_HEADER.test(header) || SKIP_HEADER.test(header)) continue;
    if (nums.every((t, i) => Number(t) === i + 1)) continue;
    const declared = maxRow !== null ? num(cell(g, maxRow, c)) : null;
    out.push({col: c, header, maxSeen: declared ?? Math.max(...nums.map(Number)), fromSheet: declared !== null, filled: vals.length});
  }
  return out;
}

export type Student = {regNo: string; name: string; branch: string; section: string | null};

export function matchIds(g: Grid, L: Layout, students: Student[]): {byRow: Map<number, string>; unmatched: string[]} {
  const byRow = new Map<number, string>();
  const unmatched: string[] = [];
  if (L.idKind === "roll") {
    const set = new Set(students.map((s) => s.regNo));
    for (const r of L.dataRows) {
      const reg = up(cell(g, r, L.idCol));
      if (!students.length || set.has(reg)) byRow.set(r, reg);
      else unmatched.push(reg);
    }
    return {byRow, unmatched};
  }
  const exact = new Map<string, string[]>();
  const sorted = new Map<string, string[]>();
  const add = (m: Map<string, string[]>, key: string, reg: string) => m.set(key, [...(m.get(key) ?? []), reg]);
  for (const s of students) {
    const n = normName(s.name);
    add(exact, n, s.regNo);
    add(sorted, n.split(" ").sort().join(" "), s.regNo);
  }
  const used = new Set<string>();
  for (const r of L.dataRows) {
    const raw = cell(g, r, L.idCol);
    const n = normName(raw);
    let hit = exact.get(n);
    if (!hit || hit.length !== 1) hit = sorted.get(n.split(" ").sort().join(" "));
    if (!hit || hit.length !== 1) {
      const parts = n.split(" ");
      const cands = students.filter((s) => {
        const sn = normName(s.name).split(" ");
        return parts.length >= 2 && sn[0] === parts[0] && sn[sn.length - 1].startsWith(parts[parts.length - 1].slice(0, 3));
      });
      hit = cands.length === 1 ? [cands[0].regNo] : undefined;
    }
    if (hit && hit.length === 1 && !used.has(hit[0])) {
      used.add(hit[0]);
      byRow.set(r, hit[0]);
    } else unmatched.push(raw);
  }
  return {byRow, unmatched};
}

export function suggestComponent(header: string): string {
  const h = header.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const n = /(\d+)/.exec(h)?.[1];
  if (/quiz|test|qz|\bct\b/.test(h)) return `quiz-${n && Number(n) <= 4 ? n : "1"}`;
  if (/mid|\bmse\b/.test(h)) return "mid-sem";
  if (/end|final|\bese\b/.test(h)) return "end-sem";
  if (/assign/.test(h)) return n && n !== "1" ? `assignment-${n}` : "assignment";
  if (/tut/.test(h)) return "tutorial";
  if (/lab|pract/.test(h)) return "lab";
  if (/project/.test(h)) return "project";
  if (/viva/.test(h)) return "viva";
  return "";
}

export function suggestMax(maxSeen: number): number {
  for (const m of [5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 100]) if (maxSeen <= m) return m;
  return Math.ceil(maxSeen);
}
