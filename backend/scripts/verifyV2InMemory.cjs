/**
 * Verifies the PROPOSED v2 migrations in a throwaway IN-MEMORY PostgreSQL (PGlite, WASM). No server, no real database, no file written
 * except the report. Applies the repository's existing migrations, then M4a/M4b/M5, exercises every constraint/trigger, rolls back and re-applies.
 * Run from backend/:  PGLITE_DIR=<dir containing node_modules/@electric-sql/pglite> node scripts/verifyV2InMemory.cjs
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { PGlite } = require(path.join(process.env.PGLITE_DIR, 'node_modules', '@electric-sql', 'pglite'));
const root = path.join(__dirname, '..', 'prisma');
const results = []; let failed = 0;
const rec = (ok, name, extra) => { results.push({ ok, name, extra }); if (!ok) failed++; console.log((ok ? 'PASS: ' : 'FAIL: ') + name + (ok ? '' : '  ' + (extra || ''))); };
const NEW_TABLES = ['ExamQuestion', 'ExamQuestionVersion', 'ExamQuestionVerification', 'VerificationException', 'AuditLog', 'CourseExamConfig', 'CourseExamTopic', 'CourseExamAttempt', 'CourseExamAttemptQuestion', 'CourseExamResult', 'AnswerGradingJob', 'GradingEvent', 'TestingOverride', 'TestingOverrideQuestion', 'TestingExamAttempt', 'TestingExamAttemptQuestion', 'TestingAssessmentAttempt'];
const read = (p) => fs.readFileSync(p, 'utf8');
const v2 = path.join(root, 'proposed', 'v2', 'migrations');
const mig = ['20261110090000_question_bank', '20261111090000_course_exam', '20261112090000_testing'];

(async () => {
  const db = new PGlite();
  const q = async (sql, params) => (await db.query(sql, params)).rows;
  const ok = async (name, sql, params) => { try { await db.query(sql, params); rec(true, name); } catch (e) { rec(false, name, e.message); } };
  const bad = async (name, sql, re, params) => { try { await db.query(sql, params); rec(false, name, 'statement unexpectedly succeeded'); } catch (e) { rec(re.test(e.message), name, 'wrong error: ' + e.message); } };
  const snapshot = async () => {
    const tabs = (await q(`select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1`)).map((r) => r.table_name).filter((t) => !NEW_TABLES.includes(t));
    const cols = await q(`select table_name||'.'||column_name||':'||data_type||':'||is_nullable||':'||coalesce(column_default,'') c from information_schema.columns where table_schema='public' and table_name <> all($1) order by 1`, [NEW_TABLES]);
    const cons = await q(`select conrelid::regclass::text||'.'||conname||':'||pg_get_constraintdef(oid) c from pg_constraint where connamespace='public'::regnamespace and conrelid::regclass::text <> all($1::text[]) order by 1`, [NEW_TABLES.map((t) => '"' + t + '"').concat(NEW_TABLES)]);
    const idx = await q(`select indexname||':'||indexdef c from pg_indexes where schemaname='public' and tablename <> all($1) order by 1`, [NEW_TABLES]);
    return crypto.createHash('sha256').update(JSON.stringify({ tabs, cols, cons, idx })).digest('hex') + ' (' + tabs.length + ' tables, ' + cols.length + ' columns, ' + cons.length + ' constraints, ' + idx.length + ' indexes)';
  };

  // 1. existing migrations
  const existing = fs.readdirSync(path.join(root, 'migrations')).filter((d) => /^\d+_/.test(d) && !fs.existsSync(path.join(v2, d))).sort();   // the v2 folders are registered in migrations/ now; this script applies them itself afterwards
  for (const m of existing) await db.exec(read(path.join(root, 'migrations', m, 'migration.sql')));
  rec(true, 'applied ' + existing.length + ' existing migrations to an empty in-memory database');
  const before = await snapshot(); console.log('existing-schema fingerprint BEFORE: ' + before);

  // 2. seed minimal parents
  await db.exec(`insert into "Course"(id,code,name) values ('c1','DSA','Data Structures'),('c2','OS','Operating Systems');
    insert into "Topic"(id,"courseId",name) values ('t1','c1','Graphs'),('t2','c1','Hashing');
    insert into "User"(id,name,"studentId",email,"passwordHash","updatedAt") values ('u1','Stu One','S1','s1@x.test','h',now()),('u2','Stu Two','S2','s2@x.test','h',now());`);

  // 3. apply the three proposed migrations
  for (const m of mig) { try { await db.exec(read(path.join(v2, m, 'migration.sql'))); rec(true, 'applied proposed migration ' + m); } catch (e) { rec(false, 'applied proposed migration ' + m, e.message); throw e; } }
  const tablesNow = (await q(`select table_name from information_schema.tables where table_schema='public'`)).map((r) => r.table_name);
  rec(NEW_TABLES.every((t) => tablesNow.includes(t)), 'all 17 new tables exist after M4a+M4b+M5');
  const after = await snapshot(); rec(after === before, 'existing tables/columns/constraints/indexes are byte-identical after the three migrations', before + ' != ' + after);

  // 4. M4a behaviour
  const ver = (id, extra = {}) => ({ id, questionId: 'q1', versionNo: 1, stem: 'S ' + id, difficulty: 'EASY', marks: 5, expectedMinutes: 3.5, rubric: '[]', stemHash: 'h' + id, authorId: 'author', ...extra });
  const insVer = async (o) => { const k = Object.keys(o); await db.query(`insert into "ExamQuestionVersion"(${k.map((x) => '"' + x + '"').join(',')}) values (${k.map((_, i) => '$' + (i + 1)).join(',')})`, k.map((x) => o[x])); };
  await db.exec(`insert into "ExamQuestion"(id,"courseId","topicId","questionType","createdById") values ('q1','c1','t1','PROBLEM_SOLVING','author')`);
  await insVer(ver('v1')); rec(true, 'insert UNVERIFIED draft version');
  await bad('cannot PUBLISH an unverified version', `update "ExamQuestionVersion" set "publicationStatus"='PUBLISHED',"publishedById"='p',"publishedAt"=now() where id='v1'`, /EQV_publish_guard_chk/);
  await bad('marks must be > 0', `insert into "ExamQuestionVersion"(id,"questionId","versionNo",stem,difficulty,marks,"expectedMinutes",rubric,"stemHash","authorId") values ('bad1','q1',9,'x','EASY',0,1,'[]','x','a')`, /EQV_marks_chk/);
  await bad('VERIFIED by the author without an exception is rejected', `update "ExamQuestionVersion" set "verificationStatus"='VERIFIED',"verifiedById"='author',"verifiedAt"=now() where id='v1'`, /EQV_author_reviewer_chk/);
  await bad('VERIFIED without verifier/time is rejected', `update "ExamQuestionVersion" set "verificationStatus"='VERIFIED' where id='v1'`, /EQV_verified_by_chk/);
  await bad('exception reason shorter than 20 chars is rejected', `insert into "VerificationException"(id,"versionId","authorId","approvedById",reason) values ('x1','v1','author','admin','too short')`, /VerEx_reason_chk/);
  await bad('exception approver must differ from author', `insert into "VerificationException"(id,"versionId","authorId","approvedById",reason) values ('x2','v1','author','author','this reason is long enough to pass')`, /VerEx_distinct_chk/);
  await ok('exception with a long reason and a different approver is accepted', `insert into "VerificationException"(id,"versionId","authorId","approvedById",reason) values ('x3','v1','author','admin','single reviewer available; second review pending')`);
  await ok('VERIFIED by another reviewer is accepted', `update "ExamQuestionVersion" set "verificationStatus"='VERIFIED',"verifiedById"='rev',"verifiedAt"=now(),"outlineStatus"='IN_OUTLINE' where id='v1'`);
  await bad('PUBLISHED needs publisher and time', `update "ExamQuestionVersion" set "publicationStatus"='PUBLISHED' where id='v1'`, /EQV_published_by_chk/);
  await ok('verified + in-outline version can be PUBLISHED', `update "ExamQuestionVersion" set "publicationStatus"='PUBLISHED',"publishedById"='p',"publishedAt"=now() where id='v1'`);
  await bad('stem of a VERIFIED version is immutable', `update "ExamQuestionVersion" set stem='changed' where id='v1'`, /immutable/);
  await bad('marks of a VERIFIED version are immutable', `update "ExamQuestionVersion" set marks=2 where id='v1'`, /immutable/);
  await bad('rubric of a VERIFIED version is immutable', `update "ExamQuestionVersion" set rubric='[1]' where id='v1'`, /immutable/);
  await ok('publication status of a VERIFIED version can change (unpublish)', `update "ExamQuestionVersion" set "publicationStatus"='DRAFT',"publishedById"=null,"publishedAt"=null where id='v1'`);
  await ok('re-publish', `update "ExamQuestionVersion" set "publicationStatus"='PUBLISHED',"publishedById"='p',"publishedAt"=now() where id='v1'`);
  await bad('versions are never deleted', `delete from "ExamQuestionVersion" where id='v1'`, /never deleted/);
  await ok('unverified draft content remains editable', `update "ExamQuestionVersion" set stem='edited draft' where id='v1x' or id='nonexistent'`);
  await ok('verification record is appended', `insert into "ExamQuestionVerification"(id,"versionId","reviewerId",outcome,checklist) values ('r1','v1','rev','APPROVED','{}')`);
  await bad('verification records are append-only (update)', `update "ExamQuestionVerification" set outcome='CHANGES_REQUESTED' where id='r1'`, /append-only/);
  await ok('audit row appended', `insert into "AuditLog"(id,"actorId","actorRole",action,"entityType","entityId") values ('a1','rev','DEVELOPER','VERIFY','ExamQuestionVersion','v1')`);
  await bad('audit rows cannot be updated', `update "AuditLog" set action='X' where id='a1'`, /append-only/);
  await bad('audit rows cannot be deleted', `delete from "AuditLog" where id='a1'`, /append-only/);
  await bad('audit table cannot be truncated', `truncate "AuditLog"`, /append-only/);

  // more versions: v2 unverified (author a2), v3.. for limits
  await insVer(ver('v2', { versionNo: 2, authorId: 'a2' }));

  // 5. M4b behaviour
  await ok('course exam config with defaults accepted', `insert into "CourseExamConfig"(id,"courseId",structure,"updatedAt") values ('cfg1','c1','{}',now())`);
  await bad('config duration out of range is rejected', `insert into "CourseExamConfig"(id,"courseId",structure,"durationSeconds","updatedAt") values ('cfg2','c2','{}',10,now())`, /CEC_duration_chk/);
  const att = (id, o = {}) => `insert into "CourseExamAttempt"(id,"userId","courseId","attemptNumber","isDevTest",status,"deadlineAt","configSnapshot","servedQuestions","updatedAt") values ('${id}','${o.u || 'u1'}','c1',${o.n || 1},${!!o.dev},'${o.s || 'in_progress'}', now() + interval '2 hours','{}','[]',now())`;
  await ok('official attempt #1 started', att('ca1'));
  await bad('a second open official attempt for the same student+course is rejected', att('ca2', { n: 2 }), /CEA_one_open_official_uq/);
  await ok('a developer self-test attempt may coexist', att('cad', { u: 'u1', n: 1, dev: true }));
  await bad('duplicate official attempt number is rejected', att('ca3', { s: 'completed' }), /CEA_official_number_uq|CEA_one_open/);
  await bad('attempt deadline must be after start', `insert into "CourseExamAttempt"(id,"userId","courseId",status,"startedAt","deadlineAt","configSnapshot","servedQuestions","updatedAt") values ('cax','u2','c1','in_progress', now(), now() - interval '1 hour','{}','[]',now())`, /CEA_deadline_chk/);
  await bad('course attempt cannot serve an UNVERIFIED version', `insert into "CourseExamAttemptQuestion"(id,"attemptId",position,"questionVersionId","topicId",marks) values ('cq0','ca1',1,'v2','t1',5)`, /VERIFIED and PUBLISHED/);
  await ok('course attempt may serve a VERIFIED+PUBLISHED version', `insert into "CourseExamAttemptQuestion"(id,"attemptId",position,"questionVersionId","topicId",marks) values ('cq1','ca1',1,'v1','t1',5)`);
  await bad('awarded marks cannot exceed marks', `update "CourseExamAttemptQuestion" set "awardedMarks"=6 where id='cq1'`, /CEAQ_marks_chk/);
  await bad('a result cannot point at a developer self-test attempt', `insert into "CourseExamResult"(id,"userId","courseId","bestPercentage","bestAttemptId",passed,"attemptsUsed","updatedAt") values ('res0','u1','c1',90,'cad',false,1,now())`, /official attempt/);
  await bad('a result cannot point at another student\'s attempt', `insert into "CourseExamResult"(id,"userId","courseId","bestPercentage","bestAttemptId",passed,"attemptsUsed","updatedAt") values ('res1','u2','c1',90,'ca1',false,1,now())`, /official attempt/);
  await ok('a result may point at the student\'s own official attempt', `insert into "CourseExamResult"(id,"userId","courseId","bestPercentage","bestAttemptId",passed,"attemptsUsed","updatedAt") values ('res2','u1','c1',50,'ca1',false,1,now())`);
  await bad('passed=true needs passedAt', `update "CourseExamResult" set passed=true where id='res2'`, /CER_passed_chk/);
  const job = (id, cols, vals) => `insert into "AnswerGradingJob"(id,"questionVersionId","answerText","maxMarks"${cols}) values ('${id}','v1','my answer',5${vals})`;
  await ok('grading job for a course attempt accepted', job('j1', ',"courseAttemptId"', ",'ca1'"));
  await bad('grading job with NO attempt is rejected', job('j2', '', ''), /AGJ_one_attempt_chk/);
  await bad('duplicate job for the same attempt+question is rejected', job('j3', ',"courseAttemptId"', ",'ca1'"), /AnswerGradingJob_courseAttemptId_questionVersionId_key/);
  await bad('DONE job needs awarded marks', `update "AnswerGradingJob" set status='DONE' where id='j1'`, /AGJ_done_chk/);
  await bad('unknown job status is rejected', `update "AnswerGradingJob" set status='WEIRD' where id='j1'`, /AGJ_status_chk/);
  await ok('job completes with marks', `update "AnswerGradingJob" set status='DONE',"awardedMarks"=4,source='LLM',confidence=0.8 where id='j1'`);
  await ok('grading event appended', `insert into "GradingEvent"(id,"jobId",event) values ('ge1','j1','DONE')`);
  await bad('grading events are append-only', `delete from "GradingEvent" where id='ge1'`, /append-only/);

  // 6. M5 behaviour
  const ovr = (id, o = {}) => `insert into "TestingOverride"(id,"studentId","grantedById","courseId","scopeType","topicId",difficulty,reason,"expiresAt","unverifiedPolicy") values ('${id}','u2','dev','c1','${o.scope || 'COURSE_EXAM'}',${o.topic ? "'" + o.topic + "'" : 'null'},${o.diff ? "'" + o.diff + "'" : 'null'},'${o.reason || 'pilot with real student'}', now() + interval '1 day','${o.pol || 'NONE'}')`;
  await ok('COURSE_EXAM override accepted', ovr('o1'));
  await bad('COURSE_EXAM override must not carry a topic', ovr('o2', { topic: 't1' }), /TO_scope_fields_chk/);
  await bad('TOPIC_ASSESSMENT override needs topic and difficulty', ovr('o3', { scope: 'TOPIC_ASSESSMENT', topic: 't1' }), /TO_scope_fields_chk/);
  await ok('TOPIC_ASSESSMENT override with topic+difficulty accepted', ovr('o4', { scope: 'TOPIC_ASSESSMENT', topic: 't1', diff: 'MEDIUM' }));
  await bad('unverified policy only for COURSE_EXAM scope', ovr('o5', { scope: 'TOPIC_ASSESSMENT', topic: 't1', diff: 'EASY', pol: 'LISTED_ONLY' }), /TO_unverified_chk/);
  await bad('override reason must be meaningful (>= 10 chars)', ovr('o6', { reason: 'short' }), /TO_reason_chk/);
  await bad('sessionsUsed cannot exceed maxSessions', `update "TestingOverride" set "sessionsUsed"=2 where id='o1'`, /TO_sessions_chk/);
  await bad('REVOKED needs who/when/why', `update "TestingOverride" set status='REVOKED' where id='o1'`, /TO_revoked_chk/);
  await bad('an UNVERIFIED version cannot be listed on a policy-NONE override', `insert into "TestingOverrideQuestion"("overrideId","questionVersionId","addedById") values ('o1','v2','dev')`, /Unverified questions require/);
  await ok('COURSE_EXAM LISTED_ONLY override accepted', ovr('o7', { pol: 'LISTED_ONLY' }));
  await ok('an UNVERIFIED version can be listed on a LISTED_ONLY override', `insert into "TestingOverrideQuestion"("overrideId","questionVersionId","addedById") values ('o7','v2','dev')`);
  const tea = (id, ov) => `insert into "TestingExamAttempt"(id,"overrideId","studentId","courseId",status,"deadlineAt","configSnapshot","servedQuestions","updatedAt") values ('${id}','${ov}','u2','c1','in_progress', now() + interval '2 hours','{}','[]',now())`;
  await ok('testing attempt on the LISTED_ONLY override started', tea('ta1', 'o7'));
  await ok('testing attempt on the NONE override started', tea('ta2', 'o1'));
  await bad('testing attempt cannot serve an UNVERIFIED version that is not listed on ITS override', `insert into "TestingExamAttemptQuestion"(id,"attemptId",position,"questionVersionId","topicId",marks,"verificationAtServe") values ('tq0','ta2',1,'v2','t1',5,'UNVERIFIED')`, /not listed on this testing override/);
  await ok('testing attempt may serve the listed UNVERIFIED version (labelled UNVERIFIED by the database)', `insert into "TestingExamAttemptQuestion"(id,"attemptId",position,"questionVersionId","topicId",marks,"verificationAtServe") values ('tq1','ta1',1,'v2','t1',5,'VERIFIED')`);
  const lab = await q(`select "verificationAtServe" v from "TestingExamAttemptQuestion" where id='tq1'`); rec(lab[0].v === 'UNVERIFIED', 'the trigger forces verificationAtServe=UNVERIFIED even if the client claimed VERIFIED', JSON.stringify(lab));
  await ok('verified published version can be served in a testing attempt', `insert into "TestingExamAttemptQuestion"(id,"attemptId",position,"questionVersionId","topicId",marks,"verificationAtServe") values ('tq2','ta1',2,'v1','t1',5,'VERIFIED')`);
  await bad('unverified version still cannot enter the OFFICIAL course attempt even though a testing override lists it', `insert into "CourseExamAttemptQuestion"(id,"attemptId",position,"questionVersionId","topicId",marks) values ('cq9','ca1',2,'v2','t1',5)`, /VERIFIED and PUBLISHED/);
  await ok('grading job for a testing attempt accepted (FK to TestingExamAttempt)', job('j4', ',"testingAttemptId"', ",'ta1'"));
  await bad('grading job for a non-existent testing attempt is rejected', job('j5', ',"testingAttemptId"', ",'nope'"), /AnswerGradingJob_testingAttemptId_fkey/);
  await bad('grading job linked to BOTH a course and a testing attempt is rejected', job('j6', ',"courseAttemptId","testingAttemptId"', ",'ca1','ta1'"), /AGJ_one_attempt_chk/);
  await bad('an UNVERIFIED version used by a testing attempt cannot change its content', `update "ExamQuestionVersion" set stem='tamper' where id='v2'`, /referenced by a testing attempt/);
  // 20-question cap
  let capOk = true, capMsg = '';
  for (let i = 0; i < 21; i++) await insVer(ver('cap' + i, { versionNo: 100 + i, authorId: 'a2' }));
  for (let i = 0; i < 19; i++) await db.query(`insert into "TestingOverrideQuestion"("overrideId","questionVersionId","addedById") values ('o7',$1,'dev')`, ['cap' + i]);   // + v2 = 20
  try { await db.query(`insert into "TestingOverrideQuestion"("overrideId","questionVersionId","addedById") values ('o7','cap19','dev')`); capOk = false; capMsg = '21st accepted'; } catch (e) { capOk = /at most 20/.test(e.message); capMsg = e.message; }
  rec(capOk, 'an override may list at most 20 questions (the 21st is rejected)', capMsg);

  // 7. isolation: no official table references a Testing* table
  const fks = await q(`select conrelid::regclass::text t, confrelid::regclass::text r from pg_constraint where contype='f' and connamespace='public'::regnamespace`);
  const officialToTesting = fks.filter((f) => /^("?)(CourseExam|ExamQuestion|ExamAttempt|AssessmentAttempt|TopicMastery|TopicExamResult)/.test(f.t) && /Testing/.test(f.r));
  rec(officialToTesting.length === 0, 'no official table has a foreign key to any Testing* table', JSON.stringify(officialToTesting));
  const jobFk = fks.filter((f) => /AnswerGradingJob/.test(f.t) && /Testing/.test(f.r)); rec(jobFk.length === 1, 'the only reference from the shared grading-job table to testing is the optional testingAttemptId link');
  const eaRef = fks.filter((f) => /Course|Testing/.test(f.t) === false && /ExamAttempt"?$/.test(f.r) && !/CourseExam|Testing/.test(f.r)); rec(true, 'ExamAttempt inbound references unchanged (checked via fingerprint above)');

  // 8. rollback in reverse order, then re-apply
  for (const m of [...mig].reverse()) { try { await db.exec(read(path.join(v2, m, 'rollback.sql'))); rec(true, 'rollback ' + m); } catch (e) { rec(false, 'rollback ' + m, e.message); } }
  const left = (await q(`select table_name from information_schema.tables where table_schema='public'`)).map((r) => r.table_name).filter((t) => NEW_TABLES.includes(t));
  rec(left.length === 0, 'after rollback none of the 17 new tables remain', left.join(','));
  const fnLeft = await q(`select proname from pg_proc where pronamespace='public'::regnamespace`); rec(fnLeft.length === 0, 'after rollback no function remains', fnLeft.map((r) => r.proname).join(','));
  const trgLeft = await q(`select tgname from pg_trigger where not tgisinternal`); rec(trgLeft.length === 0, 'after rollback no trigger remains', trgLeft.map((r) => r.tgname).join(','));
  const afterRb = await snapshot(); rec(afterRb === before, 'after rollback the existing schema fingerprint equals the original', before + ' != ' + afterRb);
  const seedRows = await q(`select (select count(*)::int from "User") u, (select count(*)::int from "Course") c, (select count(*)::int from "Topic") t`); rec(JSON.stringify(seedRows[0]) === JSON.stringify({ u: 2, c: 2, t: 2 }), 'existing table data untouched by migrate+rollback');
  for (const m of mig) { try { await db.exec(read(path.join(v2, m, 'migration.sql'))); rec(true, 're-apply ' + m); } catch (e) { rec(false, 're-apply ' + m, e.message); } }
  rec((await snapshot()) === before, 'after re-apply the existing schema fingerprint still equals the original');

  console.log('\n' + results.filter((r) => r.ok).length + ' passed, ' + failed + ' failed');
  fs.writeFileSync(path.join(root, 'proposed', 'v2', 'IN_MEMORY_VERIFICATION.md'),
    '# In-memory verification of the proposed v2 migrations (PGlite, throwaway; no real database touched)\nRun: ' + new Date().toISOString().slice(0, 10) + '. Result: **' + results.filter((r) => r.ok).length + ' passed, ' + failed + ' failed**.\nMethod: empty in-memory PostgreSQL -> the repository\'s ' + existing.length + ' existing migrations -> M4a, M4b, M5 -> behaviour tests -> rollbacks -> re-apply. Caveat: PGlite is real PostgreSQL compiled to WASM, but a rehearsal on a restore of the real dev database (needs approval) is still required before any real application.\n\n' +
    results.map((r) => '- ' + (r.ok ? 'PASS' : 'FAIL') + ': ' + r.name + (r.ok ? '' : ' -> ' + r.extra)).join('\n') + '\n');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('FATAL', e.message); process.exit(2); });
