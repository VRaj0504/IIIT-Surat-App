const { db, FieldValue, APPLY, run } = require("./lib/admin");

const SUBJECTS = [
 {
  "branch": "CSE",
  "semester": 1,
  "code": "CS101",
  "name": "Fundamentals of Computers & Programming",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 1,
  "code": "EC102",
  "name": "Digital Design",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 1,
  "code": "AS103",
  "name": "Engineering Physics",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 1,
  "code": "AS104",
  "name": "Engineering Mathematics",
  "credits": 3
 },
 {
  "branch": "CSE",
  "semester": 1,
  "code": "EC105",
  "name": "ICT Workshop - I",
  "credits": 2
 },
 {
  "branch": "CSE",
  "semester": 1,
  "code": "EC106",
  "name": "Engineering Circuit Analysis",
  "credits": 2
 },
 {
  "branch": "CSE",
  "semester": 1,
  "code": "HM107",
  "name": "Indian Constitution",
  "credits": 2
 },
 {
  "branch": "CSE",
  "semester": 2,
  "code": "CS201",
  "name": "Data Structure and Algorithm",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 2,
  "code": "EC202",
  "name": "Electronic Devices and Circuits",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 2,
  "code": "CS203",
  "name": "Computer Architecture & Organisation",
  "credits": 3
 },
 {
  "branch": "CSE",
  "semester": 2,
  "code": "AS204",
  "name": "Discrete Mathematics",
  "credits": 3
 },
 {
  "branch": "CSE",
  "semester": 2,
  "code": "CS205",
  "name": "ICT Workshop - II",
  "credits": 2
 },
 {
  "branch": "CSE",
  "semester": 2,
  "code": "HM206",
  "name": "Yoga Practice",
  "credits": 2
 },
 {
  "branch": "CSE",
  "semester": 3,
  "code": "CS301",
  "name": "Operating System",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 3,
  "code": "CS302",
  "name": "Database Management Systems",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 3,
  "code": "CS303",
  "name": "Programming for Problem Solving",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 3,
  "code": "CS304",
  "name": "Automata & Formal Languages",
  "credits": 3
 },
 {
  "branch": "CSE",
  "semester": 3,
  "code": "AS305",
  "name": "Probability & Statistical Analysis",
  "credits": 3
 },
 {
  "branch": "CSE",
  "semester": 3,
  "code": "HM306",
  "name": "Economics & Business Management",
  "credits": 2
 },
 {
  "branch": "CSE",
  "semester": 4,
  "code": "CS401",
  "name": "Software Engineering",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 4,
  "code": "CS402",
  "name": "Computer Networks",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 4,
  "code": "CS403",
  "name": "System Software",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 4,
  "code": "CS404",
  "name": "Object Oriented Technology",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 4,
  "code": "CS405",
  "name": "Design Analysis and Algorithm",
  "credits": 3
 },
 {
  "branch": "CSE",
  "semester": 4,
  "code": "EC407",
  "name": "Analog & Digital Communication",
  "credits": 3
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "CS601",
  "name": "Machine Learning",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "CS602",
  "name": "Information Security",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "CS603",
  "name": "Web Engineering",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "CS604",
  "name": "Mini Project",
  "credits": 3
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "CS621",
  "name": "Cloud Computing & Big Data Infrastructure",
  "credits": 3,
  "elective": "E-2"
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "CS622",
  "name": "Introduction to Game Design",
  "credits": 3,
  "elective": "E-2"
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "CS623",
  "name": "Human Computer Interface",
  "credits": 3,
  "elective": "E-2"
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "CS624",
  "name": "Data Mining and Data Warehousing",
  "credits": 3,
  "elective": "E-2"
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "CS625",
  "name": "Wireless Sensor Networks",
  "credits": 3,
  "elective": "E-2"
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "EC621",
  "name": "Sensors & Instrumentation",
  "credits": 3,
  "elective": "E-2"
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "EC622",
  "name": "Embedded Systems",
  "credits": 3,
  "elective": "E-2"
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "CS631",
  "name": "Augmented & Virtual Reality",
  "credits": 3,
  "elective": "E-3"
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "CS632",
  "name": "Cognitive Psychology",
  "credits": 3,
  "elective": "E-3"
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "CS633",
  "name": "Hardware Security",
  "credits": 3,
  "elective": "E-3"
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "CS634",
  "name": "Advanced Internet Technologies",
  "credits": 3,
  "elective": "E-3"
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "CS635",
  "name": "Linux Administration and Programming",
  "credits": 3,
  "elective": "E-3"
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "CS636",
  "name": "Bioinformatics",
  "credits": 3,
  "elective": "E-3"
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "CS637",
  "name": "Computing Technology",
  "credits": 3,
  "elective": "E-3"
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "EC631",
  "name": "Information Theory & Coding",
  "credits": 3,
  "elective": "E-3"
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "EC632",
  "name": "Digital Signal Processors",
  "credits": 3,
  "elective": "E-3"
 },
 {
  "branch": "CSE",
  "semester": 6,
  "code": "EC633",
  "name": "Robotics and Humanoids",
  "credits": 3,
  "elective": "E-3"
 },
 {
  "branch": "CSE",
  "semester": 8,
  "code": "CS801",
  "name": "B.Tech. Project",
  "credits": 20
 },
 {
  "branch": "CSE",
  "semester": 5,
  "code": "CS501",
  "name": "Data Science",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 5,
  "code": "CS502",
  "name": "Computer Graphics",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 5,
  "code": "CS503",
  "name": "High Performance Computing",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 5,
  "code": "CS504",
  "name": "Cloud Computing & Big Data Infrastructure",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 5,
  "code": "HM505",
  "name": "Innovation & Entrepreneurship",
  "credits": 2
 },
 {
  "branch": "CSE",
  "semester": 5,
  "code": "CS514",
  "name": "Fuzzy & Neural Networks",
  "credits": 3
 },
 {
  "branch": "CSE",
  "semester": 5,
  "code": "EC513",
  "name": "Hardware Description Languages",
  "credits": 3
 },
 {
  "branch": "ECE",
  "semester": 5,
  "code": "EC501",
  "name": "Wireless Communication",
  "credits": 4
 },
 {
  "branch": "ECE",
  "semester": 5,
  "code": "EC502",
  "name": "Nanoscale Device Engineering",
  "credits": 4
 },
 {
  "branch": "ECE",
  "semester": 5,
  "code": "EC503",
  "name": "Image Processing & Computer Vision",
  "credits": 4
 },
 {
  "branch": "ECE",
  "semester": 5,
  "code": "CS504",
  "name": "Cloud Computing & Big Data Infrastructure",
  "credits": 4
 },
 {
  "branch": "ECE",
  "semester": 5,
  "code": "HM505",
  "name": "Innovation & Entrepreneurship",
  "credits": 2
 },
 {
  "branch": "ECE",
  "semester": 5,
  "code": "CS514",
  "name": "Fuzzy & Neural Networks",
  "credits": 3
 },
 {
  "branch": "ECE",
  "semester": 5,
  "code": "EC513",
  "name": "Hardware Description Languages",
  "credits": 3
 },
 {
  "branch": "CSE",
  "semester": 7,
  "code": "CS701",
  "name": "Artificial Intelligence",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 7,
  "code": "CS743",
  "name": "Deep Learning",
  "credits": 3
 },
 {
  "branch": "CSE",
  "semester": 7,
  "code": "CS742",
  "name": "Cyber Security",
  "credits": 3
 },
 {
  "branch": "CSE",
  "semester": 7,
  "code": "CS702",
  "name": "Natural Language Processing",
  "credits": 4
 },
 {
  "branch": "CSE",
  "semester": 7,
  "code": "EC761",
  "name": "Internet of Things",
  "credits": 3
 },
 {
  "branch": "CSE",
  "semester": 7,
  "code": "CS753",
  "name": "Computer Ethics & Public Policy",
  "credits": 3
 },
 {
  "branch": "ECE",
  "semester": 7,
  "code": "CS701",
  "name": "Artificial Intelligence",
  "credits": 4
 },
 {
  "branch": "ECE",
  "semester": 7,
  "code": "CS743",
  "name": "Deep Learning",
  "credits": 3
 },
 {
  "branch": "ECE",
  "semester": 7,
  "code": "CS742",
  "name": "Cyber Security",
  "credits": 3
 },
 {
  "branch": "ECE",
  "semester": 7,
  "code": "EC702",
  "name": "Electric Vehicle Technology",
  "credits": 4
 },
 {
  "branch": "ECE",
  "semester": 7,
  "code": "EC761",
  "name": "Internet of Things",
  "credits": 3
 },
 {
  "branch": "ECE",
  "semester": 7,
  "code": "CS753",
  "name": "Computer Ethics & Public Policy",
  "credits": 3
 }
];

const LAST_OLD_BATCH = 2024;
const batchInSemester = (sem) => {
  const ist = new Date(Date.now() + 5.5 * 3600000);
  const odd = ist.getUTCMonth() >= 6;
  const step = Math.floor((sem - 1) / 2);
  return odd ? ist.getUTCFullYear() - step : ist.getUTCFullYear() - 1 - step;
};
const norm = (c) => String(c || "").replace(/\s+/g, "").toUpperCase();

run(async () => {
  console.log(`Step 1: ${SUBJECTS.length} subjects for the 2023 scheme (CSE all semesters, ECE semesters 5 and 7).`);
  const ids = SUBJECTS.map((s) => `${s.branch}_${s.semester}_${s.code}_2023`);
  const existing = await db.getAll(...ids.map((id) => db.collection("curriculum").doc(id)));
  const fresh = existing.filter((d) => !d.exists).length;
  console.log(`  New: ${fresh}, already there (will be refreshed): ${SUBJECTS.length - fresh}`);

  const byKey = new Map();
  for (const s of SUBJECTS) byKey.set(`${s.branch}|${s.semester}|${norm(s.code)}`, s.name);

  console.log("\nStep 2: subject names in timetables of classes on the 2023 scheme");
  const tts = await db.collection("timetable").get();
  const fixes = [];
  for (const d of tts.docs) {
    const t = d.data();
    const sem = Number(t.semester);
    if (!sem || batchInSemester(sem) > LAST_OLD_BATCH) continue;
    const branch = String(t.branch || "").toUpperCase() === "MNC" ? "CSE" : String(t.branch || "").toUpperCase();
    let changed = 0;
    const days = (t.days || []).map((day) => ({
      ...day,
      slots: (day.slots || []).map((slot) => {
        const want = byKey.get(`${branch}|${sem}|${norm(slot.subjectCode)}`);
        if (want && want !== slot.subjectName) {
          console.log(`  ${d.id}  ${day.day} ${slot.startTime}  ${slot.subjectCode}: "${slot.subjectName}" -> "${want}"`);
          changed++;
          return { ...slot, subjectName: want };
        }
        return slot;
      }),
    }));
    if (changed) fixes.push({ ref: d.ref, days, changed });
  }
  console.log(`  ${fixes.length} timetable(s), ${fixes.reduce((a, f) => a + f.changed, 0)} slot(s) to fix.`);

  if (!APPLY) return;
  for (let i = 0; i < SUBJECTS.length; i += 400) {
    const batch = db.batch();
    SUBJECTS.slice(i, i + 400).forEach((s) => batch.set(db.collection("curriculum").doc(`${s.branch}_${s.semester}_${s.code}_2023`), { ...s, scheme: "2023" }));
    await batch.commit();
  }
  for (const f of fixes) await f.ref.update({ days: f.days, updatedAt: FieldValue.serverTimestamp() });
  console.log("\nSaved.");
});
