const { db, FieldValue, APPLY, run } = require("./lib/admin");

const LEGEND = {
  "K.D.": "Kaustubh Dhondge", "R.K.": "Ritesh Kumar", "RRP": "Reema Patel", "P.S.": "Pradeep Singh",
  "R.N": "Rachit Nimavat", "D.N": "Nidhi Desai", "PJM": "Prathana Jagat Mehta", "N B": "Nayan Behera",
  "A.D": "Abisek Dahal", "D.R.": "Diksha Rangwani", "T.G.": "Trupti Gondaliya", "K.Y.": "Khamosh Yadav",
  "SRS": "Sudeep Sharma", "SVR": "Sivavenkateswara Rao V.", "VAP": "Priyadarshini CVA", "H.G.": "Hemant Goklani",
  "T.D.": "Tanmay Dubey", "S.M.": "Shikha Maurya", "L.C.": "Lokendra Chouhan", "AN": "Neelima Agrawal",
  "MR": "Manish Rai", "DP": "Dhiraj K. Patel", "RDM": "Rahul D. Mishra", "RK": "Rahul K Patel",
  "SR": "Sejal K Rathod", "AT": "Anandatheertan Srinivasan", "BP": "Bikash Patra", "ND": "Nishad Deshpande",
  "APS": "Anand Pratap Singh", "AP": "Aarti Patle", "VP": "Vijay K Patel", "SKS": "Sameer Kumar Singh",
};

const tokens = (n) => String(n || "").toLowerCase().replace(/\b(dr|prof|mr|mrs|ms|shri|smt)\b\.?/g, " ").replace(/[^a-z\s]/g, " ").split(/\s+/).filter((t) => t.length > 1);

run(async () => {
  const ref = db.collection("config").doc("facultyLegend");
  const cur = await ref.get();
  if (cur.exists) console.log(`The live list already has ${Object.keys(cur.get("map") || {}).length} entries. It will be merged, not replaced.`);
  const map = { ...(cur.get("map") || {}) };
  const by = { ...(cur.get("by") || {}) };
  for (const [k, v] of Object.entries(LEGEND)) if (!map[k]) map[k] = v;
  const allow = await db.collection("allowlist").where("role", "==", "faculty").get();
  const links = [];
  for (const d of allow.docs) {
    const mine = tokens(d.get("name"));
    if (mine.length < 2 || d.get("initials")) continue;
    const hits = Object.entries(map).filter(([k, full]) => {
      if (by[k]) return false;
      const theirs = tokens(full);
      const common = theirs.filter((t) => mine.includes(t)).length;
      return common >= 2;
    });
    if (hits.length === 1) links.push({ email: d.id, initials: hits[0][0], name: d.get("name") });
  }
  console.log(`Entries: ${Object.keys(map).length}`);
  console.log(`Linked to teacher accounts by name: ${links.length}`);
  links.forEach((l) => console.log(`  ${l.initials.padEnd(6)} ${l.name} <${l.email}>`));
  if (!APPLY) return;
  for (const l of links) {
    by[l.initials] = l.email;
    await db.collection("allowlist").doc(l.email).update({ initials: l.initials });
  }
  await ref.set({ map, by, updatedAt: FieldValue.serverTimestamp() });
  console.log("Saved.");
});
