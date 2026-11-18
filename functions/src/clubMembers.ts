import {onCall, HttpsError} from "firebase-functions/v2/https";
import {onDocumentUpdated} from "firebase-functions/v2/firestore";
import {getFirestore} from "firebase-admin/firestore";
import {sendExpoPush} from "./expoPush";

type Member = {name?: string; role?: string; uid?: string | null};

const db = () => getFirestore();
const str = (v: unknown, max = 100) => String(v ?? "").trim().slice(0, max);

type RosterRow = {regNo: string; name: string; branch: string; section: string};
let cache: {at: number; rows: RosterRow[]} | null = null;

async function roster(): Promise<RosterRow[]> {
  if (cache && Date.now() - cache.at < 10 * 60000) return cache.rows;
  const snap = await db().collection("roster").select("name", "branch", "section").get();
  const rows = snap.docs.map((d) => ({regNo: d.id, name: str(d.get("name")), branch: str(d.get("branch"), 10), section: str(d.get("section"), 20)}));
  cache = {at: Date.now(), rows};
  return rows;
}

export const clubFindStudent = onCall({region: "asia-south1", maxInstances: 10}, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const clubId = str(req.data?.clubId, 128);
  const q = str(req.data?.q, 60).toLowerCase();
  if (!clubId) throw new HttpsError("invalid-argument", "Missing club.");
  if (q.length < 2) return {rows: []};
  const [club, me] = await Promise.all([
    db().collection("clubs").doc(clubId).get(),
    db().collection("users").doc(req.auth.uid).get(),
  ]);
  if (!club.exists) throw new HttpsError("not-found", "Club not found.");
  const role = me.get("role");
  const email = str(me.get("email") ?? req.auth.token.email, 160).toLowerCase();
  const extra = ((club.get("additionalLeadEmails") ?? []) as string[]).map((e) => String(e).toLowerCase());
  const allowed = role === "admin" || me.get("isAdmin") === true || role === "faculty" ||
    club.get("leadUid") === req.auth.uid || (!!email && (str(club.get("leadEmail"), 160).toLowerCase() === email || extra.includes(email)));
  if (!allowed) throw new HttpsError("permission-denied", "Only this club's leads can add members.");
  const rows = (await roster())
    .filter((r) => r.regNo.toLowerCase().includes(q) || r.name.toLowerCase().includes(q))
    .slice(0, 15);
  const claims = rows.length ? await db().getAll(...rows.map((r) => db().collection("enrollmentClaims").doc(r.regNo))) : [];
  return {
    rows: rows.map((r, i) => ({...r, uid: str(claims[i]?.get("uid"), 128) || null})),
  };
});

export const sendClubMemberPush = onDocumentUpdated("clubs/{clubId}", async (event) => {
  const before = (event.data?.before.get("coreMembers") ?? []) as Member[];
  const after = (event.data?.after.get("coreMembers") ?? []) as Member[];
  const clubName = str(event.data?.after.get("name")) || "your club";
  const was = new Map(before.filter((m) => m.uid).map((m) => [String(m.uid), str(m.role, 40)]));
  const changes = after
    .filter((m) => m.uid)
    .map((m) => ({uid: String(m.uid), role: str(m.role, 40) || "Core member", old: was.get(String(m.uid))}))
    .filter((m) => m.old === undefined || m.old !== m.role);
  if (changes.length === 0) return;
  const users = await db().getAll(...changes.map((c) => db().collection("users").doc(c.uid)));
  await Promise.all(changes.map(async (c, i) => {
    const u = users[i];
    if (!u?.exists) return;
    const tokens = new Set<string>();
    const one = u.get("expoPushToken");
    if (typeof one === "string" && one) tokens.add(one);
    const many = u.get("expoPushTokens");
    if (Array.isArray(many)) many.forEach((t) => typeof t === "string" && t && tokens.add(t));
    const body = c.old === undefined ? `You've been added to ${clubName} as ${c.role}.` : `Your role in ${clubName} is now ${c.role}.`;
    await sendExpoPush(Array.from(tokens), clubName, body, "sendClubMemberPush", {screen: "ClubDetail", clubId: event.params.clubId, clubName});
  }));
});
