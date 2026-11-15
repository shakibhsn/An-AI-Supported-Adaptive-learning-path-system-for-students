/**
 * Final Test DRAFT IMPORT: the read-only planner (dry run) and the guarded importer, on a throwaway IN-MEMORY PostgreSQL. No real database is touched.
 *  - the dry run writes nothing and predicts exactly what an import does (validation, course / topic references, duplicates, practice similarity);
 *  - an import creates only UNVERIFIED / DRAFT / outline UNKNOWN questions with an UNVERIFIED model solution, audited, for the selected topics only;
 *  - it is idempotent, never touches practice questions, refuses non-Developers and packages not marked as drafts;
 *  - after an import the author still cannot verify their own question, and nothing is visible to students.
 * Run: PGLITE_DIR=<dir> npx tsx tests/v2/finalTestDraftImportPlan.db.test.ts
 */
import path from 'path';
import { check, withDb } from './harness';
import * as qb from '../../src/services/v2/questionBank.service';
import { planDraftImport, applyDraftImport, draftId, DraftPackage } from '../../src/services/v2/finalTestDraftImport.service';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const pkg = require(path.join(__dirname, '..', '..', 'content-drafts', 'final-test', 'drafts', 'ALL_DRAFTS.json')) as DraftPackage;
const author: qb.Actor = { id: 'draft-author', role: 'DEVELOPER' }, reviewer: qb.Actor = { id: 'second-reviewer', role: 'DEVELOPER' };
const allTrue: qb.Checklist = { stemCorrect: true, inOutline: true, solutionCorrect: true, rubricSumsToMarks: true, difficultyAppropriate: true, noDuplicate: true, timeReasonable: true, noAnswerLeak: true };
const policyOff: qb.QuestionBankPolicy = { exceptionEnabled: false, production: false, exceptionDailyCap: 25 };

withDb('Final Test draft import planner and importer (in-memory PostgreSQL)', async ({ sql }) => {
  const count = async (t: string) => ((await sql.query<any>(`SELECT count(*)::int n FROM "${t}"`))[0].n as number);
  // the real course codes and topic names, as in studyguard (the migrations may already have seeded some rows: reuse them, never duplicate)
  const courseIds = new Map<string, string>(); const topicIds = new Map<string, string>();
  for (const c of [...new Set(pkg.topics.map((t) => t.course))]) {
    await sql.query(`INSERT INTO "Course"(id,code,name) VALUES ($1,$2,$3) ON CONFLICT (code) DO NOTHING`, ['c-' + c, c, c + ' course']);
    courseIds.set(c, (await sql.query<any>(`SELECT id FROM "Course" WHERE code=$1`, [c]))[0].id);
  }
  for (const t of pkg.topics) {
    const cid = courseIds.get(t.course)!; const have = await sql.query<any>(`SELECT id FROM "Topic" WHERE "courseId"=$1 AND name=$2`, [cid, t.topic]);
    if (!have.length) await sql.query(`INSERT INTO "Topic"(id,"courseId",name) VALUES ($1,$2,$3)`, [`t-${t.course}-${t.topic}`, cid, t.topic]);
    topicIds.set(`${t.course}|${t.topic}`, (await sql.query<any>(`SELECT id FROM "Topic" WHERE "courseId"=$1 AND name=$2`, [cid, t.topic]))[0].id);
  }
  const CA = courseIds.get('CA')!, CACHE = topicIds.get('CA|Cache Memory')!, PIPE = topicIds.get('CA|Pipelining')!;
  await sql.query(`DELETE FROM "PracticeQuestion" WHERE "courseId" = ANY($1::text[])`, [[...courseIds.values()]]).catch(() => undefined);   // a throwaway database: start from no practice questions
  const cache = pkg.topics.find((t) => t.course === 'CA' && t.topic === 'Cache Memory')!;
  const pipe = pkg.topics.find((t) => t.course === 'CA' && t.topic === 'Pipelining')!;
  // a practice question identical to one draft, another very close to a second draft, and an existing bank question identical to a third draft
  await sql.query(`INSERT INTO "PracticeQuestion"(id,"courseId","topicId",question,options,"correctAnswer","questionType") VALUES ('p1',$2,$3,$1,'[]'::jsonb,'','SHORT_ANSWER')`, [cache.questions[16].stem, CA, CACHE]);
  await sql.query(`INSERT INTO "PracticeQuestion"(id,"courseId","topicId",question,options,"correctAnswer","questionType") VALUES ('p2',$2,$3,$1,'[]'::jsonb,'','SHORT_ANSWER')`, [cache.questions[17].stem + ' Explain briefly.', CA, CACHE]);
  await qb.createQuestion(sql, author, { courseId: CA, topicId: PIPE, subtopic: pipe.questions[0].subtopic, questionType: pipe.questions[0].questionType as any, stem: pipe.questions[0].stem, difficulty: pipe.questions[0].difficulty as any, marks: pipe.questions[0].marks, expectedMinutes: pipe.questions[0].expectedMinutes, rubric: pipe.questions[0].rubric });
  const before = { q: await count('ExamQuestion'), v: await count('ExamQuestionVersion'), a: await count('AuditLog'), p: await count('PracticeQuestion') };

  // ---- the dry run
  const inv = { [draftId('CA', 'Cache Memory', 19)]: { qualityFlags: 1, topicLevelDecision: false, subtopicUnconfirmed: true } };
  const plan = await planDraftImport(sql, pkg, inv);
  const after = { q: await count('ExamQuestion'), v: await count('ExamQuestionVersion'), a: await count('AuditLog'), p: await count('PracticeQuestion') };
  check(JSON.stringify(before) === JSON.stringify(after), 'DRY RUN: nothing is written (questions, versions, audit log and practice questions unchanged)', JSON.stringify([before, after]));
  const st = (id: string) => plan.rows.find((r) => r.id === id)!;
  check(plan.rows.length === 1140 && plan.summary.total === 1140, 'DRY RUN: every one of the 1,140 drafts gets a prediction');
  check(st(draftId('CA', 'Cache Memory', 17)).status === 'DUPLICATE_OF_PRACTICE', 'DRY RUN: a draft identical to a practice question is NOT importable');
  check(st(draftId('CA', 'Cache Memory', 18)).status === 'IMPORTABLE' && (st(draftId('CA', 'Cache Memory', 18)).similarToPractice ?? 0) >= 0.6, 'DRY RUN: a draft close to a practice question is importable but flagged for an answer-leak check', JSON.stringify(st(draftId('CA', 'Cache Memory', 18))));
  check(st(draftId('CA', 'Pipelining', 1)).status === 'DUPLICATE_IN_BANK', 'DRY RUN: a draft already in the bank (same per-course fingerprint as createQuestion) is reported and would be skipped');
  const refs = await planDraftImport(sql, { status: 'DRAFT - UNVERIFIED', topics: [{ course: 'CA', topic: 'No Such Topic', questions: [cache.questions[3]] }, { course: 'XX', topic: 'Anything', questions: [cache.questions[4]] }] });
  check(refs.rows[0].status === 'UNKNOWN_TOPIC' && refs.rows[1].status === 'UNKNOWN_COURSE', 'DRY RUN: a draft whose topic or course does not exist is rejected (no course or topic is ever created)', JSON.stringify(refs.rows.map((r) => r.status)));
  check(plan.rows.filter((r) => r.status === 'IMPORTABLE').length === 1138, 'DRY RUN: every other draft resolves to its real course and topic and is importable', String(plan.rows.filter((r) => r.status === 'IMPORTABLE').length));
  check(st(draftId('CA', 'Cache Memory', 19)).needsOutlineDecision && st(draftId('CA', 'Cache Memory', 19)).qualityFlags === 1, 'DRY RUN: inventory flags (outline decision, quality) are carried into the plan');
  const bad: DraftPackage = { status: 'DRAFT - UNVERIFIED', topics: [{ course: 'CA', topic: 'Cache Memory', questions: [
    { ...cache.questions[0], stem: 'Bad rubric question about caches: compute the hit rate and justify it.', rubric: [{ id: 'c1', text: 'something', marks: 1 }] },
    { ...cache.questions[1], stem: 'A question without a model answer: explain the write buffer in a cache.', modelAnswer: '' },
    { ...cache.questions[2], stem: 'An MCQ cannot be a written Final Test question: which is faster?', questionType: 'MCQ' },
  ] }] };
  const bp = await planDraftImport(sql, bad);
  check(bp.rows[0].status === 'INVALID' && /INVALID_RUBRIC/.test(bp.rows[0].problems[0]) && bp.rows[1].status === 'MISSING_FIELDS' && /modelAnswer/.test(bp.rows[1].problems[0]) && bp.rows[2].status === 'INVALID', 'DRY RUN: invalid rubric, a missing model answer and a non-written type are rejected with the reason', JSON.stringify(bp.rows.map((r) => [r.status, r.problems[0]])));
  let refused = ''; try { await planDraftImport(sql, { status: 'PUBLISHED', topics: [] }); } catch (e: any) { refused = e.code; }
  check(refused === 'NOT_A_DRAFT_PACKAGE', 'DRY RUN: a package that is not marked DRAFT / UNVERIFIED is refused');

  // ---- the import (selected topics only)
  let forbidden = ''; try { await applyDraftImport(sql, { id: 's', role: 'STUDENT' as any }, pkg, plan, {}); } catch (e: any) { forbidden = e.code; }
  check(forbidden === 'FORBIDDEN', 'IMPORT: only a Developer or Admin can import');
  const onlyCache = (r: any) => r.course === 'CA' && r.topic === 'Cache Memory';
  const rep = await applyDraftImport(sql, author, pkg, plan, { only: onlyCache });
  check(rep.considered === 20 && rep.created === 19 && rep.skipped === 1 && rep.failed.length === 0, 'IMPORT: only the selected topic is imported (19 created; the practice duplicate skipped)', JSON.stringify(rep).slice(0, 200));
  const vs = await sql.query<any>(`SELECT v."verificationStatus" vs, v."publicationStatus" ps, v."outlineStatus" os, v."solutionStatus" ss, v."workedSolution" ws, v."authorId" a FROM "ExamQuestionVersion" v JOIN "ExamQuestion" q ON q.id=v."questionId" WHERE q."topicId"=$1`, [CACHE]);
  check(vs.length === 19 && vs.every((v) => v.vs === 'UNVERIFIED' && v.ps === 'DRAFT' && v.os === 'UNKNOWN' && v.ss === 'UNVERIFIED' && v.a === 'draft-author' && typeof v.ws?.modelAnswer === 'string' && v.ws.modelAnswer.length > 10), 'IMPORT: every question is UNVERIFIED, DRAFT, outline UNKNOWN, with its model answer stored as an UNVERIFIED solution, authored by the importer');
  check((await sql.query<any>(`SELECT count(*)::int n FROM "AuditLog" WHERE action='QUESTION_CREATE'`))[0].n === 20, 'AUDIT: every created question is audited (QUESTION_CREATE: 1 seeded + 19 imported)');
  check((await count('PracticeQuestion')) === 2, 'IMPORT: practice questions are untouched');
  check((await sql.query<any>(`SELECT count(*)::int n FROM "ExamQuestionVersion" WHERE "verificationStatus"='VERIFIED' OR "publicationStatus"='PUBLISHED'`))[0].n === 0, 'IMPORT: nothing is verified or published, so no student can receive any of it');
  // idempotence
  const plan2 = await planDraftImport(sql, pkg);
  check(plan2.rows.filter(onlyCache).filter((r) => r.status === 'DUPLICATE_IN_BANK').length === 19, 'IDEMPOTENT: after the import the dry run shows those 19 as already in the bank');
  const rep2 = await applyDraftImport(sql, author, pkg, plan, { only: onlyCache });   // even with the OLD plan, the write-time duplicate check holds
  check(rep2.created === 0 && rep2.skipped === 20, 'IDEMPOTENT: importing the same topic again creates nothing (even with a stale plan)', JSON.stringify(rep2));
  // author-verifier rule after an import
  const vid = (await sql.query<any>(`SELECT v.id FROM "ExamQuestionVersion" v JOIN "ExamQuestion" q ON q.id=v."questionId" WHERE q."topicId"=$1 LIMIT 1`, [CACHE]))[0].id;
  let self = ''; try { await qb.verifyVersion(sql, author, vid, { outcome: 'APPROVED', checklist: allTrue }, policyOff); } catch (e: any) { self = e.code; }
  check(self === 'SELF_REVIEW', 'RULE: the importing account (the author) cannot verify an imported question');
  const ok = await qb.verifyVersion(sql, reviewer, vid, { outcome: 'APPROVED', checklist: allTrue }, policyOff);
  check(ok.verified === true, 'RULE: a different reviewer can verify it (the normal audited workflow, not done in any real database)');
  // only-clean selection
  const flagged = await applyDraftImport(sql, author, pkg, await planDraftImport(sql, pkg, { [draftId('CA', 'Pipelining', 2)]: { qualityFlags: 2, topicLevelDecision: false, subtopicUnconfirmed: true } }), { only: (r) => r.course === 'CA' && r.topic === 'Pipelining' && r.qualityFlags === 0 && !r.needsOutlineDecision });
  check(flagged.created === 18 && flagged.considered === 19, 'SELECTION: --only-clean leaves flagged drafts out (18 of the 19 remaining Pipelining drafts)', JSON.stringify(flagged).slice(0, 160));
});
