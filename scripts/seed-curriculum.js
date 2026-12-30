const { db, FieldValue, APPLY, run } = require("./lib/admin");

const CSE = {
 "2025": [
  {
   "semester": 1,
   "code": "CS101",
   "name": "Fundamentals of Computer & C Programming",
   "credits": 4
  },
  {
   "semester": 1,
   "code": "AS101",
   "name": "Engineering Physics",
   "credits": 4
  },
  {
   "semester": 1,
   "code": "MS101",
   "name": "Engineering Mathematics",
   "credits": 4
  },
  {
   "semester": 1,
   "code": "AS102",
   "name": "Fundamentals of Biological Sciences",
   "credits": 2
  },
  {
   "semester": 1,
   "code": "EC101",
   "name": "ICT Workshop - I",
   "credits": 2
  },
  {
   "semester": 1,
   "code": "EC102",
   "name": "Introduction to Electrical Engineering",
   "credits": 3
  },
  {
   "semester": 1,
   "code": "HS101",
   "name": "Communication Skills and Personality Development",
   "credits": 2
  },
  {
   "semester": 2,
   "code": "CS201",
   "name": "Data Structures and Algorithms using C",
   "credits": 4
  },
  {
   "semester": 2,
   "code": "EC201",
   "name": "Digital Systems",
   "credits": 4
  },
  {
   "semester": 2,
   "code": "MS201",
   "name": "Probability Theory and Stochastic Processes",
   "credits": 4
  },
  {
   "semester": 2,
   "code": "MS202",
   "name": "Discrete Mathematics",
   "credits": 4
  },
  {
   "semester": 2,
   "code": "CS202",
   "name": "ICT Workshop - II",
   "credits": 2
  },
  {
   "semester": 2,
   "code": "HS201",
   "name": "Engineering Arts and Sciences",
   "credits": 2
  },
  {
   "semester": 3,
   "code": "CS301",
   "name": "Computer Organization and Architecture",
   "credits": 3
  },
  {
   "semester": 3,
   "code": "CS302",
   "name": "Object Oriented Programming",
   "credits": 4
  },
  {
   "semester": 3,
   "code": "CS303",
   "name": "Programming for Problem Solving",
   "credits": 4
  },
  {
   "semester": 3,
   "code": "CS304",
   "name": "Database Management Systems",
   "credits": 4
  },
  {
   "semester": 3,
   "code": "CS305",
   "name": "Software Engineering",
   "credits": 3
  },
  {
   "semester": 3,
   "code": "HS301",
   "name": "Economics & Business Management",
   "credits": 2
  },
  {
   "semester": 4,
   "code": "CS401",
   "name": "Operating System",
   "credits": 4
  },
  {
   "semester": 4,
   "code": "MS401",
   "name": "Numerical Analysis",
   "credits": 4
  },
  {
   "semester": 4,
   "code": "CS402",
   "name": "Data Science",
   "credits": 4
  },
  {
   "semester": 4,
   "code": "CS403",
   "name": "Design Analysis and Algorithm",
   "credits": 3
  },
  {
   "semester": 4,
   "code": "CS404",
   "name": "Formal Language and Automata Theory",
   "credits": 3
  },
  {
   "semester": 4,
   "code": "EC405",
   "name": "Analog & Digital Communication",
   "credits": 3
  },
  {
   "semester": 5,
   "code": "CS501",
   "name": "Compiler Design",
   "credits": 4
  },
  {
   "semester": 5,
   "code": "CS502",
   "name": "Computer Networks",
   "credits": 4
  },
  {
   "semester": 5,
   "code": "CS503",
   "name": "Artificial Intelligence",
   "credits": 4
  },
  {
   "semester": 5,
   "code": "MS501",
   "name": "Mathematical Optimization",
   "credits": 3
  },
  {
   "semester": 5,
   "code": "HS501",
   "name": "Innovation & Entrepreneurship",
   "credits": 2
  },
  {
   "semester": 5,
   "code": "CS511",
   "name": "Computers & Law",
   "credits": 3,
   "elective": "E-1"
  },
  {
   "semester": 5,
   "code": "CS512",
   "name": "High Performance Computing",
   "credits": 3,
   "elective": "E-1"
  },
  {
   "semester": 5,
   "code": "EC512",
   "name": "Embedded Systems",
   "credits": 3,
   "elective": "E-1"
  },
  {
   "semester": 5,
   "code": "EC513",
   "name": "Image Processing",
   "credits": 3,
   "elective": "E-1"
  },
  {
   "semester": 5,
   "code": "AS512",
   "name": "Astronomy & Astrophysics",
   "credits": 3,
   "elective": "E-1"
  },
  {
   "semester": 6,
   "code": "CS601",
   "name": "Machine Learning",
   "credits": 4
  },
  {
   "semester": 6,
   "code": "CS602",
   "name": "Information Security",
   "credits": 4
  },
  {
   "semester": 6,
   "code": "CS603",
   "name": "Cloud Computing",
   "credits": 4
  },
  {
   "semester": 6,
   "code": "CS604",
   "name": "Mini Project",
   "credits": 2
  },
  {
   "semester": 6,
   "code": "EC611",
   "name": "Smart Grid Analysis & Energy System",
   "credits": 3,
   "elective": "E-2/E-3"
  },
  {
   "semester": 6,
   "code": "CS611",
   "name": "Computer Vision",
   "credits": 3,
   "elective": "E-2/E-3"
  },
  {
   "semester": 6,
   "code": "CS612",
   "name": "Advanced Computer Networks",
   "credits": 3,
   "elective": "E-2/E-3"
  },
  {
   "semester": 6,
   "code": "AS613",
   "name": "Application of Histopathology",
   "credits": 3,
   "elective": "E-2/E-3"
  },
  {
   "semester": 6,
   "code": "CS613",
   "name": "Human-Computer Interface",
   "credits": 3,
   "elective": "E-2/E-3"
  },
  {
   "semester": 6,
   "code": "CS615",
   "name": "Advanced Database Management",
   "credits": 3,
   "elective": "E-2/E-3"
  },
  {
   "semester": 6,
   "code": "CS616",
   "name": "Augmented and Virtual Reality",
   "credits": 3,
   "elective": "E-2/E-3"
  },
  {
   "semester": 6,
   "code": "EC612",
   "name": "Information Theory & Coding",
   "credits": 3,
   "elective": "E-2/E-3"
  },
  {
   "semester": 6,
   "code": "HS617",
   "name": "Computational Finance",
   "credits": 3,
   "elective": "E-2/E-3"
  },
  {
   "semester": 6,
   "code": "AS612",
   "name": "Bioinformatics",
   "credits": 3,
   "elective": "E-2/E-3"
  },
  {
   "semester": 7,
   "code": "CS701",
   "name": "Advanced AI/ML",
   "credits": 4
  },
  {
   "semester": 7,
   "code": "CS702",
   "name": "Internet of Things",
   "credits": 3
  },
  {
   "semester": 7,
   "code": "CS703",
   "name": "Parallel and Distributed Systems",
   "credits": 4
  },
  {
   "semester": 7,
   "code": "HS701",
   "name": "Program Management",
   "credits": 2
  },
  {
   "semester": 7,
   "code": "CS711",
   "name": "Information Retrieval",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "CS712",
   "name": "Block-Chain & Ledger",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "CS713",
   "name": "AI Ethics and Safety",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "CS714",
   "name": "Multiagent Systems",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "CS715",
   "name": "Computer Forensic",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "CS716",
   "name": "Cyber Security",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "CS717",
   "name": "Edge Computing",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "CS718",
   "name": "Computer Ethics & Public Policy",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "CS719",
   "name": "Intelligent Transportation System",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "EC713",
   "name": "Quantum Computing & Communication",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "EC717",
   "name": "Wireless Communication",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "CS720",
   "name": "Social Network Analysis",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "CS721",
   "name": "Computational Video Conferencing",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "CS722",
   "name": "Cinematics",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "CS723",
   "name": "Industry 5.0",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "CS724",
   "name": "Sustainability: AI for Environment & Climate Change",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "CS725",
   "name": "Autonomous and Automotive Systems",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "CS726",
   "name": "Computational Photography",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "EC714",
   "name": "Robotics and Automation",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "EC716",
   "name": "Space Technology",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "EC718",
   "name": "Digital Signal Processing",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 7,
   "code": "AS711",
   "name": "Computational Molecular Biology",
   "credits": 3,
   "elective": "E-4/E-5"
  },
  {
   "semester": 8,
   "code": "CS801",
   "name": "B.Tech. Project",
   "credits": 20
  }
 ],
 "2023": [
  {
   "semester": 1,
   "code": "CS101",
   "name": "Fundamentals of Computers & Programming",
   "credits": 4
  },
  {
   "semester": 1,
   "code": "EC102",
   "name": "Digital Design",
   "credits": 4
  },
  {
   "semester": 1,
   "code": "AS103",
   "name": "Engineering Physics",
   "credits": 4
  },
  {
   "semester": 1,
   "code": "AS104",
   "name": "Engineering Mathematics",
   "credits": 3
  },
  {
   "semester": 1,
   "code": "EC105",
   "name": "ICT Workshop - I",
   "credits": 2
  },
  {
   "semester": 1,
   "code": "EC106",
   "name": "Engineering Circuit Analysis",
   "credits": 2
  },
  {
   "semester": 1,
   "code": "HM107",
   "name": "Indian Constitution",
   "credits": 2
  },
  {
   "semester": 2,
   "code": "CS201",
   "name": "Data Structure and Algorithm",
   "credits": 4
  },
  {
   "semester": 2,
   "code": "EC202",
   "name": "Electronic Devices and Circuits",
   "credits": 4
  },
  {
   "semester": 2,
   "code": "CS203",
   "name": "Computer Architecture & Organisation",
   "credits": 3
  },
  {
   "semester": 2,
   "code": "AS204",
   "name": "Discrete Mathematics",
   "credits": 3
  },
  {
   "semester": 2,
   "code": "CS205",
   "name": "ICT Workshop - II",
   "credits": 2
  },
  {
   "semester": 2,
   "code": "HM206",
   "name": "Yoga Practice",
   "credits": 2
  },
  {
   "semester": 3,
   "code": "CS301",
   "name": "Operating System",
   "credits": 4
  },
  {
   "semester": 3,
   "code": "CS302",
   "name": "Database Management Systems",
   "credits": 4
  },
  {
   "semester": 3,
   "code": "CS303",
   "name": "Programming for Problem Solving",
   "credits": 4
  },
  {
   "semester": 3,
   "code": "CS304",
   "name": "Automata & Formal Languages",
   "credits": 3
  },
  {
   "semester": 3,
   "code": "AS305",
   "name": "Probability & Statistical Analysis",
   "credits": 3
  },
  {
   "semester": 3,
   "code": "HM306",
   "name": "Economics & Business Management",
   "credits": 2
  },
  {
   "semester": 4,
   "code": "CS401",
   "name": "Software Engineering",
   "credits": 4
  },
  {
   "semester": 4,
   "code": "CS402",
   "name": "Computer Networks",
   "credits": 4
  },
  {
   "semester": 4,
   "code": "CS403",
   "name": "System Software",
   "credits": 4
  },
  {
   "semester": 4,
   "code": "CS404",
   "name": "Object Oriented Technology",
   "credits": 4
  },
  {
   "semester": 4,
   "code": "CS405",
   "name": "Design Analysis and Algorithm",
   "credits": 3
  },
  {
   "semester": 4,
   "code": "EC407",
   "name": "Analog & Digital Communication",
   "credits": 3
  },
  {
   "semester": 5,
   "code": "CS501",
   "name": "Data Science",
   "credits": 4
  },
  {
   "semester": 5,
   "code": "CS502",
   "name": "Computer Graphics",
   "credits": 4
  },
  {
   "semester": 5,
   "code": "CS503",
   "name": "High Performance Computing",
   "credits": 4
  },
  {
   "semester": 5,
   "code": "CS504",
   "name": "Cloud Computing & Big Data Infrastructure",
   "credits": 4
  },
  {
   "semester": 5,
   "code": "HM505",
   "name": "Innovation & Entrepreneurship",
   "credits": 2
  },
  {
   "semester": 5,
   "code": "CS511",
   "name": "Advanced Database Management",
   "credits": 3,
   "elective": "E-1"
  },
  {
   "semester": 5,
   "code": "CS512",
   "name": "Probabilistic Graphical Model",
   "credits": 3,
   "elective": "E-1"
  },
  {
   "semester": 5,
   "code": "CS513",
   "name": "Game Theory",
   "credits": 3,
   "elective": "E-1"
  },
  {
   "semester": 5,
   "code": "CS514",
   "name": "Fuzzy & Neural Networks",
   "credits": 3,
   "elective": "E-1"
  },
  {
   "semester": 5,
   "code": "CS515",
   "name": "Compiler Design",
   "credits": 3,
   "elective": "E-1"
  },
  {
   "semester": 5,
   "code": "EC511",
   "name": "Mathematical Optimization",
   "credits": 3,
   "elective": "E-1"
  },
  {
   "semester": 5,
   "code": "EC512",
   "name": "Microprocessors",
   "credits": 3,
   "elective": "E-1"
  },
  {
   "semester": 6,
   "code": "CS601",
   "name": "Machine Learning",
   "credits": 4
  },
  {
   "semester": 6,
   "code": "CS602",
   "name": "Information Security",
   "credits": 4
  },
  {
   "semester": 6,
   "code": "CS603",
   "name": "Web Engineering",
   "credits": 4
  },
  {
   "semester": 6,
   "code": "CS604",
   "name": "Mini Project",
   "credits": 3
  },
  {
   "semester": 6,
   "code": "CS621",
   "name": "Cloud Computing & Big Data Infrastructure",
   "credits": 3,
   "elective": "E-2"
  },
  {
   "semester": 6,
   "code": "CS622",
   "name": "Introduction to Game Design",
   "credits": 3,
   "elective": "E-2"
  },
  {
   "semester": 6,
   "code": "CS623",
   "name": "Human Computer Interface",
   "credits": 3,
   "elective": "E-2"
  },
  {
   "semester": 6,
   "code": "CS624",
   "name": "Data Mining and Data Warehousing",
   "credits": 3,
   "elective": "E-2"
  },
  {
   "semester": 6,
   "code": "CS625",
   "name": "Wireless Sensor Networks",
   "credits": 3,
   "elective": "E-2"
  },
  {
   "semester": 6,
   "code": "EC621",
   "name": "Sensors & Instrumentation",
   "credits": 3,
   "elective": "E-2"
  },
  {
   "semester": 6,
   "code": "EC622",
   "name": "Embedded Systems",
   "credits": 3,
   "elective": "E-2"
  },
  {
   "semester": 6,
   "code": "CS631",
   "name": "Augmented & Virtual Reality",
   "credits": 3,
   "elective": "E-3"
  },
  {
   "semester": 6,
   "code": "CS632",
   "name": "Cognitive Psychology",
   "credits": 3,
   "elective": "E-3"
  },
  {
   "semester": 6,
   "code": "CS633",
   "name": "Hardware Security",
   "credits": 3,
   "elective": "E-3"
  },
  {
   "semester": 6,
   "code": "CS634",
   "name": "Advanced Internet Technologies",
   "credits": 3,
   "elective": "E-3"
  },
  {
   "semester": 6,
   "code": "CS635",
   "name": "Linux Administration and Programming",
   "credits": 3,
   "elective": "E-3"
  },
  {
   "semester": 6,
   "code": "CS636",
   "name": "Bioinformatics",
   "credits": 3,
   "elective": "E-3"
  },
  {
   "semester": 6,
   "code": "CS637",
   "name": "Computing Technology",
   "credits": 3,
   "elective": "E-3"
  },
  {
   "semester": 6,
   "code": "EC631",
   "name": "Information Theory & Coding",
   "credits": 3,
   "elective": "E-3"
  },
  {
   "semester": 6,
   "code": "EC632",
   "name": "Digital Signal Processors",
   "credits": 3,
   "elective": "E-3"
  },
  {
   "semester": 6,
   "code": "EC633",
   "name": "Robotics and Humanoids",
   "credits": 3,
   "elective": "E-3"
  },
  {
   "semester": 7,
   "code": "CS701",
   "name": "Artificial Intelligence",
   "credits": 4
  },
  {
   "semester": 7,
   "code": "CS702",
   "name": "Natural Language Processing",
   "credits": 4
  },
  {
   "semester": 7,
   "code": "CS741",
   "name": "Block-Chain and Ledger",
   "credits": 3,
   "elective": "E-4"
  },
  {
   "semester": 7,
   "code": "CS742",
   "name": "Cyber Security",
   "credits": 3,
   "elective": "E-4"
  },
  {
   "semester": 7,
   "code": "CS743",
   "name": "Deep Learning",
   "credits": 3,
   "elective": "E-4"
  },
  {
   "semester": 7,
   "code": "CS744",
   "name": "Quantum Computing",
   "credits": 3,
   "elective": "E-4"
  },
  {
   "semester": 7,
   "code": "EC741",
   "name": "Wireless Communication",
   "credits": 3,
   "elective": "E-4"
  },
  {
   "semester": 7,
   "code": "EC742",
   "name": "Satellite Communication",
   "credits": 3,
   "elective": "E-4"
  },
  {
   "semester": 7,
   "code": "CS751",
   "name": "Information Retrieval",
   "credits": 3,
   "elective": "E-5"
  },
  {
   "semester": 7,
   "code": "CS752",
   "name": "Grid and Peer-to-Peer Computing",
   "credits": 3,
   "elective": "E-5"
  },
  {
   "semester": 7,
   "code": "CS753",
   "name": "Computer Ethics & Public Policy",
   "credits": 3,
   "elective": "E-5"
  },
  {
   "semester": 7,
   "code": "CS754",
   "name": "Ethical Hacking",
   "credits": 3,
   "elective": "E-5"
  },
  {
   "semester": 7,
   "code": "EC751",
   "name": "Image Processing & Computer Vision",
   "credits": 3,
   "elective": "E-5"
  },
  {
   "semester": 7,
   "code": "CS761",
   "name": "Distributed Computing Systems",
   "credits": 3,
   "elective": "E-6"
  },
  {
   "semester": 7,
   "code": "CS762",
   "name": "Mobile Computing",
   "credits": 3,
   "elective": "E-6"
  },
  {
   "semester": 7,
   "code": "CS763",
   "name": "Social Network Analysis",
   "credits": 3,
   "elective": "E-6"
  },
  {
   "semester": 7,
   "code": "CS764",
   "name": "Web 2.0",
   "credits": 3,
   "elective": "E-6"
  },
  {
   "semester": 7,
   "code": "EC761",
   "name": "Internet of Things",
   "credits": 3,
   "elective": "E-6"
  },
  {
   "semester": 8,
   "code": "CS801",
   "name": "B.Tech. Project",
   "credits": 20
  }
 ]
};

const idOf = (scheme, s) => (scheme === "2023" ? `CSE_${s.semester}_${s.code}_2023` : `CSE_${s.semester}_${s.code}`);

run(async () => {
  const snap = await db.collection("curriculum").where("branch", "==", "CSE").get();
  const have = new Map(snap.docs.map((d) => [d.id, d.data()]));
  let add = 0;
  let change = 0;
  const writes = [];
  for (const scheme of ["2025", "2023"]) {
    for (const s of CSE[scheme]) {
      if (scheme === "2023" && s.semester === 5 && s.elective) continue;
      const id = idOf(scheme, s);
      const data = { branch: "CSE", semester: s.semester, code: s.code, name: s.name, ...(s.credits ? { credits: s.credits } : {}), ...(s.elective ? { elective: s.elective } : {}), ...(scheme === "2023" ? { scheme: "2023" } : {}) };
      const cur = have.get(id);
      if (!cur) {
        add++;
        console.log(`  add     ${scheme}  sem ${s.semester}  ${s.code}  ${s.name}`);
      } else if (cur.name !== s.name || (s.credits && cur.credits !== s.credits) || (scheme === "2023" && cur.scheme !== "2023")) {
        change++;
        console.log(`  update  ${scheme}  sem ${s.semester}  ${s.code}  "${cur.name}" ${cur.credits ?? "?"}cr -> "${s.name}" ${s.credits ?? "?"}cr`);
      } else continue;
      writes.push({ id, data });
    }
  }
  const known = new Set(["2025", "2023"].flatMap((sc) => CSE[sc].map((s) => idOf(sc, s))));
  for (const d of snap.docs) if (d.get("scheme") === "2023" && [5, 7].includes(Number(d.get("semester")))) known.add(d.id);
  const extra = snap.docs.filter((d) => !known.has(d.id));
  console.log(`\n${add} to add, ${change} to update.`);
  if (extra.length) {
    console.log(`\n${extra.length} CSE subject(s) in the database that are in neither PDF (left as they are):`);
    extra.forEach((d) => console.log(`  ${d.id}  ${d.get("name")}  scheme ${d.get("scheme") ?? "2025"}`));
  }
  if (!APPLY) return;
  for (let i = 0; i < writes.length; i += 400) {
    const b = db.batch();
    writes.slice(i, i + 400).forEach((w) => b.set(db.collection("curriculum").doc(w.id), { ...w.data, updatedAt: FieldValue.serverTimestamp() }, { merge: true }));
    await b.commit();
  }
  console.log("Saved.");
});
