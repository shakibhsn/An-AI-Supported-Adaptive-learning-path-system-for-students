/**
 * Easy / Medium / Hard TESTING SESSIONS for a real student (Developer-granted override of scope TOPIC_ASSESSMENT).
 *
 * Reuses the existing assessment engine's building blocks (question bank, selection mix, one-time option shuffle, the same short-answer
 * evaluator with the same keyword fallback, subtopic breakdown) but persists ONLY to TestingAssessmentAttempt. It never reads or writes
 * the official attempt, mastery, unlock, learning-path, activity or exam-result tables, and never changes who can start an official level:
 * the official start endpoint and its unlock rule are untouched, so a level stays locked for everyone without an override.
 * tests/v2/testingAssessment.db.test.ts and the real-database tests enforce this.
 */
import { Clock, ServiceError, SqlClient, fail, iso, newId, systemClock, tsOut } from './sql';
import { ASSESSMENT_CONFIG, AssessDifficulty, AssessType, computeSubtopicBreakdown, identifyWeakSubtopics, keywordFallbackScore, passThresholdFor, selectAssessmentQuestions, shuffleOptions } from '../assessment.service';
import { evaluateShortAnswer } from '../llm.service';
import { mapWithConcurrency } from '../aiReliability';
import { audit } from './questionBank.service';

const MAX_PARALLEL = 3;
const GRADING_DEADLINE_MS = 60_000;
export const TESTING_NOTE = 'This was a testing session. It does not unlock any level, change your mastery, count as a completed assessment, or affect your course exam, achievements or learning path.';

type Served = { id: string; questionType: AssessType; question: string; subtopic: string | null; options?: { letter: string; text: string }[]; correctAnswer?: string; maxScore: number };
export type Evaluator = typeof evaluateShortAnswer;
export interface SubmittedAnswer { questionId: string; selectedAnswer?: string; answerText?: string }

const clientQuestion = (q: Served) => ({ id: q.id, questionType: q.questionType, question: q.question, subtopic: q.subtopic, options: q.options, maxScore: q.maxScore });

async function openAttempt(tx: SqlClient, studentId: string, overrideId: string) {
  return (await tx.query<any>(`SELECT id, "servedQuestions", "topicId", difficulty FROM "TestingAssessmentAttempt" WHERE "overrideId"=$1 AND "userId"=$2 AND status='in_progress' ORDER BY "startedAt" DESC LIMIT 1`, [overrideId, studentId]))[0];
}

/** Starts (or resumes) the student's testing attempt for ONE granted topic + difficulty. Revoked/expired/exhausted overrides cannot start a NEW attempt; one already started can be resumed. */
export async function startTestingAssessment(db: SqlClient, studentId: string, overrideId: string, clock: Clock = systemClock) {
  try { return await startInner(db, studentId, overrideId, clock); }
  catch (e) {
    // recorded OUTSIDE the failed transaction (a rollback would undo it): the grant is marked EXPIRED so the history shows what happened
    if (e instanceof ServiceError && e.code === 'OVERRIDE_EXPIRED') await db.query(`UPDATE "TestingOverride" SET status='EXPIRED' WHERE id=$1 AND status='ACTIVE'`, [overrideId]).catch(() => undefined);
    throw e;
  }
}

async function startInner(db: SqlClient, studentId: string, overrideId: string, clock: Clock) {
  return db.transaction(async (tx) => {
    const ov = (await tx.query<any>(`SELECT o.id,o."studentId",o."courseId",o."scopeType",o."topicId",o.difficulty,o.status,o."maxSessions",o."sessionsUsed",${tsOut('o."expiresAt"', 'expiresAt')}, t.name AS "topicName"
      FROM "TestingOverride" o LEFT JOIN "Topic" t ON t.id=o."topicId" WHERE o.id=$1 FOR UPDATE OF o`, [overrideId]))[0];
    if (!ov || ov.studentId !== studentId) fail('NOT_FOUND', 'No such testing session for this student.', 404);
    if (ov.scopeType !== 'TOPIC_ASSESSMENT') fail('WRONG_SCOPE', 'This testing session is not for a topic assessment.', 409);
    const open = await openAttempt(tx, studentId, overrideId);
    if (open) return { attemptId: open.id, resumed: true, label: 'TESTING_SESSION', topicName: ov.topicName, difficulty: ov.difficulty, questions: (open.servedQuestions as Served[]).map(clientQuestion) };
    if (ov.status === 'REVOKED') fail('OVERRIDE_REVOKED', 'This testing session was revoked.', 403);
    if (new Date(ov.expiresAt).getTime() <= clock().getTime()) fail('OVERRIDE_EXPIRED', 'This testing session has expired.', 403);
    if (ov.status !== 'ACTIVE' || ov.sessionsUsed >= ov.maxSessions) fail('OVERRIDE_EXHAUSTED', 'This testing session has no attempts left.', 403);

    const pool = await tx.query<any>(`SELECT id,"questionType",question,options,"correctAnswer",subtopic,"maxScore","expectedConcepts" FROM "PracticeQuestion" WHERE "topicId"=$1 AND difficulty=$2 AND subtopic IS NOT NULL AND "isFollowUp"=false`, [ov.topicId, ov.difficulty]);
    if (!pool.length) fail('NO_QUESTIONS', `No ${ov.difficulty} assessment questions are available for ${ov.topicName} yet.`, 404);
    const recent = await tx.query<{ q: string[] }>(`SELECT "questionIds" AS q FROM "TestingAssessmentAttempt" WHERE "userId"=$1 AND "topicId"=$2 AND difficulty=$3 AND status='completed' ORDER BY "completedAt" DESC LIMIT 3`, [studentId, ov.topicId, ov.difficulty]);
    const avoid = new Set<string>(recent.flatMap((r) => r.q || []));
    const chosen = selectAssessmentQuestions(pool.map((q) => ({ id: q.id, questionType: q.questionType as AssessType })), avoid);
    const byId = new Map(pool.map((q) => [q.id, q]));
    // frozen at creation (same rule as the official engine): the option shuffle happens once so a refresh shows the same order and grading uses this exact snapshot
    const served: Served[] = chosen.map((c) => byId.get(c.id)).filter(Boolean).map((q: any) => {
      if (q.questionType === 'MCQ') { const s = shuffleOptions((q.options as { letter: string; text: string }[]) || [], q.correctAnswer); return { id: q.id, questionType: q.questionType, question: q.question, subtopic: q.subtopic, options: s.options, correctAnswer: s.correctAnswer, maxScore: q.maxScore }; }
      return { id: q.id, questionType: q.questionType, question: q.question, subtopic: q.subtopic, maxScore: q.maxScore };
    });
    const id = newId(), now = iso(clock());
    await tx.query(`INSERT INTO "TestingAssessmentAttempt"(id,"overrideId","userId","courseId","topicId",difficulty,"questionIds","servedQuestions",status,"startedAt","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,'in_progress',$9::timestamp,$9::timestamp)`,
      [id, overrideId, studentId, ov.courseId, ov.topicId, ov.difficulty, JSON.stringify(served.map((s) => s.id)), JSON.stringify(served), now]);
    const used = ov.sessionsUsed + 1;
    await tx.query(`UPDATE "TestingOverride" SET "sessionsUsed"=$2, "firstUsedAt"=COALESCE("firstUsedAt",$3::timestamp), "lastUsedAt"=$3::timestamp, status=CASE WHEN $2 >= "maxSessions" THEN 'EXHAUSTED' ELSE status END WHERE id=$1`, [overrideId, used, now]);
    await tx.query(`INSERT INTO "AuditLog"(id,at,"actorId","actorRole",action,"entityType","entityId",after) VALUES ($1,$2::timestamp,$3,'STUDENT','TESTING_ASSESSMENT_START','TestingAssessmentAttempt',$4,$5::jsonb)`, [newId(), now, studentId, id, JSON.stringify({ overrideId, topicId: ov.topicId, difficulty: ov.difficulty, questions: served.length })]);
    return { attemptId: id, resumed: false, label: 'TESTING_SESSION', topicName: ov.topicName, difficulty: ov.difficulty, questions: served.map(clientQuestion) };
  });
}

export async function getTestingAssessment(db: SqlClient, studentId: string, attemptId: string) {
  const a = (await db.query<any>(`SELECT a.id,a."userId",a.status,a.difficulty,a."servedQuestions",t.name AS "topicName" FROM "TestingAssessmentAttempt" a LEFT JOIN "Topic" t ON t.id=a."topicId" WHERE a.id=$1`, [attemptId]))[0];
  if (!a || a.userId !== studentId) fail('NOT_FOUND', 'Attempt not found.', 404);
  return { label: 'TESTING_SESSION', attemptId: a.id, status: a.status, topicName: a.topicName, difficulty: a.difficulty, questions: (a.servedQuestions as Served[]).map(clientQuestion) };
}

/** Grades exactly like the official engine (MCQ locally; written answers by the same evaluator with the same keyword fallback) and stores the result ONLY in the testing table. */
export async function submitTestingAssessment(db: SqlClient, studentId: string, attemptId: string, answers: unknown, evaluate: Evaluator = evaluateShortAnswer, clock: Clock = systemClock) {
  if (!Array.isArray(answers) || answers.length > 100) fail('INVALID_BODY', 'answers must be a list.');
  const list = (answers as SubmittedAnswer[]).filter((a) => a && typeof a.questionId === 'string');
  // atomic claim: exactly one request may grade this attempt (no new status needed: the answers column carries the claim marker until the result is written)
  const claim = await db.query<any>(`UPDATE "TestingAssessmentAttempt" SET answers='{"__claimed":true}'::jsonb WHERE id=$1 AND "userId"=$2 AND status='in_progress' AND answers IS NULL RETURNING id,"servedQuestions","topicId",difficulty,"overrideId"`, [attemptId, studentId]);
  if (!claim.length) {
    const cur = (await db.query<any>(`SELECT "userId",status FROM "TestingAssessmentAttempt" WHERE id=$1`, [attemptId]))[0];
    if (!cur || cur.userId !== studentId) fail('NOT_FOUND', 'Attempt not found.', 404);
    fail('ALREADY_SUBMITTED', 'This testing attempt is already being submitted or has been completed.', 409);
  }
  const a = claim[0]; const served = a.servedQuestions as Served[];
  try {
    const rubric = await db.query<any>(`SELECT id,question,"expectedConcepts" FROM "PracticeQuestion" WHERE id = ANY($1::text[])`, [served.map((s) => s.id)]);
    const rub = new Map(rubric.map((r) => [r.id, r]));
    const byQ = new Map(list.map((x) => [x.questionId, x]));
    const deadline = Date.now() + GRADING_DEADLINE_MS;
    const graded = await mapWithConcurrency(served, MAX_PARALLEL, async (s) => {
      const sub = byQ.get(s.id);
      if (s.questionType === 'MCQ') {
        const ok = (sub?.selectedAnswer || '').trim().toUpperCase() === (s.correctAnswer || '').trim().toUpperCase();
        return { maxScore: s.maxScore, earned: ok ? s.maxScore : 0, subtopic: s.subtopic, result: { questionType: s.questionType, selectedAnswer: sub?.selectedAnswer || null, correctAnswer: s.correctAnswer, isCorrect: ok, earned: ok ? s.maxScore : 0, maxScore: s.maxScore } };
      }
      const text = typeof sub?.answerText === 'string' ? sub.answerText.slice(0, 20000) : '';
      const concepts = ((rub.get(s.id)?.expectedConcepts as string[]) || []);
      let earned = 0, feedback = '', source: 'llm' | 'fallback' = 'fallback';
      if (text.trim()) {
        const ev = Date.now() < deadline ? await evaluate({ question: s.question, studentAnswer: text, expectedConcepts: concepts, maxScore: s.maxScore }, {}) : null;
        if (ev && ev.success) { earned = ev.earnedScore; feedback = ev.feedback; source = 'llm'; }
        else { earned = keywordFallbackScore(text, concepts, s.maxScore).earned; feedback = 'AI evaluation was temporarily unavailable, so this was scored by keyword match against the expected concepts.'; }
      }
      return { maxScore: s.maxScore, earned, subtopic: s.subtopic, result: { questionType: s.questionType, answerText: text, earned, maxScore: s.maxScore, feedback, source } };
    });
    let score = 0, max = 0; const results: Record<string, unknown> = {};
    served.forEach((s, i) => { score += graded[i].earned; max += graded[i].maxScore; results[s.id] = graded[i].result; });
    const pct = max > 0 ? Math.round((score / max) * 1000) / 10 : 0;
    const breakdown = computeSubtopicBreakdown(graded.map((g) => ({ subtopic: g.subtopic, earned: g.earned, possible: g.maxScore })));
    const now = iso(clock());
    await db.transaction(async (tx) => {
      const done = await tx.query(`UPDATE "TestingAssessmentAttempt" SET status='completed', "completedAt"=$2::timestamp, score=$3, "maxScore"=$4, percentage=$5, answers=$6::jsonb, "subtopicBreakdown"=$7::jsonb WHERE id=$1 AND status='in_progress' RETURNING id`, [attemptId, now, score, max, pct, JSON.stringify(results), JSON.stringify(breakdown)]);
      if (!done.length) throw new Error('testing attempt was not in progress when finalising');
      await tx.query(`INSERT INTO "AuditLog"(id,at,"actorId","actorRole",action,"entityType","entityId",after) VALUES ($1,$2::timestamp,$3,'STUDENT','TESTING_ASSESSMENT_SUBMIT','TestingAssessmentAttempt',$4,$5::jsonb)`, [newId(), now, studentId, attemptId, JSON.stringify({ percentage: pct, official: false })]);
    });
    return testingResult(db, studentId, attemptId);
  } catch (e) {
    await db.query(`UPDATE "TestingAssessmentAttempt" SET answers=NULL WHERE id=$1 AND status='in_progress'`, [attemptId]).catch(() => undefined);   // hand the claim back so it can be retried
    throw e;
  }
}

export async function testingResult(db: SqlClient, studentId: string, attemptId: string) {
  const a = (await db.query<any>(`SELECT a.id,a."userId",a.status,a.difficulty,a.score,a."maxScore",a.percentage,a.answers,a."subtopicBreakdown",a."servedQuestions",t.name AS "topicName" FROM "TestingAssessmentAttempt" a LEFT JOIN "Topic" t ON t.id=a."topicId" WHERE a.id=$1`, [attemptId]))[0];
  if (!a || a.userId !== studentId) fail('NOT_FOUND', 'Attempt not found.', 404);
  if (a.status !== 'completed') return { label: 'TESTING_SESSION', attemptId: a.id, status: a.status, graded: false as const };
  const threshold = passThresholdFor(a.difficulty as AssessDifficulty);
  return {
    label: 'TESTING_SESSION', attemptId: a.id, status: a.status, graded: true as const, topicName: a.topicName, difficulty: a.difficulty, score: a.score, maxScore: a.maxScore, percentage: a.percentage,
    forInformationOnly: { passThreshold: threshold, metThreshold: threshold === null ? null : a.percentage >= threshold },
    subtopicBreakdown: a.subtopicBreakdown, weakSubtopics: identifyWeakSubtopics(a.subtopicBreakdown || {}),
    questions: (a.servedQuestions as Served[]).map((s) => ({ ...clientQuestion(s), result: (a.answers || {})[s.id] ?? null })),
    note: TESTING_NOTE,
  };
}

/** Developer view of one override's history: every attempt of either kind, with who, when, status and score (testing tables only). */
export async function overrideHistory(db: SqlClient, overrideId: string) {
  const ov = (await db.query<any>(`SELECT o.id,o."studentId",o."scopeType",o."topicId",o.difficulty,o.status,o."sessionsUsed",o."maxSessions",o.reason,o."grantedById",o."revokeReason",o."revokedById",${tsOut('o."createdAt"', 'createdAt')},${tsOut('o."expiresAt"', 'expiresAt')},${tsOut('o."revokedAt"', 'revokedAt')},${tsOut('o."firstUsedAt"', 'firstUsedAt')},${tsOut('o."lastUsedAt"', 'lastUsedAt')} FROM "TestingOverride" o WHERE o.id=$1`, [overrideId]))[0];
  if (!ov) fail('NOT_FOUND', 'Override not found.', 404);
  const exam = await db.query<any>(`SELECT id,'COURSE_EXAM' AS kind,status,${tsOut('"startedAt"', 'startedAt')},${tsOut('"submittedAt"', 'submittedAt')},percentage,"submitReason" AS reason FROM "TestingExamAttempt" WHERE "overrideId"=$1 ORDER BY "startedAt"`, [overrideId]);
  const asm = await db.query<any>(`SELECT id,'TOPIC_ASSESSMENT' AS kind,status,${tsOut('"startedAt"', 'startedAt')},${tsOut('"completedAt"', 'submittedAt')},percentage,NULL AS reason FROM "TestingAssessmentAttempt" WHERE "overrideId"=$1 ORDER BY "startedAt"`, [overrideId]);
  const events = await db.query<any>(`SELECT action,"actorRole",${tsOut('at', 'at')},reason FROM "AuditLog" WHERE "entityType"='TestingOverride' AND "entityId"=$1 ORDER BY at`, [overrideId]);
  return { override: ov, attempts: [...exam, ...asm], events, label: 'TESTING_SESSION' };
}

void audit; void ASSESSMENT_CONFIG;
