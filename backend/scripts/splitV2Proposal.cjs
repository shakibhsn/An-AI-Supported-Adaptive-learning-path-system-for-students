// Offline only. Splits prisma/proposed/v2/generated.sql into three expand-only migrations (+ hardening + rollback + a guard report).
// Writes ONLY under prisma/proposed/v2/migrations/. Never touches prisma/migrations, schema.prisma or any database.
const fs = require('fs'), path = require('path');
const v2 = path.join(__dirname, '..', 'prisma', 'proposed', 'v2');
const NL = String.fromCharCode(10);
const gen = fs.readFileSync(path.join(v2, 'generated.sql'), 'utf8').replace(/\r\n/g, NL);
const groups = {
  M4A: ['ExamQuestion', 'ExamQuestionVersion', 'ExamQuestionVerification', 'VerificationException', 'AuditLog'],
  M4B: ['CourseExamConfig', 'CourseExamTopic', 'CourseExamAttempt', 'CourseExamAttemptQuestion', 'CourseExamResult', 'AnswerGradingJob', 'GradingEvent'],
  M5: ['TestingOverride', 'TestingOverrideQuestion', 'TestingExamAttempt', 'TestingExamAttemptQuestion', 'TestingAssessmentAttempt'],
};
const owner = {}; for (const [g, ts] of Object.entries(groups)) for (const t of ts) owner[t] = g;
// split into statements: a statement is the text up to a line that ends with ';', keeping leading "-- CreateTable" comments
const stmts = []; let cur = [];
for (const line of gen.split(NL)) { cur.push(line); if (line.trimEnd().endsWith(';')) { stmts.push(cur.join(NL).trim()); cur = []; } }
const out = { M4A: [], M4B: [], M5: [] }; const unassigned = [];
for (const s of stmts) {
  const body = s.split(NL).filter((l) => !l.startsWith('--')).join(NL);
  const m = /^(?:CREATE TABLE|ALTER TABLE|CREATE(?: UNIQUE)? INDEX "[^"]+" ON) "([^"]+)"/.exec(body);
  if (!m || !owner[m[1]]) { unassigned.push(s.slice(0, 100)); continue; }
  if (/ADD CONSTRAINT "EQV_exception_fkey"/.test(body)) continue;           // supplied by hardening_m4a.sql (same SQL); declared in the Prisma schema only so the schema matches the database
  let g = owner[m[1]];
  if (/AnswerGradingJob_testingAttemptId_fkey/.test(body)) g = 'M5';       // FK to a table that only exists after M5
  out[g].push(s);
}
if (unassigned.length) { console.error('UNASSIGNED STATEMENTS (refusing to continue):' + NL + unassigned.join(NL)); process.exit(1); }

const meta = {
  M4A: { dir: '20261110090000_question_bank', title: 'M4a question bank, versions, verification, audit', hard: 'hardening_m4a.sql',
    rb: ['DROP TRIGGER IF EXISTS "verification_append_only_trg" ON "ExamQuestionVerification";', 'DROP TRIGGER IF EXISTS "auditlog_no_truncate_trg" ON "AuditLog";', 'DROP TRIGGER IF EXISTS "auditlog_append_only_trg" ON "AuditLog";', 'DROP TRIGGER IF EXISTS "eqv_immutable_trg" ON "ExamQuestionVersion";', 'ALTER TABLE "ExamQuestionVersion" DROP CONSTRAINT IF EXISTS "EQV_exception_fkey";', 'DROP TABLE IF EXISTS "AuditLog";', 'DROP TABLE IF EXISTS "ExamQuestionVerification";', 'DROP TABLE IF EXISTS "VerificationException";', 'ALTER TABLE "ExamQuestion" DROP CONSTRAINT IF EXISTS "ExamQuestion_currentPublishedVersionId_fkey";', 'DROP TABLE IF EXISTS "ExamQuestionVersion";', 'DROP TABLE IF EXISTS "ExamQuestion";', 'DROP FUNCTION IF EXISTS "eqv_immutable_fn"();', 'DROP FUNCTION IF EXISTS "append_only_fn"();'] },
  M4B: { dir: '20261111090000_course_exam', title: 'M4b course exam (official) + asynchronous grading', hard: 'hardening_m4b.sql',
    rb: ['DROP TRIGGER IF EXISTS "gradingevent_append_only_trg" ON "GradingEvent";', 'DROP TRIGGER IF EXISTS "eqv_used_course_trg" ON "ExamQuestionVersion";', 'DROP FUNCTION IF EXISTS "eqv_used_course_fn"();', 'DROP TABLE IF EXISTS "GradingEvent";', 'DROP TABLE IF EXISTS "AnswerGradingJob";', 'DROP TABLE IF EXISTS "CourseExamResult";', 'DROP TABLE IF EXISTS "CourseExamAttemptQuestion";', 'DROP TABLE IF EXISTS "CourseExamAttempt";', 'DROP TABLE IF EXISTS "CourseExamTopic";', 'DROP TABLE IF EXISTS "CourseExamConfig";', 'DROP FUNCTION IF EXISTS "cer_official_attempt_fn"();', 'DROP FUNCTION IF EXISTS "ceaq_published_only_fn"();'] },
  M5: { dir: '20261112090000_testing', title: 'M5 real-student testing (separate tables)', hard: 'hardening_m5.sql',
    rb: ['ALTER TABLE "AnswerGradingJob" DROP CONSTRAINT IF EXISTS "AnswerGradingJob_testingAttemptId_fkey";', 'DROP TRIGGER IF EXISTS "eqv_used_testing_trg" ON "ExamQuestionVersion";', 'DROP FUNCTION IF EXISTS "eqv_used_testing_fn"();', 'DROP TABLE IF EXISTS "TestingAssessmentAttempt";', 'DROP TABLE IF EXISTS "TestingExamAttemptQuestion";', 'DROP TABLE IF EXISTS "TestingExamAttempt";', 'DROP TABLE IF EXISTS "TestingOverrideQuestion";', 'DROP TABLE IF EXISTS "TestingOverride";', 'DROP FUNCTION IF EXISTS "teaq_unverified_fn"();', 'DROP FUNCTION IF EXISTS "toq_limit_fn"();'] },
};
// ordering inside a migration: tables first, then indexes, then foreign keys (Prisma already emits that order; keep it)
const guardRows = [];
for (const g of ['M4A', 'M4B', 'M5']) {
  const d = path.join(v2, 'migrations', meta[g].dir); fs.mkdirSync(d, { recursive: true });
  const hard = fs.readFileSync(path.join(v2, meta[g].hard), 'utf8').replace(/\r\n/g, NL);
  const sql = '-- ' + meta[g].title + ' (EXPAND-ONLY: creates new objects only; alters/drops nothing that exists today). PROPOSED, not applied.' + NL +
    '-- Generated from schema.v2.prisma by prisma migrate diff (offline) + hand-written hardening below.' + NL + NL + out[g].join(NL + NL) + NL + NL + hard;
  fs.writeFileSync(path.join(d, 'migration.sql'), sql);
  fs.writeFileSync(path.join(d, 'rollback.sql'), '-- Rollback for ' + meta[g].title + '. Drops ONLY objects this migration created. Run later migrations\' rollbacks first. Data in these tables is lost: export first.' + NL + 'BEGIN;' + NL + meta[g].rb.join(NL) + NL + 'COMMIT;' + NL);
  guardRows.push(g + ': ' + out[g].length + ' generated statements + hardening; folder ' + meta[g].dir);
}
console.log(guardRows.join(NL));
