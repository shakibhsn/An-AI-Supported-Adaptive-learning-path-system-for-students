/**
 * Runs the v2 services through the real Prisma adapter against the isolated `the restore-check copy` database (after the v2 migrations were applied there),
 * inside ONE transaction that is deliberately rolled back at the end, so no row is left behind. Run: npx tsx tests/v2/prismaAdapter.minovaTest.ts
 */
import './rehearsalEnv';
import { prisma } from '../../src/prisma';
import { prismaSql } from '../../src/services/v2/sql';
import * as qb from '../../src/services/v2/questionBank.service';
import * as ce from '../../src/services/v2/courseExam.service';
import * as ts from '../../src/services/v2/testingExam.service';
import { makeWorkerDeps, runOnce, attemptProgress } from '../../src/services/v2/gradingWorker.service';
import { FULL_ANSWER, allTrue, dev1, dev2, fakeClock, policyOff, rubricAwareProvider, rubricForMarks, testCfg } from './fixtures';
import { check, finish } from './harness';

class Rollback extends Error {}
const NEW = ['ExamQuestion', 'ExamQuestionVersion', 'ExamQuestionVerification', 'VerificationException', 'AuditLog', 'CourseExamConfig', 'CourseExamTopic', 'CourseExamAttempt', 'CourseExamAttemptQuestion', 'CourseExamResult', 'AnswerGradingJob', 'GradingEvent', 'TestingOverride', 'TestingOverrideQuestion', 'TestingExamAttempt', 'TestingExamAttemptQuestion', 'TestingAssessmentAttempt'];
const counts = async () => { const o: Record<string, number> = {}; for (const t of [...NEW, 'Course', 'Topic', 'User']) o[t] = Number(((await prisma.$queryRawUnsafe(`select count(*)::int c from "${t}"`)) as any[])[0].c); return o; };

(async () => {
  const before = await counts();
  check(NEW.every((t) => typeof before[t] === 'number'), 'precondition: all 17 new tables exist in the restore-check copy (other suites may have left fixture rows; AuditLog is append-only)');
  const clock = fakeClock(), cfg = testCfg();
  try {
    await prisma.$transaction(async (tx) => {
      const sql = prismaSql(tx as any, true);
      await sql.query(`INSERT INTO "Course"(id,code,name) VALUES ('zc1','ZZV2','V2 smoke course')`);
      await sql.query(`INSERT INTO "Topic"(id,"courseId",name) VALUES ('zt1','zc1','Smoke topic 1'),('zt2','zc1','Smoke topic 2')`);
      await sql.query(`INSERT INTO "User"(id,name,"studentId",email,"passwordHash","updatedAt") VALUES ('zu1','Smoke','ZS1','smoke-v2@example.test','h',now())`);
      // question bank through the real adapter (jsonb casts, timestamps, FOR UPDATE, ON CONFLICT)
      const ids: string[] = [];
      for (const [t, type, n, marks] of [['zt1', 'PROBLEM_SOLVING', 2, 5], ['zt2', 'PROBLEM_SOLVING', 2, 5], ['zt1', 'SHORT_ANSWER', 1, 2], ['zt2', 'SHORT_ANSWER', 1, 2]] as const)
        for (let i = 0; i < n; i++) {
          const c = await qb.createQuestion(sql, dev1, { courseId: 'zc1', topicId: t, questionType: type, stem: `Smoke ${t} ${type} ${i}: explain the concept in your own words.`, difficulty: 'MEDIUM', marks, expectedMinutes: 2, rubric: rubricForMarks(marks) }, clock.now);
          await qb.verifyVersion(sql, dev2, c.versionId, { outcome: 'APPROVED', checklist: allTrue }, policyOff, clock.now);
          await qb.setOutline(sql, dev2, c.versionId, 'IN_OUTLINE', 'Week 1', clock.now); await qb.publishVersion(sql, dev2, c.versionId, clock.now); ids.push(c.versionId);
        }
      const cov = await qb.coverage(sql, 'zc1'); check(cov.reduce((s, r) => s + r.published, 0) === 6, 'real adapter: 6 questions created, verified, published and counted by coverage');
      const ps = ids.length;
      // course exam config + a developer self-test attempt through grading
      await ce.saveRules(sql, dev1, 'zc1', { structure: { sections: [{ type: 'PROBLEM_SOLVING', count: 2, marksEach: 5, expectedMinutes: 3 }, { type: 'SHORT_ANSWER', count: 1, marksEach: 2, expectedMinutes: 1.5 }] }, durationSeconds: 1800, minPoolDepth: 1, enabled: true }, clock.now);
      await ce.setCourseTopics(sql, dev1, 'zc1', ['zt1', 'zt2'], clock.now);
      const st = await ce.getState(sql, 'zu1', 'zc1', clock.now); check(st.lockReason === 'TOPICS_INCOMPLETE', 'real adapter: the exam is locked for a student without assessments (fail-closed)');
      const a = await ce.startAttempt(sql, 'zu1', 'zc1', { devTest: true, actorIsDeveloper: true, seed: 1 }, clock.now);
      const v = await ce.getAttemptView(sql, 'zu1', a.attemptId, clock.now);
      check(v.questions.length === 3 && v.remainingMs === 1800_000, 'real adapter: attempt started with 3 questions and a 30 minute server deadline');
      const ans: Record<string, string> = {}; v.questions.forEach((q) => { ans[q.versionId] = FULL_ANSWER; });
      const sv = await ce.saveAnswers(sql, 'zu1', a.attemptId, ans, 0, cfg, clock.now); check(sv.ok, 'real adapter: autosave');
      check((await ce.submitAttempt(sql, 'zu1', a.attemptId, cfg, clock.now)).status === 'grading', 'real adapter: submit enqueues grading');
      const deps = makeWorkerDeps(cfg, rubricAwareProvider(), { clock: clock.now });
      let guard = 0; while ((await runOnce(sql, deps)).claimed > 0 && guard++ < 10) { /* drain */ }
      const prog = await attemptProgress(sql, 'COURSE', a.attemptId); check(prog.ready && prog.total === 3, 'real adapter: the worker graded all answers (FOR UPDATE SKIP LOCKED path)');
      const fin = await ce.finalizeIfReady(sql, a.attemptId, clock.now); check(fin.status === 'completed' && fin.percentage === 100, 'real adapter: attempt finalised at 100%');
      check((await sql.query<any>(`select count(*)::int n from "CourseExamResult"`))[0].n === 0, 'real adapter: a developer self-test wrote no official result');
      // testing override through the real adapter
      const g = await ts.grantOverride(sql, dev1, { studentId: 'zu1', courseId: 'zc1', scopeType: 'COURSE_EXAM', reason: 'adapter smoke test', expiresAt: new Date(clock.t + 86400_000) }, clock.now);
      const t = await ts.startTestingAttempt(sql, 'zu1', g.overrideId, { seed: 2 }, clock.now); check(!!t.attemptId, 'real adapter: a testing session starts');
      void ps;
      throw new Rollback();
    }, { timeout: 120000, maxWait: 10000 });
  } catch (e) { if (!(e instanceof Rollback)) { check(false, 'unexpected error: ' + ((e as Error).stack ?? (e as Error).message)); } else check(true, 'the whole flow was rolled back on purpose'); }
  const after = await counts();
  check(JSON.stringify(after) === JSON.stringify(before), 'after the rollback every new table, Course, Topic and User have exactly the row counts they had before (nothing was left behind)', JSON.stringify(after));
  await prisma.$disconnect();
  finish('v2 services through the Prisma adapter on the restore-check copy (rolled back)');
})();
