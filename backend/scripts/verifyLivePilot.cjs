/**
 * READ-ONLY verifier for the live Stage A checks on studyguard. Run it AFTER the account owners have done the manual steps in the browser:
 *   node scripts/verifyLivePilot.cjs --baseline=<baseline json> --log=<backend log file> [--student=<student email>]
 * It only runs SELECTs and reads the backend log; it never logs in as anyone, never reads passwords or tokens, prints no credentials.
 * Evidence it looks for: Developer calls to all eight tabs, role-less 404s, a testing grant, a student testing attempt marked testing, official
 * counts unchanged versus the baseline taken before activation, audit entries, and no AI/Groq call.
 */
const fs = require('fs'), path = require('path');
const { PrismaClient } = require(path.join(__dirname, '..', 'node_modules', '@prisma', 'client'));
const arg = (n) => (process.argv.find((a) => a.startsWith(`--${n}=`)) || '').slice(n.length + 3);
const out = []; const ok = (c, label, extra) => { out.push(`${c ? 'PASS' : 'PENDING/FAIL'}: ${label}${extra ? '  ' + extra : ''}`); };

(async () => {
  const prisma = new PrismaClient(); const q = (s, ...a) => prisma.$queryRawUnsafe(s, ...a);
  const db = (await q('select current_database() d'))[0].d; ok(db === 'studyguard', 'target database is studyguard', db);
  const base = JSON.parse(fs.readFileSync(arg('baseline'), 'utf8'));
  const now = (await q(`select (select count(*)::int from "AssessmentAttempt") attempts, (select count(*)::int from "TopicMastery") mastery, (select count(*)::int from "LearningActivity") activity, (select count(*)::int from "LearningPath") paths, (select count(*)::int from "CourseExamResult") course_results, (select count(*)::int from "TopicExamResult") topic_results, (select count(*)::int from "ExamAttempt") topic_exam_attempts, (select count(*)::int from "User") users, (select count(*)::int from "UserRole") roles, (select count(*)::int from "TestingOverride") grants, (select count(*)::int from "TestingAssessmentAttempt") testing_assess, (select count(*)::int from "TestingExamAttempt") testing_exam, (select count(*)::int from "AuditLog") audit`))[0];
  console.log('baseline:', JSON.stringify(base)); console.log('now     :', JSON.stringify(now));
  // other students are free to use the app meanwhile, so compare the pilot student's own official rows when a student is named
  const email = (arg('student') || '').toLowerCase();
  if (email) {
    const u = (await q(`select id from "User" where lower(email)=$1`, email))[0]; ok(!!u, 'pilot student account exists', email);
    if (u) {
      const g = await q(`select o.id, o."scopeType", o.difficulty, o.status, o."sessionsUsed", o."maxSessions", to_char(o."expiresAt",'YYYY-MM-DD HH24:MI') expires from "TestingOverride" o where o."studentId"=$1 order by o."createdAt" desc`, u.id);
      ok(g.length > 0, 'a testing grant exists for the pilot student (created through the Developer Panel)', JSON.stringify(g[0] || {}));
      const a = await q(`select a.id, a.status, a.difficulty, a."overrideId" is not null linked, a.percentage from "TestingAssessmentAttempt" a where a."userId"=$1 order by a."startedAt" desc`, u.id);
      ok(a.length > 0, 'the student has a testing attempt stored in the TestingAssessmentAttempt table (not the official one)', JSON.stringify(a[0] || {}));
      const off = (await q(`select (select count(*)::int from "AssessmentAttempt" where "userId"=$1 and "createdAt" > now() at time zone 'utc' - interval '12 hours') official_attempts_12h, (select count(*)::int from "TopicMastery" where "userId"=$1 and "updatedAt" > now() at time zone 'utc' - interval '12 hours') mastery_touched_12h, (select count(*)::int from "LearningPath" where "userId"=$1 and "updatedAt" > now() at time zone 'utc' - interval '12 hours') paths_touched_12h, (select count(*)::int from "CourseExamResult" where "userId"=$1) course_results`, u.id))[0];
      console.log('pilot student official rows touched in the last 12 hours (should only reflect the student\'s own normal study, not the testing attempt):', JSON.stringify(off));
      const ev = await q(`select action, "actorRole", to_char(at,'HH24:MI:SS') at from "AuditLog" where "entityType" in ('TestingOverride','TestingAssessmentAttempt') order by at desc limit 6`); ok(ev.some((e) => /GRANT/.test(e.action)), 'the grant is in the append-only audit trail', ev.map((e) => e.action).join(', '));
    }
  }
  ok(now.roles === base.roles && now.users >= base.users, 'no role was added or removed (roles ' + base.roles + ' -> ' + now.roles + ')');
  ok(now.course_results === base.course_results && now.topic_results === base.topic_results, 'no course-exam or topic-exam result was created');
  ok(now.testing_exam === base.testing_exam, 'no course-exam testing attempt was created (Stage A uses assessment testing only)');
  // backend log evidence
  const log = arg('log') && fs.existsSync(arg('log')) ? fs.readFileSync(arg('log'), 'utf8') : '';
  const calls = [...log.matchAll(/"event":"v2\.content_call","userId":"([^"]+)","role":"(DEVELOPER|ADMIN)","method":"[A-Z]+","path":"([^"]+)"/g)].map((m) => m[3]);
  const tabs = { readiness: /question-bank\/coverage/, bank: /question-bank\/questions/, queue: /question-bank\/questions/, config: /course-exams\/[^/]+\/config/, grading: /dev\/grading\//, practice: /course-exams\/[^/]+\/state/, testing: /testing-overrides/, audit: /dev\/audit/ };
  ok(log.length > 0, 'backend log supplied');
  ok(/"event":"v2\.worker_started"/.test(log), 'log: v2.worker_started');
  for (const [t, re] of Object.entries(tabs)) { if (t === 'practice') { out.push('MANUAL: the "practice" tab makes no separate API call; confirm by eye that it opens'); continue; } ok(calls.some((p) => re.test(p)), `log: Developer call seen for the "${t}" tab`); }
  const denied = (log.match(/"event":"v2\.denied","why":"not_privileged"/g) || []).length;
  ok(denied > 0, 'log: at least one role-less account was refused on a Developer route (404)', 'count ' + denied);
  ok(!/"event":"ai\.call/.test(log), 'log: no AI/Groq call was made');
  ok(!/"event":"v2\.tick_failed|"event":"error"/.test(log), 'log: no worker or server error');
  console.log('\n' + out.join('\n')); await prisma.$disconnect();
})().catch((e) => { console.error(String(e.message).replace(/postgres(ql)?:\/\/\S+/g, '[url]')); process.exit(1); });
