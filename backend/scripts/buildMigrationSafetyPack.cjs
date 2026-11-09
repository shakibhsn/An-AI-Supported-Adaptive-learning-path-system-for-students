/**
 * Builds docs/topic-exam/MIGRATION_SAFETY_PACK_V2.md and MIGRATION_SQL_FULL_V2.md from the PROPOSED migrations, using a throwaway in-memory
 * PostgreSQL (PGlite) for the object inventory, the rollback proof and a fresh rehearsal. Touches no real database and no application file.
 * Run from backend/:  PGLITE_DIR=<dir> node scripts/buildMigrationSafetyPack.cjs
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { PGlite } = require(path.join(process.env.PGLITE_DIR, 'node_modules', '@electric-sql/pglite'));
const backend = path.join(__dirname, '..'), docs = path.join(backend, '..', 'docs', 'topic-exam');
const v2 = path.join(backend, 'prisma', 'proposed', 'v2', 'migrations');
const NAMES = ['20261110090000_question_bank', '20261111090000_course_exam', '20261112090000_testing'];
const read = (p) => fs.readFileSync(p, 'utf8');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const checks = []; const ok = (c, m) => { checks.push([c, m]); if (!c) console.log('FAIL: ' + m); };

async function catalog(db) {
  const q = async (s) => (await db.query(s)).rows;
  const tables = (await q(`select relname from pg_class where relnamespace='public'::regnamespace and relkind='r' order by 1`)).map((r) => r.relname);
  const cols = Object.fromEntries((await q(`select table_name t, count(*)::int n from information_schema.columns where table_schema='public' group by 1`)).map((r) => [r.t, r.n]));
  const cons = (await q(`select conrelid::regclass::text t, conname n, contype c, pg_get_constraintdef(oid) d from pg_constraint where connamespace='public'::regnamespace order by 1,2`)).map((r) => ({ key: r.t.replace(/"/g, '') + '.' + r.n, table: r.t.replace(/"/g, ''), name: r.n, type: { p: 'PRIMARY KEY', f: 'FOREIGN KEY', u: 'UNIQUE', c: 'CHECK' }[r.c] || r.c, def: r.d }));
  const idx = (await q(`select tablename t, indexname n, indexdef d from pg_indexes where schemaname='public' order by 1,2`)).map((r) => ({ key: r.t + '.' + r.n, table: r.t, name: r.n, def: r.d }));
  const trg = (await q(`select tgrelid::regclass::text t, tgname n from pg_trigger where not tgisinternal order by 1,2`)).map((r) => ({ key: r.t.replace(/"/g, '') + '.' + r.n, table: r.t.replace(/"/g, ''), name: r.n }));
  const fns = (await q(`select proname n from pg_proc where pronamespace='public'::regnamespace order by 1`)).map((r) => ({ key: r.n, name: r.n }));
  return { tables, cols, cons, idx, trg, fns };
}
const diff = (a, b, k) => b[k].filter((x) => !a[k].some((y) => (y.key ?? y) === (x.key ?? x)));
const fingerprint = (c, newT) => sha(JSON.stringify({ t: c.tables.filter((t) => !newT.includes(t)), cols: Object.entries(c.cols).filter(([t]) => !newT.includes(t)).sort(), cons: c.cons.filter((x) => !newT.includes(x.table)).map((x) => x.key + x.def), idx: c.idx.filter((x) => !newT.includes(x.table)).map((x) => x.key + x.def) }));

(async () => {
  const sqls = NAMES.map((n) => ({ n, up: read(path.join(v2, n, 'migration.sql')).replace(/\r\n/g, '\n'), down: read(path.join(v2, n, 'rollback.sql')).replace(/\r\n/g, '\n') }));
  const db = new PGlite();
  const existing = fs.readdirSync(path.join(backend, 'prisma', 'migrations')).filter((d) => /^\d+_/.test(d)).sort();
  for (const m of existing) await db.exec(read(path.join(backend, 'prisma', 'migrations', m, 'migration.sql')));
  const base = await catalog(db);
  const created = {};   // per migration: new objects
  let prev = base; const t0 = Date.now(); const timing = [];
  for (const s of sqls) {
    const a = Date.now(); await db.exec(s.up); timing.push([s.n, Date.now() - a]);
    const now = await catalog(db);
    created[s.n] = { tables: now.tables.filter((t) => !prev.tables.includes(t)), cons: diff(prev, now, 'cons'), idx: diff(prev, now, 'idx'), trg: diff(prev, now, 'trg'), fns: diff(prev, now, 'fns'), cols: now.cols };
    prev = now;
  }
  const after = prev;
  const allNew = Object.values(created).flatMap((c) => c.tables);
  ok(allNew.length === 17, '17 new tables');
  ok(allNew.every((t) => !base.tables.includes(t)), 'no new table name collides with an existing table');
  ok(fingerprint(base, allNew) === fingerprint(after, allNew), 'existing tables, columns, constraints and indexes are identical after all three migrations');
  // constraints/indexes/triggers created by migrations all belong to new tables, except the ones that live on new tables only
  const nonNewTarget = Object.values(created).flatMap((c) => [...c.cons, ...c.idx, ...c.trg]).filter((x) => !allNew.includes(x.table));
  ok(nonNewTarget.length === 0, 'every constraint, index and trigger the migrations add is on a NEW table (nothing is added to an existing table)');
  // statement-level scan of the migration SQL: only CREATE TABLE/INDEX/FUNCTION/TRIGGER and ALTER TABLE <new table>
  const stmtTargets = [];
  for (const s of sqls) {
    const body = s.up.replace(/\$fn\$[\s\S]*?\$fn\$/g, '$fn$$fn$').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    for (const m of body.matchAll(/(?:^|;\s*)\s*(CREATE (?:UNIQUE )?INDEX "[^"]+" ON|CREATE TABLE|ALTER TABLE|DROP|TRUNCATE|DELETE|UPDATE|INSERT)\s+"?([A-Za-z_]+)"?/g)) stmtTargets.push([s.n, m[1], m[2]]);
  }
  ok(stmtTargets.every(([, verb, t]) => !/^(DROP|TRUNCATE|DELETE|UPDATE|INSERT)/.test(verb)), 'the migration SQL contains no DROP, TRUNCATE, DELETE, UPDATE or INSERT statement');
  ok(stmtTargets.filter(([, , t]) => !allNew.includes(t)).length === 0, 'every CREATE TABLE / ALTER TABLE / CREATE INDEX in the SQL targets a new table');
  ok(!/\bDROP\s+TABLE\b|\bRENAME\b|ALTER\s+COLUMN/i.test(sqls.map((s) => s.up.replace(/\$fn\$[\s\S]*?\$fn\$/g, '')).join('\n')), 'no DROP TABLE, RENAME or ALTER COLUMN anywhere in the migrations');

  // rollback proof: statements + actual run in reverse order
  const rbTargets = [];
  for (const s of sqls) for (const m of s.down.matchAll(/(DROP TABLE IF EXISTS|DROP TRIGGER IF EXISTS|DROP FUNCTION IF EXISTS)\s+"([^"]+)"(?:\s+ON\s+"([^"]+)")?/g)) rbTargets.push([s.n, m[1], m[2], m[3]]);
  for (const s of sqls) for (const m of s.down.matchAll(/ALTER TABLE "([^"]+)" DROP CONSTRAINT IF EXISTS "([^"]+)"/g)) rbTargets.push([s.n, 'DROP CONSTRAINT', m[2], m[1]]);
  const createdTables = new Set(allNew), createdFns = new Set(Object.values(created).flatMap((c) => c.fns.map((f) => f.name)));
  const createdTrg = new Set(Object.values(created).flatMap((c) => c.trg.map((t) => t.name)));
  const badTargets = rbTargets.filter(([n, verb, name, on]) => (/TABLE/.test(verb) && !createdTables.has(name)) || (/FUNCTION/.test(verb) && !createdFns.has(name.replace(/\(\)$/, ''))) || (/TRIGGER/.test(verb) && !createdTrg.has(name)) || (/CONSTRAINT/.test(verb) && !createdTables.has(on)));
  ok(badTargets.length === 0, 'every object any rollback.sql drops was created by these migrations (no existing object is dropped)');
  ok(!sqls.some((s) => /DROP\s+TABLE\s+(IF EXISTS\s+)?"(User|Course|Topic|AssessmentAttempt|TopicMastery|ExamAttempt|PracticeQuestion|LearningActivity)"/.test(s.down)), 'no rollback names an existing application table');
  let rbStatements = 0; const rbRun = [];
  for (const s of [...sqls].reverse()) { const a = Date.now(); await db.exec(s.down); rbRun.push([s.n, Date.now() - a]); rbStatements += (s.down.match(/;/g) || []).length; }
  const rolledBack = await catalog(db);
  ok(allNew.every((t) => !rolledBack.tables.includes(t)), 'after the three rollbacks none of the 17 new tables remains');
  ok(rolledBack.fns.length === 0 && rolledBack.trg.length === 0, 'after the rollbacks no function or trigger remains');
  ok(fingerprint(rolledBack, allNew) === fingerprint(base, allNew) && JSON.stringify(rolledBack.tables) === JSON.stringify(base.tables), 'after rollback the schema equals the starting schema exactly');
  // second fresh cycle with data in existing tables to prove data untouched
  await db.exec(`INSERT INTO "Course"(id,code,name) VALUES ('c9','ZZ','Zeta'); INSERT INTO "User"(id,name,"studentId",email,"passwordHash","updatedAt") VALUES ('u9','n','s9','z@x.test','h',now());`);
  const dataBefore = JSON.stringify((await db.query(`select (select count(*)::int from "Course") c,(select count(*)::int from "User") u`)).rows);
  for (const s of sqls) await db.exec(s.up);
  for (const s of [...sqls].reverse()) await db.exec(s.down);
  for (const s of sqls) await db.exec(s.up);
  const dataAfter = JSON.stringify((await db.query(`select (select count(*)::int from "Course") c,(select count(*)::int from "User") u`)).rows);
  ok(dataBefore === dataAfter, 'existing rows are untouched by apply, rollback and re-apply (row counts equal)');
  const again = await catalog(db);
  ok(fingerprint(again, allNew) === fingerprint(base, allNew) && allNew.every((t) => again.tables.includes(t)), 'after re-apply: 17 new tables present, existing schema identical');
  const empty = [];
  for (const t of allNew) empty.push(Number((await db.query(`select count(*)::int c from "${t}"`)).rows[0].c));
  ok(empty.every((n) => n === 0), 'all 17 new tables are empty after the cycle');

  // ------------------------------------------------------------ documents
  const fk = (c) => c.cons.filter((x) => x.type === 'FOREIGN KEY'), ck = (c) => c.cons.filter((x) => x.type === 'CHECK');
  const today = new Date().toISOString().slice(0, 10);
  let md = `# Migration safety pack v2 - approval request material (NOTHING APPLIED)\nGenerated ${today} by \`scripts/buildMigrationSafetyPack.cjs\` (re-run it to reproduce every number). The inventory below was read from the catalog of a throwaway in-memory PostgreSQL after applying the SQL, not typed by hand. **No real database was touched to produce it.**\n\n`;
  md += `## 1. Target and isolation (read-only inspection of \`minova_test\`, ${today})\n| Item | Fact |\n|---|---|\n| Database | \`minova_test\` |\n| Connection target | PostgreSQL on \`localhost:5432\` (the same local server as the dev database \`studyguard\`; a separate database). Credentials come from \`backend/.env.test\` (git-ignored) and are not shown |\n| Guard | \`tests/integration/testEnv.ts\` refuses to run unless \`.env.test\` names \`minova_test\` and differs from the dev \`.env\` database |\n| Origin | created by \`scripts/setupTestDb.ts\`, which only ever CREATEs the database and refuses the dev name |\n| Content | 30 tables; all 16 users use the \`@example.test\` domain; 2 fixture courses (\`PQA\`, \`PQB\`); 22 practice questions, 48 practice attempts, 4 mastery rows, 0 assessment/exam rows. Everything was created by the test suites within minutes of each other (users created 2026-11-06 17:49) |\n| Data that must be preserved | **None that I can identify**: it is fixture data regenerated by the suites. I cannot decide this for you: please confirm. The migrations are additive and do not modify any row, so even if something mattered it would not be changed |\n| Migration history | \`_prisma_migrations\` has 6 rows: \`init\`, \`add_learning_materials\`, \`activity_tracking_and_difficulty\`, \`add_adaptive_assessment\`, \`assessment_served_questions\`, \`20261105090000_timed_assessment\` |\n| **Important mismatch** | the exam, coding and developer tables (\`ExamAttempt\`, \`ExamConfig\`, \`CodeSubmission\`, ...) exist there **without** matching history rows, and \`AssessmentTiming\` is applied there, while the repo's \`prisma/migrations\` folder has \`20261106_material_language\`, \`20261107_topic_exam\`, \`20261108_dev_exam_tools\`, \`20261109_coding\` and no timed-assessment folder. So \`prisma migrate deploy\` is **not** a safe way to apply the new SQL to \`minova_test\` |\n| New tables already present? | none of the 17 |\n\n**Therefore the proposed method** (section 6) applies each migration file by itself, inside one transaction, with \`prisma db execute\` pointed at \`minova_test\` for that child process only, and does not write \`_prisma_migrations\` rows (the v2 folders are not in \`prisma/migrations\` yet).\n\n`;
  md += `## 2. The three migrations (files, hashes, order)\n| Order | Folder (under \`backend/prisma/proposed/v2/migrations/\`) | migration.sql SHA-256 | rollback.sql SHA-256 | Depends on |\n|---|---|---|---|---|\n` + sqls.map((s, i) => `| ${i + 1} | \`${s.n}\` | \`${sha(s.up)}\` | \`${sha(s.down)}\` | ${['existing tables User/Course/Topic only', 'M4a (ExamQuestionVersion)', 'M4a and M4b (ExamQuestionVersion, CourseExamConfig, AnswerGradingJob)'][i]} |`).join('\n') + `\n\nThe **complete SQL** of all three migrations and all three rollbacks is in \`MIGRATION_SQL_FULL_V2.md\` (generated from the same files; the hashes above identify them). Order is fixed by foreign keys: M4a, then M4b, then M5. Rollback runs in the reverse order.\n\n`;
  md += `## 3. What each migration creates (read from the catalog)\n| Migration | Tables | Columns | Primary keys | Unique constraints | Foreign keys | CHECK constraints | Indexes (non-PK) | Triggers | Functions |\n|---|---|---|---|---|---|---|---|---|---|\n`;
  for (const s of sqls) { const c = created[s.n]; md += `| ${s.n} | ${c.tables.length} | ${c.tables.reduce((n, t) => n + (c.cols[t] || 0), 0)} | ${c.cons.filter((x) => x.type === 'PRIMARY KEY').length} | ${c.cons.filter((x) => x.type === 'UNIQUE').length} | ${fk(c).length} | ${ck(c).length} | ${c.idx.filter((x) => !/_pkey$/.test(x.name)).length} | ${c.trg.length} | ${c.fns.length} |\n`; }
  for (const s of sqls) {
    const c = created[s.n];
    md += `\n### ${s.n}\n**Tables:** ${c.tables.map((t) => '`' + t + '`').join(', ')}\n\n**Foreign keys** (every one is *from* a new table):\n` + fk(c).map((x) => `- \`${x.table}.${x.name}\` ${x.def}`).join('\n') + `\n\n**Unique constraints and unique indexes:**\n` + [...c.cons.filter((x) => x.type === 'UNIQUE').map((x) => `- \`${x.table}\` \`${x.name}\``), ...c.idx.filter((x) => /UNIQUE/.test(x.def) && !/_pkey$/.test(x.name) && !c.cons.some((k) => k.name === x.name)).map((x) => `- \`${x.table}\` partial/unique index \`${x.name}\``)].join('\n') + `\n\n**Other indexes:** ` + c.idx.filter((x) => !/UNIQUE/.test(x.def)).map((x) => '`' + x.name + '`').join(', ') + `\n\n**CHECK constraints:**\n` + ck(c).map((x) => `- \`${x.table}.${x.name}\` ${x.def.replace(/\s+/g, ' ').slice(0, 220)}`).join('\n') + `\n\n**Triggers:** ` + (c.trg.map((x) => `\`${x.table}.${x.name}\``).join(', ') || 'none') + `\n\n**Functions:** ` + (c.fns.map((x) => '`' + x.name + '`').join(', ') || 'none') + '\n';
  }
  md += `\n### Existing tables touched by all three migrations\n**None.** Existing tables are only *referenced* by foreign keys from new tables (\`User\`, \`Course\`, \`Topic\`); no column, constraint, index, trigger or row of any existing table is added, changed or removed. Machine-checked: the fingerprint of all ${base.tables.length} pre-existing tables (in the clean schema built from the repo's migrations) - their columns, constraints and indexes is identical before and after (${fingerprint(base, allNew).slice(0, 16)}...).\n\n`;
  md += `## 4. Pre-migration checks (read-only SQL; all must pass or the run stops)\n\`\`\`sql\n-- 1. right database\nSELECT current_database();                                   -- must be minova_test\n-- 2. none of the 17 new tables exists yet\nSELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename IN (${allNew.map((t) => "'" + t + "'").join(',')});   -- must be 0\n-- 3. none of the helper functions exists yet\nSELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN (${[...createdFns].map((t) => "'" + t + "'").join(',')});   -- must be 0\n-- 4. parents exist\nSELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename IN ('User','Course','Topic');   -- must be 3\n-- 5. baseline for the post-check\nSELECT table_name, (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.' || quote_ident(table_name), false, true, '')))[1]::text AS rows FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1;   -- save\nSELECT migration_name FROM _prisma_migrations ORDER BY 1;     -- save (6 rows today)\n\`\`\`\nAlso: no other client connected to \`minova_test\`, and the test suites are not running.\n\n## 5. Post-migration checks (read-only)\n- The 17 new tables exist and each has 0 rows.\n- Constraint / index / trigger / function counts match section 3 (query \`pg_constraint\`, \`pg_indexes\`, \`pg_trigger\`, \`pg_proc\`).\n- Every pre-existing table has the identical row count as the saved baseline, and \`_prisma_migrations\` still lists the same 6 rows.\n- Re-run the existing suites against \`minova_test\` (exam, dev-exam, coding, unlock, integration, review, untimed, practice) and the v2 suites: all green.\n\n## 6. Proposed apply method (NOT executed)\nFor each migration in order, generate a wrapper in the scratch directory: \`BEGIN;\` + the unmodified \`migration.sql\` + \`COMMIT;\`, and run \`npx prisma db execute --file <wrapper> --schema prisma/schema.prisma\` with \`DATABASE_URL\` set to \`minova_test\` for that child process only, after re-checking the name. A failure inside the transaction rolls the whole migration back. After each file run the post-checks that apply. Stop on the first unexpected result; roll back with that migration's \`rollback.sql\` (same wrapper method), in reverse order.\n(\`prisma db execute\` is the standard Prisma way to run a SQL script. I have not used it here; the in-memory engine ran the same SQL.)\n\n## 7. Rollback SQL (exact; also in \`MIGRATION_SQL_FULL_V2.md\`)\n` + sqls.slice().reverse().map((s) => `### ${s.n}/rollback.sql\n\`\`\`sql\n${s.down.trim()}\n\`\`\``).join('\n\n') + `\n\n### Proof that rollback affects only newly created objects\n` + [
    `Static: all ${rbTargets.length} DROP targets in the three rollback files were matched against the set of objects the migrations create (tables, functions, triggers, constraints): ${badTargets.length === 0 ? 'every target is a new object; none names an existing table, trigger, function or constraint' : 'MISMATCH: ' + JSON.stringify(badTargets)}.`,
    `Dynamic: the three rollbacks were executed in reverse order in the in-memory database: afterwards none of the 17 new tables, functions or triggers remains and the schema equals the starting schema (same table list and same fingerprint).`,
    `Data: with sample rows in existing tables, apply -> rollback -> re-apply left those rows unchanged (${dataBefore} before, ${dataAfter} after).`,
    `Limits of the proof: rollback *does* delete anything stored in the 17 new tables (they are empty at apply time, and stay empty until the application code is enabled). Once real data exists, export it first.`,
  ].map((x) => '- ' + x).join('\n') + '\n\n';
  md += `## 8. Fresh rehearsal report (${new Date().toISOString()})\nEngine: PGlite (PostgreSQL compiled to WASM), empty database. Sequence: ${existing.length} existing migrations -> M4a -> M4b -> M5 (${timing.map((t) => t[0].slice(15) + ' ' + t[1] + ' ms').join(', ')}) -> rollbacks M5, M4b, M4a (${rbRun.map((t) => t[0].slice(15) + ' ' + t[1] + ' ms').join(', ')}) -> apply again.\n| # | Check | Result |\n|---|---|---|\n` + checks.map(([c, m], i) => `| ${i + 1} | ${m} | ${c ? 'PASS' : '**FAIL**'} |`).join('\n') + `\n\nBehaviour of the constraints and triggers (90 checks) is in \`backend/prisma/proposed/v2/IN_MEMORY_VERIFICATION.md\`; the application services (question bank, grading, course exam, testing, isolation) are tested against the same schema in \`backend/tests/v2/\`.\n**Not covered by this rehearsal:** the real PostgreSQL 17 server, the real \`minova_test\`/\`studyguard\` data and the exact \`prisma db execute\` command. That is the purpose of the restore-based rehearsal plan (\`RESTORE_REHEARSAL_PLAN_V2.md\`), which needs your approval to run.\n\n## 9. Approval being requested (only after you review this pack)\nApply M4a, M4b and M5 to \`minova_test\` only, by the method in section 6, and run the post-checks. Nothing else. \`studyguard\`, production, roles, content and Git are not part of it.\n`;
  fs.writeFileSync(path.join(docs, 'MIGRATION_SAFETY_PACK_V2.md'), md);
  let full = '# Complete SQL of the three proposed migrations and their rollbacks (generated; NOT applied)\nSource folder: `backend/prisma/proposed/v2/migrations/`. SHA-256 values are in `MIGRATION_SAFETY_PACK_V2.md` section 2.\n\n';
  for (const s of sqls) full += `## ${s.n}/migration.sql\n\`\`\`sql\n${s.up.trim()}\n\`\`\`\n\n## ${s.n}/rollback.sql\n\`\`\`sql\n${s.down.trim()}\n\`\`\`\n\n`;
  fs.writeFileSync(path.join(docs, 'MIGRATION_SQL_FULL_V2.md'), full);
  const failed = checks.filter(([c]) => !c).length;
  console.log(`${checks.length - failed} of ${checks.length} rehearsal checks passed; ${allNew.length} new tables; total ${Date.now() - t0} ms`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('FATAL', e.stack || e.message); process.exit(2); });
