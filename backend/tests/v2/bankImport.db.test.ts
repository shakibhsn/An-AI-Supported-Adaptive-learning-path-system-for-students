/** Draft question import: only ever UNVERIFIED / DRAFT / UNKNOWN, idempotent, Developer-only, rejects bad rubrics. In-memory PostgreSQL. */
import { check, rejects, withDb } from './harness';
import { dev1, rubricForMarks, seedPublished } from './fixtures';
import { importDrafts, ImportItem } from '../../src/services/v2/bankImport.service';
import * as ce from '../../src/services/v2/courseExam.service';
import { selectQuestions, mulberry32, PoolItem } from '../../src/services/v2/courseExamSelection';
import { DEFAULT_RULES } from '../../src/services/v2/courseExamConfig';

withDb('draft question import (v2, in-memory PostgreSQL)', async ({ sql }) => {
  const mk = (i: number, topic: string, type: 'PROBLEM_SOLVING' | 'SHORT_ANSWER'): ImportItem => ({ courseId: 'c1', topicId: topic, subtopic: 'Sub', questionType: type, difficulty: 'MEDIUM', marks: type === 'PROBLEM_SOLVING' ? 5 : 2, expectedMinutes: type === 'PROBLEM_SOLVING' ? 3.5 : 1.5,
    stem: `Imported ${type} question number ${i} about ${topic}: explain it carefully.`, rubric: rubricForMarks(type === 'PROBLEM_SOLVING' ? 5 : 2), expectedConcepts: ['a concept'], legacyPracticeQuestionId: `legacy-${type}-${i}` });
  const items = [...Array.from({ length: 6 }, (_, i) => mk(i, 't1', 'PROBLEM_SOLVING')), ...Array.from({ length: 4 }, (_, i) => mk(i, 't2', 'SHORT_ANSWER'))];

  await rejects(importDrafts(sql, { id: 'x', role: 'STUDENT' as any }, items), /FORBIDDEN/, 'a non-Developer cannot import');
  const dry = await importDrafts(sql, dev1, items, { dryRun: true });
  check(dry.dryRun && dry.created === 10 && (await sql.query<any>(`SELECT count(*)::int n FROM "ExamQuestion"`))[0].n === 0, 'a dry run reports what would happen and writes nothing');
  const r1 = await importDrafts(sql, dev1, items);
  check(r1.created === 10 && r1.failed.length === 0 && r1.skippedExisting === 0, 'all 10 draft questions are created');
  const st = await sql.query<any>(`SELECT "verificationStatus" v, "publicationStatus" p, "outlineStatus" o, "solutionStatus" s FROM "ExamQuestionVersion"`);
  check(st.length === 10 && st.every((x: any) => x.v === 'UNVERIFIED' && x.p === 'DRAFT' && x.o === 'UNKNOWN' && x.s === 'NONE'), 'every imported version is UNVERIFIED, DRAFT, outline UNKNOWN, with no solution attached');
  check((await sql.query<any>(`SELECT count(*)::int n FROM "ExamQuestion" WHERE "currentPublishedVersionId" IS NOT NULL`))[0].n === 0, 'nothing is published');
  check((await sql.query<any>(`SELECT count(*)::int n FROM "AuditLog" WHERE action='QUESTION_CREATE'`))[0].n === 10, 'each creation is audited');
  const r2 = await importDrafts(sql, dev1, items);
  check(r2.created === 0 && r2.skippedExisting === 10, 'a second run creates nothing (idempotent)');
  const noLegacy = items.slice(0, 2).map((x) => ({ ...x, legacyPracticeQuestionId: null }));
  const r3 = await importDrafts(sql, dev1, noLegacy);
  check(r3.created === 0 && r3.skippedExisting === 2, 'identical text is skipped even without a legacy id');
  const bad = await importDrafts(sql, dev1, [{ ...mk(99, 't1', 'PROBLEM_SOLVING'), rubric: rubricForMarks(2), legacyPracticeQuestionId: 'legacy-bad' }]);
  check(bad.created === 0 && bad.failed.length === 1 && bad.failed[0].code === 'INVALID_RUBRIC', 'a rubric that does not add up to the marks is rejected, not imported');

  // an unverified import is not usable by an official exam
  await ce.saveRules(sql, dev1, 'c1', { structure: { sections: [{ type: 'PROBLEM_SOLVING', count: 2, marksEach: 5, expectedMinutes: 3 }] }, durationSeconds: 3600, enabled: true, minPoolDepth: 1 });
  await ce.setCourseTopics(sql, dev1, 'c1', ['t1']);
  await rejects(ce.startAttempt(sql, 'u1', 'c1', { devTest: true, actorIsDeveloper: true }), /POOL_INSUFFICIENT/, 'imported drafts are NOT served by an exam (pool needs VERIFIED + PUBLISHED)');

  // selection simulation used by the coverage report: with a verified pool the selector balances topics and reports shortages
  await seedPublished(sql, 'c1', ['t1', 't2'], 0, 0, 'none');
  const pool: PoolItem[] = []; for (let t = 0; t < 4; t++) for (let i = 0; i < 12; i++) pool.push({ versionId: `v${t}-${i}`, questionId: `q${t}-${i}`, topicId: 't' + t, questionType: 'PROBLEM_SOLVING', marks: 5, stemHash: `h${t}-${i}`, expectedMinutes: 3.5 });
  const sel = selectQuestions(pool, { structure: { sections: [{ type: 'PROBLEM_SOLVING', count: 24, marksEach: 5, expectedMinutes: 3.5 }] }, minPoolDepth: 2 }, ['t0', 't1', 't2', 't3'], new Set(), mulberry32(1));
  check(sel.shortages.length === 0 && Object.values(sel.perTopic).every((n) => n === 6), 'selector simulation: 4 topics x 12 questions gives 6 per topic, no shortage');
  const thin = selectQuestions(pool.slice(0, 30), { structure: { sections: [{ type: 'PROBLEM_SOLVING', count: 24, marksEach: 5, expectedMinutes: 3.5 }] }, minPoolDepth: 2 }, ['t0', 't1', 't2', 't3'], new Set(), mulberry32(1));
  check(thin.shortages.some((s) => s.reason === 'POOL_TOO_SHALLOW'), 'selector simulation: a pool without the required 2x depth is reported as too shallow');
  void DEFAULT_RULES;
});
