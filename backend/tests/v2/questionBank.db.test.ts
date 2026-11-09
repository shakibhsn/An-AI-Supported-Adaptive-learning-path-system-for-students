/**
 * Question bank service against the PROPOSED M4a schema, in an in-memory PostgreSQL. Run: PGLITE_DIR=<dir> npx tsx tests/v2/questionBank.db.test.ts
 */
import { check, rejects, withDb } from './harness';
import * as qb from '../../src/services/v2/questionBank.service';
import { Checklist, QuestionBankPolicy } from '../../src/services/v2/questionBank.service';

const dev1: qb.Actor = { id: 'dev1', role: 'DEVELOPER' }, dev2: qb.Actor = { id: 'dev2', role: 'DEVELOPER' }, admin: qb.Actor = { id: 'admin1', role: 'ADMIN' };
const allTrue: Checklist = { stemCorrect: true, inOutline: true, solutionCorrect: true, rubricSumsToMarks: true, difficultyAppropriate: true, noDuplicate: true, timeReasonable: true, noAnswerLeak: true };
const policyOn: QuestionBankPolicy = { exceptionEnabled: true, production: false, exceptionDailyCap: 2 };
const policyOff: QuestionBankPolicy = { exceptionEnabled: false, production: false, exceptionDailyCap: 25 };
const policyProd: QuestionBankPolicy = { exceptionEnabled: false, production: true, exceptionDailyCap: 25 };
const rub = (marks = 5) => [{ id: 'a', text: 'First criterion text', marks: marks - 2 }, { id: 'b', text: 'Second criterion text', marks: 2 }];
const input = (stem: string, o: Partial<qb.QuestionInput> = {}): qb.QuestionInput => ({ courseId: 'c1', topicId: 't1', questionType: 'PROBLEM_SOLVING', stem, difficulty: 'MEDIUM', marks: 5, expectedMinutes: 3.5, rubric: rub(5), ...o });
let tick = 0; const clock = () => new Date(Date.UTC(2026, 10, 7, 9, 0, tick++));

withDb('question bank (v2, in-memory PostgreSQL)', async ({ sql, raw }) => {
  // ---- create + validation
  const a = await qb.createQuestion(sql, dev1, input('Explain how breadth-first search finds shortest paths in an unweighted graph.'), clock);
  check(!!a.questionId && !!a.versionId, 'a question and its version 1 are created');
  const v1 = (await sql.query<any>(`SELECT "versionNo","verificationStatus","publicationStatus","outlineStatus","stemHash" FROM "ExamQuestionVersion" WHERE id=$1`, [a.versionId]))[0];
  check(v1.versionNo === 1 && v1.verificationStatus === 'UNVERIFIED' && v1.publicationStatus === 'DRAFT' && v1.outlineStatus === 'UNKNOWN', 'a new version starts UNVERIFIED, DRAFT, outline UNKNOWN');
  await rejects(qb.createQuestion(sql, { id: 's1', role: 'STUDENT' as any }, input('Student must not create questions here at all.'), clock), /FORBIDDEN/, 'a student role cannot create questions');
  await rejects(qb.createQuestion(sql, dev1, input('Explain how breadth-first search finds shortest paths in an unweighted graph!'), clock), /DUPLICATE_STEM/, 'a question with the same normalised text is rejected as a duplicate');
  await rejects(qb.createQuestion(sql, dev1, input('Rubric that does not sum to the marks of the question.', { rubric: rub(4) }), clock), /INVALID_RUBRIC/, 'a rubric that does not sum to the marks is rejected');
  await rejects(qb.createQuestion(sql, dev1, input('Marks of zero are never acceptable for a question.', { marks: 0, rubric: [] }), clock), /INVALID_MARKS|INVALID_RUBRIC/, 'zero marks are rejected');
  await rejects(qb.createQuestion(sql, dev1, input('An MCQ needs options to be created here.', { questionType: 'MCQ', marks: 1, rubric: [{ id: 'a', text: 'Correct option chosen', marks: 1 }] }), clock), /INVALID_OPTIONS/, 'an MCQ without options is rejected');

  // ---- draft edit
  await qb.updateDraftVersion(sql, dev1, a.versionId, { expectedMinutes: 4 }, clock);
  check(Number((await sql.query<any>(`SELECT "expectedMinutes" m FROM "ExamQuestionVersion" WHERE id=$1`, [a.versionId]))[0].m) === 4, 'an UNVERIFIED draft can be edited');

  // ---- verification rules
  await rejects(qb.verifyVersion(sql, dev1, a.versionId, { outcome: 'APPROVED', checklist: allTrue }, policyOff, clock), /SELF_REVIEW/, 'the author cannot verify their own version');
  await rejects(qb.verifyVersion(sql, dev2, a.versionId, { outcome: 'APPROVED', checklist: { ...allTrue, noAnswerLeak: false } }, policyOff, clock), /CHECKLIST_INCOMPLETE/, 'every checklist item must be confirmed');
  await rejects(qb.verifyVersion(sql, dev2, a.versionId, { outcome: 'CHANGES_REQUESTED', checklist: allTrue }, policyOff, clock), /NOTE_REQUIRED/, 'requesting changes needs an explanation');
  const cr = await qb.verifyVersion(sql, dev2, a.versionId, { outcome: 'CHANGES_REQUESTED', checklist: allTrue, note: 'Rubric criterion b is unclear.' }, policyOff, clock);
  check(cr.verified === false && (await sql.query<any>(`SELECT count(*)::int n FROM "ExamQuestionVerification" WHERE "versionId"=$1`, [a.versionId]))[0].n === 1, 'changes-requested is recorded and does not verify');
  await rejects(qb.publishVersion(sql, dev2, a.versionId, clock), /NOT_VERIFIED/, 'an unverified version cannot be published');
  const ok = await qb.verifyVersion(sql, dev2, a.versionId, { outcome: 'APPROVED', checklist: allTrue }, policyOff, clock);
  check(ok.verified === true, 'a different reviewer can verify');
  await rejects(qb.verifyVersion(sql, dev2, a.versionId, { outcome: 'APPROVED', checklist: allTrue }, policyOff, clock), /ALREADY_VERIFIED/, 'a version cannot be verified twice');
  await rejects(qb.publishVersion(sql, dev2, a.versionId, clock), /NOT_IN_OUTLINE/, 'a verified version needs outline confirmation before publishing');
  await rejects(qb.setOutline(sql, dev2, a.versionId, 'IN_OUTLINE', null, clock), /OUTLINE_REF_REQUIRED/, 'IN_OUTLINE needs a syllabus reference');
  await qb.setOutline(sql, dev2, a.versionId, 'IN_OUTLINE', 'Week 9: Graph traversal', clock);
  await qb.publishVersion(sql, dev2, a.versionId, clock);
  const pub = (await sql.query<any>(`SELECT q."currentPublishedVersionId" cur, v."publicationStatus" ps FROM "ExamQuestion" q JOIN "ExamQuestionVersion" v ON v.id=$1 WHERE q.id=$2`, [a.versionId, a.questionId]))[0];
  check(pub.cur === a.versionId && pub.ps === 'PUBLISHED', 'a verified, in-outline version is published and becomes the current version');
  await rejects(qb.updateDraftVersion(sql, dev1, a.versionId, { stem: 'Changing a verified question stem is not allowed.' }, clock), /IMMUTABLE/, 'a verified/published version cannot be edited through the service');
  await rejects(raw.query(`UPDATE "ExamQuestionVersion" SET stem='bypass attempt in raw SQL' WHERE id='${a.versionId}'`), /immutable/, 'the database also refuses a raw SQL edit of a verified version');

  // ---- new version flow keeps the old one serving
  const nv = await qb.createVersion(sql, dev1, a.questionId, input('Explain how breadth-first search finds shortest paths in unweighted graphs, with an example.'), clock);
  check(nv.versionNo === 2, 'a content change creates version 2 (version 1 is untouched)');
  const stillPub = (await sql.query<any>(`SELECT "currentPublishedVersionId" c FROM "ExamQuestion" WHERE id=$1`, [a.questionId]))[0].c;
  check(stillPub === a.versionId, 'while version 2 is a draft, version 1 keeps serving');
  await qb.verifyVersion(sql, dev2, nv.versionId, { outcome: 'APPROVED', checklist: allTrue }, policyOff, clock);
  await qb.setOutline(sql, dev2, nv.versionId, 'IN_OUTLINE', 'Week 9', clock);
  await qb.publishVersion(sql, dev2, nv.versionId, clock);
  const after = await sql.query<any>(`SELECT "versionNo","publicationStatus" FROM "ExamQuestionVersion" WHERE "questionId"=$1 ORDER BY "versionNo"`, [a.questionId]);
  check(after[0].publicationStatus === 'DRAFT' && after[1].publicationStatus === 'PUBLISHED', 'publishing version 2 supersedes version 1 (v1 -> DRAFT, v2 -> PUBLISHED)');
  check((await sql.query<any>(`SELECT "currentPublishedVersionId" c FROM "ExamQuestion" WHERE id=$1`, [a.questionId]))[0].c === nv.versionId, 'the question points at version 2');

  // ---- unpublish / archive
  await rejects(qb.unpublishVersion(sql, dev2, nv.versionId, 'x', clock), /REASON_REQUIRED/, 'unpublishing needs a reason');
  await qb.unpublishVersion(sql, dev2, nv.versionId, 'wrong topic mapping found', clock);
  check((await sql.query<any>(`SELECT "currentPublishedVersionId" c FROM "ExamQuestion" WHERE id=$1`, [a.questionId]))[0].c === null, 'unpublish clears the current published version');

  // ---- admin verifier exception
  const b = await qb.createQuestion(sql, dev1, input('Describe how a hash table resolves collisions using chaining.', { topicId: 't2' }), clock);
  await rejects(qb.verifyWithException(sql, dev1, dev2, b.versionId, 'only one developer available for this course', allTrue, policyOn, clock), /FORBIDDEN/, 'a Developer cannot approve the exception (Admin only)');
  await rejects(qb.verifyWithException(sql, dev1, admin, b.versionId, 'only one developer available for this course', allTrue, policyOff, clock), /EXCEPTION_DISABLED/, 'the exception is off unless explicitly enabled');
  await rejects(qb.verifyWithException(sql, dev1, admin, b.versionId, 'only one developer available for this course', allTrue, policyProd, clock), /EXCEPTION_DISABLED/, 'the exception is disabled in production');
  await rejects(qb.verifyWithException(sql, dev1, admin, b.versionId, 'too short', allTrue, policyOn, clock), /EXCEPTION_REASON/, 'the exception needs a reason of at least 20 characters');
  await rejects(qb.verifyWithException(sql, dev1, { id: 'dev1', role: 'ADMIN' }, b.versionId, 'author acting as their own approver here', allTrue, policyOn, clock), /EXCEPTION_APPROVER/, 'the approver cannot be the author');
  const ex = await qb.verifyWithException(sql, dev1, admin, b.versionId, 'only one developer available for this course', allTrue, policyOn, clock);
  const exRow = (await sql.query<any>(`SELECT v."verificationStatus" vs, v."verifiedUnderExceptionId" ex, e."approvedById" ap FROM "ExamQuestionVersion" v JOIN "VerificationException" e ON e.id=v."verifiedUnderExceptionId" WHERE v.id=$1`, [b.versionId]))[0];
  check(exRow.vs === 'VERIFIED' && exRow.ex === ex.exceptionId && exRow.ap === 'admin1', 'a limited exception verifies and is linked to the Admin approval');
  check((await sql.query<any>(`SELECT count(*)::int n FROM "AuditLog" WHERE action='VERIFY_EXCEPTION' AND "entityId"=$1`, [b.versionId]))[0].n === 1, 'the exception is audited');
  const c2 = await qb.createQuestion(sql, dev1, input('Explain open addressing and linear probing in hash tables.', { topicId: 't2' }), clock);
  const c3 = await qb.createQuestion(sql, dev1, input('Explain double hashing and why it reduces clustering effects.', { topicId: 't2' }), clock);
  await qb.verifyWithException(sql, dev1, admin, c2.versionId, 'second exception on the same day, documented', allTrue, policyOn, clock);
  await rejects(qb.verifyWithException(sql, dev1, admin, c3.versionId, 'third exception should hit the daily cap', allTrue, policyOn, clock), /EXCEPTION_CAP/, 'the daily exception cap is enforced');

  // ---- solution verification
  const s = await qb.createQuestion(sql, dev1, input('Explain what a minimum spanning tree is and how Kruskal builds it.', { topicId: 't3', workedSolution: { steps: ['a', 'b', 'c'] } }), clock);
  check((await sql.query<any>(`SELECT "solutionStatus" s FROM "ExamQuestionVersion" WHERE id=$1`, [s.versionId]))[0].s === 'UNVERIFIED', 'a worked solution starts UNVERIFIED');
  await rejects(qb.verifySolution(sql, dev1, s.versionId, clock), /SELF_REVIEW/, 'the author cannot verify their own solution');
  await qb.verifySolution(sql, dev2, s.versionId, clock);
  check((await sql.query<any>(`SELECT "solutionStatus" s FROM "ExamQuestionVersion" WHERE id=$1`, [s.versionId]))[0].s === 'VERIFIED', 'another reviewer verifies the solution');

  // ---- coverage
  const cov = await qb.coverage(sql, 'c1');
  const t1 = cov.find((r) => r.topicId === 't1' && r.questionType === 'PROBLEM_SOLVING');
  check(!!t1 && t1.published === 0 && t1.verifiedNotPublished === 1, 'coverage counts a verified-but-unpublished question separately from published ones', JSON.stringify(t1));
  const t2 = cov.find((r) => r.topicId === 't2');
  check(!!t2 && t2.unverified === 1 && t2.verifiedNotPublished === 2, 'coverage counts unverified and verified-only questions per topic', JSON.stringify(t2));

  // ---- archive and audit trail
  await qb.archiveQuestion(sql, dev2, b.questionId, 'topic removed from the course exam', clock);
  check((await sql.query<any>(`SELECT lifecycle l FROM "ExamQuestion" WHERE id=$1`, [b.questionId]))[0].l === 'ARCHIVED', 'archive marks the question ARCHIVED');
  await rejects(qb.createVersion(sql, dev1, b.questionId, input('A new version of an archived question is not allowed.'), clock), /NOT_ACTIVE/, 'an archived question accepts no new versions');
  const acts = (await sql.query<any>(`SELECT action FROM "AuditLog" ORDER BY at`)).map((r) => r.action);
  check(['QUESTION_CREATE', 'VERIFY_APPROVED', 'PUBLISH', 'VERSION_SUPERSEDED', 'UNPUBLISH', 'VERIFY_EXCEPTION', 'ARCHIVE', 'OUTLINE_SET', 'SOLUTION_VERIFIED'].every((x) => acts.includes(x)), 'every state change wrote an audit row', acts.join(','));
  await rejects(raw.query(`UPDATE "AuditLog" SET action='tamper'`), /append-only/, 'the audit trail cannot be edited');
});
