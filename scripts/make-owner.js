const { db, auth, FieldValue, arg, APPLY, userByEmail, run } = require("./lib/admin");

run(async () => {
  const email = String(arg(0) || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.log("Usage: node scripts/make-owner.js you@gmail.com [--apply]");
    process.exit(1);
  }
  let user = await userByEmail(email);
  console.log(user ? `Account found: ${email} (${user.uid})` : `No account yet for ${email}. One will be created.`);
  const owner = await db.collection("adminMeta").doc("owner").get();
  if (owner.exists) console.log(`Current owner: ${owner.get("email")}`);
  if (!APPLY) return;
  if (!user) user = await auth.createUser({ email, emailVerified: true, displayName: "CollegeGo Admin" });
  const ref = db.collection("users").doc(user.uid);
  const cur = await ref.get();
  if (cur.exists && cur.get("role") === "student") throw new Error("That is a student account. Use a separate Gmail for admin.");
  await ref.set({ uid: user.uid, email, name: cur.get("name") || user.displayName || "CollegeGo Admin", role: cur.exists ? cur.get("role") : "admin", isAdmin: true, ...(cur.exists ? {} : { createdAt: FieldValue.serverTimestamp() }) }, { merge: true });
  await db.collection("adminMeta").doc("owner").set({ email, uid: user.uid, setAt: FieldValue.serverTimestamp() });
  await db.collection("adminLog").add({ at: FieldValue.serverTimestamp(), by: "script", byEmail: "make-owner.js", byName: "Setup script", op: "owner.set", target: email, detail: {} });
  console.log(`Done. ${email} is the owner. Sign in to the faculty portal with "Admin sign-in".`);
});
