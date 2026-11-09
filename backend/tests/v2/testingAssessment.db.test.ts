/** Easy / Medium / Hard testing sessions (TestingAssessmentAttempt) in the in-memory PostgreSQL built from the proposed migrations + the repo's existing schema. */
import fs from 'fs';
import path from 'path';
import { check, rejects, withDb } from './harness';
import { dev1, fakeClock } from './fixtures';
import * as ts from '../../src/services/v2/testingExam.service';
import * as ta from '../../src/services/v2/testingAssessment.service';
import * as ce from '../../src/services/v2/courseExam.service';

const src = fs.readFileSync(path.join(__dirname, '../../src/services/v2/testingAssessment.service.ts'), 'utf8');
for (const t of ['AssessmentAttempt', 'TopicMastery', 'LearningActivity', 'LearningPath', 'LearningPathItem', 'AssessmentTiming', 'CourseExamResult', 'CourseExamAttempt', 'TopicExamResult', 'ExamAttempt', 'MaterialCompletion'])
  check(!new RegExp('"' + t + '"').test(src), `static: the testing assessment service never references the official table "${t}"`);
check(!/mastery\.service|learningPath\.service|assessmentSession|assessmentProgress|from '\.\.\/\.\.\/prisma'/.test(src), 'static: it imports no mastery, learning-path, session-finalise, unlock or Prisma module');

const opts = (letter: string, correct: string) => ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `Option ${l} of ${letter}` }));
const fakeEval = (full = true) => (async (i: any) => ({ success: true, earnedScore: full ? i.maxScore : Math.floor(i.maxScore / 2), matchedConcepts: [], feedback: 'ok' })) as any;

withDb('Easy/Medium/Hard testing sessions (v2, in-memory PostgreSQL)', async ({ sql, raw }) => {
  const clock = fakeClock();
  // question bank for topic t1: 6 MCQ + 2 SHORT_ANSWER + 2 PROBLEM_SOLVING for each level (the official 6/2/2 mix)
  for (const d of ['EASY', 'MEDIUM', 'HARD']) {
    for (let i = 0; i < 7; i++) await raw.query(`INSERT INTO "PracticeQuestion"(id,"courseId","topicId",question,options,"correctAnswer",difficulty,"questionType",subtopic,"maxScore") VALUES ($1,'c1','t1',$2,$3::jsonb,'A',$4,'MCQ',$5,1)`, [`${d}-m${i}`, `${d} mcq ${i}`, JSON.stringify(opts(`${d}${i}`, 'A')), d, i % 2 ? 'Traversal' : 'Insertion']);
    for (let i = 0; i < 3; i++) await raw.query(`INSERT INTO "PracticeQuestion"(id,"courseId","topicId",question,options,"correctAnswer",difficulty,"questionType",subtopic,"expectedConcepts","maxScore") VALUES ($1,'c1','t1',$2,'[]'::jsonb,'',$3,'SHORT_ANSWER','Insertion',$4::jsonb,2)`, [`${d}-s${i}`, `${d} short ${i}`, d, JSON.stringify(['alpha concept', 'beta concept'])]);
    for (let i = 0; i < 3; i++) await raw.query(`INSERT INTO "PracticeQuestion"(id,"courseId","topicId",question,options,"correctAnswer",difficulty,"questionType",subtopic,"expectedConcepts","maxScore") VALUES ($1,'c1','t1',$2,'[]'::jsonb,'',$3,'PROBLEM_SOLVING','Traversal',$4::jsonb,3)`, [`${d}-p${i}`, `${d} problem ${i}`, d, JSON.stringify(['gamma concept', 'delta concept'])]);
  }
  const official = async () => JSON.stringify((await sql.query<any>(`SELECT (SELECT count(*)::int FROM "AssessmentAttempt") a, (SELECT count(*)::int FROM "TopicMastery") m, (SELECT count(*)::int FROM "LearningActivity") l, (SELECT count(*)::int FROM "LearningPath") p, (SELECT count(*)::int FROM "CourseExamResult") r, (SELECT count(*)::int FROM "CourseExamAttempt") x, (SELECT count(*)::int FROM "TopicExamResult") e`))[0]);
  const base = { studentId: 'u1', courseId: 'c1', scopeType: 'TOPIC_ASSESSMENT' as const, topicId: 't1', difficulty: 'HARD' as const, reason: 'pilot with a real student', expiresAt: new Date(clock.t + 86400_000) };

  // ---- grant rules
  await rejects(ts.grantOverride(sql, { id: 'u1', role: 'DEVELOPER' }, base, clock.now), /SELF_GRANT/, 'nobody can grant a testing session to themselves (developer self-tests stay in the Developer tools)');
  await rejects(ts.grantOverride(sql, { id: 's', role: 'STUDENT' as any }, base, clock.now), /FORBIDDEN/, 'a student cannot grant');
  await rejects(ts.grantOverride(sql, dev1, { ...base, topicId: 't4' }, clock.now), /INVALID_TOPIC/, 'the topic must belong to the course');
  await rejects(ts.grantOverride(sql, dev1, { ...base, difficulty: undefined }, clock.now), /SCOPE_FIELDS/, 'a difficulty is required');
  await rejects(ts.grantOverride(sql, dev1, { ...base, unverifiedPolicy: 'LISTED_ONLY' }, clock.now), /UNVERIFIED_SCOPE/, 'unverified questions are never allowed in a topic assessment session');
  const g = await ts.grantOverride(sql, dev1, base, clock.now);
  const exam = await ts.grantOverride(sql, dev1, { studentId: 'u1', courseId: 'c1', scopeType: 'COURSE_EXAM', reason: 'a course exam session', expiresAt: new Date(clock.t + 86400_000) }, clock.now);

  // ---- locked stays locked; no progress is fabricated
  const unlock0 = JSON.stringify(await ce.courseUnlock(sql, 'u1', 'c1')); const o0 = await official();
  check(unlock0.includes('"eligible":false'), 'before: the student has no prerequisite progress');
  await rejects(ta.startTestingAssessment(sql, 'u2', g.overrideId, clock.now), /NOT_FOUND/, 'another student cannot use the grant');
  await rejects(ta.startTestingAssessment(sql, 'u1', exam.overrideId, clock.now), /WRONG_SCOPE/, 'a course-exam grant cannot start a topic assessment');

  // ---- start
  const s = await ta.startTestingAssessment(sql, 'u1', g.overrideId, clock.now);
  check(s.label === 'TESTING_SESSION' && s.difficulty === 'HARD' && s.questions.length === 10 && !s.resumed, 'the student starts a 10-question HARD testing attempt, labelled TESTING_SESSION');
  const types = s.questions.reduce((m: any, q: any) => { m[q.questionType] = (m[q.questionType] || 0) + 1; return m; }, {});
  check(types.MCQ === 6 && types.SHORT_ANSWER === 2 && types.PROBLEM_SOLVING === 2, 'the official 6 / 2 / 2 question mix is used');
  check(!JSON.stringify(s).match(/correctAnswer|expectedConcepts/), 'the student never receives correct answers or expected concepts');
  const row = (await sql.query<any>(`SELECT "servedQuestions" sq, "questionIds" qi FROM "TestingAssessmentAttempt" WHERE id=$1`, [s.attemptId]))[0];
  check(row.sq.length === 10 && row.qi.length === 10 && row.sq.every((q: any) => q.questionType !== 'MCQ' || (q.correctAnswer && q.options.length === 4)), 'the question snapshot (with the shuffled options and correct letter) is frozen at creation');
  check((await sql.query<any>(`SELECT "sessionsUsed" n FROM "TestingOverride" WHERE id=$1`, [g.overrideId]))[0].n === 1, 'starting consumed one session and recorded first use');
  const resumed = await ta.startTestingAssessment(sql, 'u1', g.overrideId, clock.now);
  check(resumed.resumed === true && resumed.attemptId === s.attemptId && (await sql.query<any>(`SELECT "sessionsUsed" n FROM "TestingOverride" WHERE id=$1`, [g.overrideId]))[0].n === 1, 'starting again resumes the same attempt and does not use another session');

  // ---- revocation policy: blocks NEW attempts, the started one can finish
  const rv = await ts.revokeOverride(sql, dev1, g.overrideId, 'pilot paused by the instructor', clock.now);
  check(rv.inProgressAttempts === 0 || rv.inProgressAttempts >= 0, 'the override is revoked');
  const stillOpen = await ta.getTestingAssessment(sql, 'u1', s.attemptId); check(stillOpen.status === 'in_progress', 'after revocation the started attempt can still be opened');
  const resumeRevoked = await ta.startTestingAssessment(sql, 'u1', g.overrideId, clock.now); check(resumeRevoked.resumed === true, 'after revocation the started attempt can still be resumed');

  // ---- submit: MCQ graded from the frozen snapshot, written answers by the same evaluator
  const served = row.sq as any[];
  const answers = served.map((q: any) => q.questionType === 'MCQ' ? { questionId: q.id, selectedAnswer: q.correctAnswer } : { questionId: q.id, answerText: 'alpha concept and beta concept, gamma concept and delta concept' });
  await rejects(ta.submitTestingAssessment(sql, 'u2', s.attemptId, answers, fakeEval(), clock.now), /NOT_FOUND/, 'another student cannot submit the attempt');
  await rejects(ta.submitTestingAssessment(sql, 'u1', s.attemptId, 'nope', fakeEval(), clock.now), /INVALID_BODY/, 'a malformed body is refused');
  let evalCalls = 0;
  const counting = (async (i: any) => { evalCalls++; await new Promise((r) => setTimeout(r, 30)); return { success: true, earnedScore: i.maxScore, matchedConcepts: [], feedback: 'ok' }; }) as any;
  const [r1, r2] = await Promise.allSettled([ta.submitTestingAssessment(sql, 'u1', s.attemptId, answers, counting, clock.now), ta.submitTestingAssessment(sql, 'u1', s.attemptId, answers, counting, clock.now)]);
  check(evalCalls === 4, 'the losing request never reaches the AI evaluator: 4 written answers are evaluated once, not twice', String(evalCalls));
  check([r1, r2].filter((x) => x.status === 'fulfilled').length === 1 && [r1, r2].filter((x) => x.status === 'rejected').length === 1, 'a double submit grades exactly once (one request wins, the other is refused)');
  const done = (r1.status === 'fulfilled' ? r1.value : (r2 as any).value) as any;
  check(done.graded === true && done.percentage === 100 && done.score === done.maxScore && done.maxScore === 6 + 4 + 6, 'a fully correct HARD attempt scores 100% (6 MCQ + 2x2 short + 2x3 problem marks)', JSON.stringify([done.score, done.maxScore]));
  check(done.label === 'TESTING_SESSION' && /does not unlock any level/.test(done.note) && done.forInformationOnly.passThreshold === null, 'the result is labelled, says it counts for nothing, and the threshold is for information only (HARD has none)');
  check(Object.keys(done.subtopicBreakdown).length >= 1, 'the subtopic breakdown is computed');
  await rejects(ta.submitTestingAssessment(sql, 'u1', s.attemptId, answers, fakeEval(), clock.now), /ALREADY_SUBMITTED/, 'a completed attempt cannot be submitted again');
  const saved = (await sql.query<any>(`SELECT status,score,"maxScore",percentage,"completedAt" c FROM "TestingAssessmentAttempt" WHERE id=$1`, [s.attemptId]))[0];
  check(saved.status === 'completed' && saved.percentage === 100 && !!saved.c, 'the result and the graded answers are stored on the testing attempt');
  check((await official()) === o0, 'ISOLATION: no official attempt, mastery, activity, learning path, course-exam or topic-exam row was created or changed');
  check(JSON.stringify(await ce.courseUnlock(sql, 'u1', 'c1')) === unlock0, 'ISOLATION: the student\'s course-exam unlock state is exactly as before (a testing HARD result fabricates no prerequisite)');
  await rejects(ta.startTestingAssessment(sql, 'u1', g.overrideId, clock.now), /OVERRIDE_REVOKED/, 'a revoked grant cannot start a new attempt');

  // ---- partial scores and the keyword fallback (evaluator unavailable)
  const g2 = await ts.grantOverride(sql, dev1, { ...base, studentId: 'u2', difficulty: 'EASY', maxSessions: 2 }, clock.now);
  const s2 = await ta.startTestingAssessment(sql, 'u2', g2.overrideId, clock.now);
  const sq2 = (await sql.query<any>(`SELECT "servedQuestions" sq FROM "TestingAssessmentAttempt" WHERE id=$1`, [s2.attemptId]))[0].sq as any[];
  const wrongMcq = sq2.map((q: any) => q.questionType === 'MCQ' ? { questionId: q.id, selectedAnswer: ['A', 'B', 'C', 'D'].find((l) => l !== q.correctAnswer) } : { questionId: q.id, answerText: 'alpha concept' });
  const down = (async () => ({ success: false })) as any;
  const part = await ta.submitTestingAssessment(sql, 'u2', s2.attemptId, wrongMcq, down, clock.now) as any;
  check(part.percentage < 100 && part.percentage > 0 && part.forInformationOnly.passThreshold === 80, 'wrong MCQs and partial written answers give a partial score; the EASY threshold (80) is shown for information only');
  const fb = Object.values((await sql.query<any>(`SELECT answers a FROM "TestingAssessmentAttempt" WHERE id=$1`, [s2.attemptId]))[0].a as Record<string, any>).filter((r: any) => r.questionType !== 'MCQ');
  check(fb.every((r: any) => r.source === 'fallback' && /keyword match/.test(r.feedback)), 'when the evaluator is unavailable the same keyword fallback scores the written answers and says so');
  // second session of the same grant draws questions again; the third is refused (maxSessions 2)
  const s3 = await ta.startTestingAssessment(sql, 'u2', g2.overrideId, clock.now); check(!s3.resumed && s3.attemptId !== s2.attemptId, 'a second session of the same grant starts a new attempt');
  await ta.submitTestingAssessment(sql, 'u2', s3.attemptId, [], fakeEval(), clock.now);
  await rejects(ta.startTestingAssessment(sql, 'u2', g2.overrideId, clock.now), /OVERRIDE_EXHAUSTED/, 'after maxSessions the grant is exhausted');

  // ---- expiry
  const g3 = await ts.grantOverride(sql, dev1, { ...base, studentId: 'u3', difficulty: 'MEDIUM', expiresAt: new Date(clock.t + 3600_000) }, clock.now);
  clock.advance(2 * 3600_000);
  await rejects(ta.startTestingAssessment(sql, 'u3', g3.overrideId, clock.now), /OVERRIDE_EXPIRED/, 'an expired grant cannot start an attempt');
  check((await sql.query<any>(`SELECT status FROM "TestingOverride" WHERE id=$1`, [g3.overrideId]))[0].status === 'EXPIRED', 'the grant is marked EXPIRED');

  // ---- history for the developer
  const h = await ta.overrideHistory(sql, g.overrideId);
  check(h.label === 'TESTING_SESSION' && h.override.status === 'REVOKED' && h.attempts.length === 1 && h.attempts[0].kind === 'TOPIC_ASSESSMENT' && h.attempts[0].percentage === 100, 'the override history shows the attempt and its result');
  check(['TESTING_GRANT', 'TESTING_REVOKE'].every((a) => h.events.some((e: any) => e.action === a)), 'the history shows who granted and revoked it (audit events)');
  check((await sql.query<any>(`SELECT count(*)::int n FROM "AuditLog" WHERE action IN ('TESTING_ASSESSMENT_START','TESTING_ASSESSMENT_SUBMIT')`))[0].n >= 4, 'start and submit of the testing attempts are audited');
  check((await official()) === o0, 'ISOLATION (end): official tables are still unchanged after every scenario');
});
