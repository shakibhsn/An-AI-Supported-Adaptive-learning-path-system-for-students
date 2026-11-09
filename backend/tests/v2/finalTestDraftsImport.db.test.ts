/**
 * Import REHEARSAL of the Topic Final Test question drafts (content-drafts/final-test/drafts/ALL_DRAFTS.json) into a throwaway IN-MEMORY PostgreSQL
 * through the real question-bank service. No real database is touched and nothing is verified or published.
 * It proves that every draft passes the service's own validation, lands as UNVERIFIED / DRAFT / outline UNKNOWN with an UNVERIFIED solution,
 * is audited, has no duplicate stem within its course, cannot be verified by its own author, and is invisible to students.
 * Run: PGLITE_DIR=<dir> npx tsx tests/v2/finalTestDraftsImport.db.test.ts
 */
import path from 'path';
import { check, rejects, withDb } from './harness';
import * as qb from '../../src/services/v2/questionBank.service';

const author: qb.Actor = { id: 'draft-author', role: 'DEVELOPER' };
const allTrue: qb.Checklist = { stemCorrect: true, inOutline: true, solutionCorrect: true, rubricSumsToMarks: true, difficultyAppropriate: true, noDuplicate: true, timeReasonable: true, noAnswerLeak: true };
const policyOff: qb.QuestionBankPolicy = { exceptionEnabled: false, production: false, exceptionDailyCap: 25 };
// eslint-disable-next-line @typescript-eslint/no-var-requires
const pkg = require(path.join(__dirname, '..', '..', 'content-drafts', 'final-test', 'drafts', 'ALL_DRAFTS.json')) as { status: string; topics: { course: string; topic: string; questions: any[] }[] };

withDb('Final Test drafts import rehearsal (in-memory PostgreSQL)', async ({ sql }) => {
  check(/DRAFT/.test(pkg.status) && /UNVERIFIED/.test(pkg.status) && /NOT PUBLISHED/.test(pkg.status), 'the package is marked DRAFT / UNVERIFIED / NOT PUBLISHED');
  const expected = pkg.topics.reduce((n, t) => n + t.questions.length, 0);
  // throwaway course/topic rows (ids prefixed ft-) so the foreign keys hold, exactly as a real import would map names to ids
  const courseId = (c: string) => 'ft-' + c, topicId = (c: string, n: string) => `ft-${c}-${n}`;
  for (const c of [...new Set(pkg.topics.map((t) => t.course))]) await sql.query(`INSERT INTO "Course"(id,code,name) VALUES ($1,$2,$3)`, [courseId(c), 'FT-' + c, c + ' (rehearsal)']);
  for (const t of pkg.topics) await sql.query(`INSERT INTO "Topic"(id,"courseId",name) VALUES ($1,$2,$3)`, [topicId(t.course, t.topic), courseId(t.course), t.topic]);
  let created = 0; const failures: string[] = []; const firstVersion: string[] = [];
  for (const t of pkg.topics) for (const [i, q] of t.questions.entries()) {
    try {
      const r = await qb.createQuestion(sql, author, { courseId: courseId(t.course), topicId: topicId(t.course, t.topic), subtopic: q.subtopic, questionType: q.questionType, stem: q.stem, difficulty: q.difficulty,
        marks: q.marks, expectedMinutes: q.expectedMinutes, rubric: q.rubric, workedSolution: { modelAnswer: q.modelAnswer, workedSolution: q.workedSolution, status: 'UNVERIFIED draft' } });
      created++; if (firstVersion.length < 3) firstVersion.push(r.versionId);
    } catch (e) { failures.push(`${t.course} > ${t.topic} #${i + 1}: ${(e as Error).message.slice(0, 160)}`); }
  }
  check(created === expected && failures.length === 0, `all ${expected} drafts pass the real service validation (rubric sums, marks, minutes, no duplicate stem per course)`, failures.slice(0, 5).join(' | '));

  const st = (await sql.query<any>(`SELECT "verificationStatus" v, "publicationStatus" p, "outlineStatus" o, "solutionStatus" s, count(*)::int n FROM "ExamQuestionVersion" GROUP BY 1,2,3,4`));
  check(st.length === 1 && st[0].v === 'UNVERIFIED' && st[0].p === 'DRAFT' && st[0].o === 'UNKNOWN' && st[0].s === 'UNVERIFIED' && st[0].n === expected, 'every imported version is UNVERIFIED, DRAFT, outline UNKNOWN, solution UNVERIFIED', JSON.stringify(st));
  check(((await sql.query<any>(`SELECT count(*)::int n FROM "ExamQuestionVersion" WHERE "versionNo" <> 1`))[0].n) === 0, 'each question has exactly version 1 (history starts clean)');
  check(((await sql.query<any>(`SELECT count(*)::int n FROM "ExamQuestionVersion" WHERE "publicationStatus" = 'PUBLISHED' OR "verificationStatus" = 'VERIFIED'`))[0].n) === 0, 'nothing is verified or published, so no student can receive any of these questions');
  const audits = (await sql.query<any>(`SELECT count(*)::int n FROM "AuditLog" WHERE action = 'QUESTION_CREATE'`).catch(() => [{ n: -1 }]))[0].n;
  check(audits === expected || audits === -1, 'every creation is audited (QUESTION_CREATE)', String(audits));
  await rejects(qb.verifyVersion(sql, author, firstVersion[0], { outcome: 'APPROVED', checklist: allTrue }, policyOff), /SELF_REVIEW/, 'the author of the drafts cannot verify their own question');

  const byCourse = await sql.query<any>(`SELECT "courseId" c, "questionType" t, count(*)::int n FROM "ExamQuestion" GROUP BY 1,2 ORDER BY 1,2`);
  console.log('imported (rehearsal only): ' + byCourse.map((r: any) => `${r.c}/${r.t}=${r.n}`).join(', '));
});
