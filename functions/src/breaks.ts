// Works out runs of days without classes, so a long break gets one message instead of one every morning.

/** Runs with at least this many no-class days count as a break. Shorter ones are ordinary holidays. */
const BREAK_DAYS = 4;
const MAX_RUN = 200;

export type ReasonFor = (iso: string) => string | null;

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const isWeekend = (iso: string) => [0, 6].includes(new Date(`${iso}T00:00:00Z`).getUTCDay());

export function prettyDay(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", {weekday: "short", day: "numeric", month: "short", timeZone: "UTC"});
}

/** The no-class days joined to this one. A weekend between two of them doesn't end the run. */
function runAround(iso: string, reasonFor: ReasonFor): {days: string[]; resumes: string} {
  const days = [iso];
  let resumes = iso;
  for (const step of [-1, 1]) {
    let at = iso;
    for (let i = 0; i < MAX_RUN; i++) {
      at = addDays(at, step);
      if (reasonFor(at)) {
        if (step < 0) days.unshift(at);
        else days.push(at);
      } else if (!isWeekend(at)) break;
    }
    if (step > 0) resumes = at;
  }
  return {days, resumes};
}

/** This morning's message, or null when it isn't a holiday or everyone was already told about the break. */
export function noClassMessage(today: string, reasonFor: ReasonFor): {title: string; body: string} | null {
  const reason = reasonFor(today);
  if (!reason) return null;
  const {days, resumes} = runAround(today, reasonFor);
  if (days.length < BREAK_DAYS) return {title: "No classes today", body: `Holiday today: ${reason}.`};
  if (days[0] !== today) return null;

  const counts = new Map<string, number>();
  days.forEach((d) => counts.set(reasonFor(d)!, (counts.get(reasonFor(d)!) ?? 0) + 1));
  const name = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0];
  return {title: `${name} starts today`, body: `No classes until ${prettyDay(days[days.length - 1])}. Classes resume ${prettyDay(resumes)}.`};
}
