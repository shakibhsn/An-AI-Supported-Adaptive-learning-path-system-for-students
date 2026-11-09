/**
 * Real-student TESTING sessions (Developer-granted override). Everything here reads and writes ONLY the Testing* tables (plus the shared
 * AnswerGradingJob/GradingEvent queue and the read-only question bank). It must never touch official results, mastery, achievements,
 * progress or analytics; tests/v2/isolation.test.ts enforces that statically and at runtime.
 * Unverified questions can appear here ONLY when the Developer explicitly listed them on a COURSE_EXAM override with unverifiedPolicy LISTED_ONLY.
 */
import { Clock, ServiceError, SqlClient, fail, iso, newId, systemClock, tsOut } from './sql';
import { Actor, audit } from './questionBank.service';
import { PoolItem, mulberry32, seedFrom, selectQuestions } from './courseExamSelection';
import { ServedQuestion, getRules } from './courseExamRules';
import { AttemptProgress, attemptProgress, enqueueJobs } from './gradingWorker.service';
import { GradingConfig } from './gradingBudget';
import * as tabs from './tabIntegrity';
import { AttemptKindSpec, savesBlocked, tabView } from './tabIntegrity';

export const MAX_LISTED_QUESTIONS = 20;
const needDev = (a: Actor) => { if (a.role !== 'DEVELOPER' && a.role !== 'ADMIN') fail('FORBIDDEN', 'Developer or Admin role required.', 403); };

export interface GrantInput {
  studentId: string; courseId: string; scopeType: 'COURSE_EXAM' | 'TOPIC_ASSESSMENT' | 'TOPIC_FINAL'; topicId?: string | null; difficulty?: 'EASY' | 'MEDIUM' | 'HARD' | null;
  reason: string; expiresAt: Date; maxSessions?: number; unverifiedPolicy?: 'NONE' | 'LISTED_ONLY'; questionVersionIds?: string[];
}

export async function grantOverride(db: SqlClient, actor: Actor, g: GrantInput, clock: Clock = systemClock): Promise<{ overrideId: string }> {
  needDev(actor);
  // A developer's own test attempts use the Developer tools. Testing sessions are for REAL students, so nobody can grant one to themselves.
  if (g.studentId === actor.id) fail('SELF_GRANT', 'You cannot grant a testing session to yourself. Use the Developer tools for your own test attempts.', 403);
  if ((g.reason ?? '').trim().length < 10) fail('REASON_REQUIRED', 'A reason of at least 10 characters is required.');
  if (!(g.expiresAt.getTime() > clock().getTime())) fail('INVALID_EXPIRY', 'The expiry must be in the future.');
  if (g.expiresAt.getTime() - clock().getTime() > 30 * 86400_000) fail('INVALID_EXPIRY', 'A testing override may last at most 30 days.');
  const max = g.maxSessions ?? 1; if (!Number.isInteger(max) || max < 1 || max > 5) fail('INVALID_SESSIONS', 'maxSessions must be 1-5.');
  const policy = g.unverifiedPolicy ?? 'NONE', listed = [...new Set(g.questionVersionIds ?? [])];
  if (listed.length > MAX_LISTED_QUESTIONS) fail('TOO_MANY_QUESTIONS', `At most ${MAX_LISTED_QUESTIONS} questions can be listed.`);
  if (g.scopeType === 'TOPIC_ASSESSMENT' && (!g.topicId || !g.difficulty)) fail('SCOPE_FIELDS', 'A topic assessment override needs a topic and a difficulty.');
  if (g.scopeType === 'COURSE_EXAM' && (g.topicId || g.difficulty)) fail('SCOPE_FIELDS', 'A course exam override has no topic or difficulty.');
  if (g.scopeType === 'TOPIC_FINAL' && (!g.topicId || g.difficulty)) fail('SCOPE_FIELDS', 'A Final Test override needs a topic and no level.');
  if (!['COURSE_EXAM', 'TOPIC_ASSESSMENT', 'TOPIC_FINAL'].includes(String(g.scopeType))) fail('INVALID_SCOPE', 'Unknown assessment type.');
  if (policy !== 'NONE' && g.scopeType !== 'COURSE_EXAM') fail('UNVERIFIED_SCOPE', 'Unverified questions are only allowed in COURSE_EXAM testing sessions.');
  return db.transaction(async (tx) => {
    const stu = await tx.query(`SELECT id FROM "User" WHERE id=$1`, [g.studentId]); if (!stu.length) fail('NOT_FOUND', 'Student not found.', 404);
    if (g.scopeType === 'TOPIC_FINAL') {
      const tp = await tx.query(`SELECT id FROM "Topic" WHERE id=$1 AND "courseId"=$2`, [g.topicId, g.courseId]); if (!tp.length) fail('INVALID_TOPIC', 'The topic does not belong to the course.');
    }
    if (g.scopeType === 'TOPIC_ASSESSMENT') {
      const tp = await tx.query(`SELECT id FROM "Topic" WHERE id=$1 AND "courseId"=$2`, [g.topicId, g.courseId]); if (!tp.length) fail('INVALID_TOPIC', 'The topic does not belong to the course.');
      if (!['EASY', 'MEDIUM', 'HARD'].includes(String(g.difficulty))) fail('INVALID_DIFFICULTY', 'difficulty must be EASY, MEDIUM or HARD.');
    }
    if (listed.length) {
      const vs = await tx.query<any>(`SELECT v.id, v."verificationStatus", q."courseId" FROM "ExamQuestionVersion" v JOIN "ExamQuestion" q ON q.id=v."questionId" WHERE v.id = ANY($1::text[])`, [listed]);
      if (vs.length !== listed.length) fail('UNKNOWN_QUESTION', 'A listed question version does not exist.');
      if (vs.some((v) => v.courseId !== g.courseId)) fail('WRONG_COURSE', 'Every listed question must belong to the course.');
      if (vs.some((v) => v.verificationStatus !== 'VERIFIED') && policy !== 'LISTED_ONLY') fail('UNVERIFIED_NOT_ALLOWED', 'Unverified questions need unverifiedPolicy LISTED_ONLY.');
    }
    const id = newId(), now = iso(clock());
    await tx.query(`INSERT INTO "TestingOverride"(id,"studentId","grantedById","courseId","scopeType","topicId",difficulty,reason,"expiresAt","maxSessions","unverifiedPolicy","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::timestamp,$10,$11,$12::timestamp)`,
      [id, g.studentId, actor.id, g.courseId, g.scopeType, g.topicId ?? null, g.difficulty ?? null, g.reason.trim(), iso(g.expiresAt), max, policy, now]);
    for (const v of listed) await tx.query(`INSERT INTO "TestingOverrideQuestion"("overrideId","questionVersionId","addedById","addedAt") VALUES ($1,$2,$3,$4::timestamp)`, [id, v, actor.id, now]);
    await audit(tx, clock, actor, 'TESTING_GRANT', 'TestingOverride', id, null, { studentId: g.studentId, courseId: g.courseId, scopeType: g.scopeType, topicId: g.topicId ?? null, difficulty: g.difficulty ?? null, maxSessions: max, unverifiedPolicy: policy, listed: listed.length, expiresAt: iso(g.expiresAt) }, g.reason.trim());
    return { overrideId: id };
  });
}

/** Revocation blocks NEW attempts immediately. An attempt already started may finish (default policy; documented and audited). */
export async function revokeOverride(db: SqlClient, actor: Actor, overrideId: string, reason: string, clock: Clock = systemClock): Promise<{ inProgressAttempts: number }> {
  needDev(actor);
  if ((reason ?? '').trim().length < 5) fail('REASON_REQUIRED', 'A reason is required.');
  return db.transaction(async (tx) => {
    const o = (await tx.query<any>(`SELECT status FROM "TestingOverride" WHERE id=$1 FOR UPDATE`, [overrideId]))[0];
    if (!o) fail('NOT_FOUND', 'Override not found.', 404);
    if (o.status === 'REVOKED') return { inProgressAttempts: 0 };
    await tx.query(`UPDATE "TestingOverride" SET status='REVOKED', "revokedAt"=$2::timestamp, "revokedById"=$3, "revokeReason"=$4 WHERE id=$1`, [overrideId, iso(clock()), actor.id, reason.trim()]);
    const open = (await tx.query<{ n: number }>(`SELECT ((SELECT count(*) FROM "TestingExamAttempt" WHERE "overrideId"=$1 AND status='in_progress') + (SELECT count(*) FROM "TestingAssessmentAttempt" WHERE "overrideId"=$1 AND status='in_progress'))::int n`, [overrideId]))[0].n;
    await audit(tx, clock, actor, 'TESTING_REVOKE', 'TestingOverride', overrideId, { status: o.status }, { status: 'REVOKED', inProgressAttemptsAllowedToFinish: open }, reason.trim());
    return { inProgressAttempts: open };
  });
}

/**
 * Extends (or shortens) a grant's expiry. A REVOKED grant cannot be revived (grant a new one instead). An EXPIRED grant with attempts left becomes ACTIVE
 * again. The new expiry must be in the future and at most 30 days away (same rule as a new grant). Audited with the old and new expiry.
 */
export async function extendOverride(db: SqlClient, actor: Actor, overrideId: string, expiresAt: Date, reason: string, clock: Clock = systemClock): Promise<{ expiresAt: string; status: string }> {
  needDev(actor);
  if ((reason ?? '').trim().length < 5) fail('REASON_REQUIRED', 'A reason is required.');
  if (!(expiresAt instanceof Date) || Number.isNaN(expiresAt.getTime()) || !(expiresAt.getTime() > clock().getTime())) fail('INVALID_EXPIRY', 'The new expiry must be in the future.');
  if (expiresAt.getTime() - clock().getTime() > 30 * 86400_000) fail('INVALID_EXPIRY', 'A testing override may last at most 30 days.');
  return db.transaction(async (tx) => {
    const o = (await tx.query<any>(`SELECT status, "sessionsUsed", "maxSessions", ${tsOut('"expiresAt"', 'expiresAt')} FROM "TestingOverride" WHERE id=$1 FOR UPDATE`, [overrideId]))[0];
    if (!o) fail('NOT_FOUND', 'Override not found.', 404);
    if (o.status === 'REVOKED') fail('OVERRIDE_REVOKED', 'A revoked grant cannot be extended. Grant a new one instead.', 409);
    const status = o.status === 'EXPIRED' && o.sessionsUsed < o.maxSessions ? 'ACTIVE' : o.status;
    await tx.query(`UPDATE "TestingOverride" SET "expiresAt"=$2::timestamp, status=$3 WHERE id=$1`, [overrideId, iso(expiresAt), status]);
    await audit(tx, clock, actor, 'TESTING_EXTEND', 'TestingOverride', overrideId, { expiresAt: o.expiresAt, status: o.status }, { expiresAt: iso(expiresAt), status }, reason.trim());
    return { expiresAt: iso(expiresAt), status };
  });
}

export async function startTestingAttempt(db: SqlClient, studentId: string, overrideId: string, o: { seed?: number } = {}, clock: Clock = systemClock): Promise<{ attemptId: string; shortage: unknown; unverifiedServed: number }> {
  try { return await startExamInner(db, studentId, overrideId, o, clock); }
  catch (e) {
    if (e instanceof ServiceError && e.code === 'OVERRIDE_EXPIRED') await db.query(`UPDATE "TestingOverride" SET status='EXPIRED' WHERE id=$1 AND status='ACTIVE'`, [overrideId]).catch(() => undefined);   // outside the failed transaction
    throw e;
  }
}

async function startExamInner(db: SqlClient, studentId: string, overrideId: string, o: { seed?: number }, clock: Clock): Promise<{ attemptId: string; shortage: unknown; unverifiedServed: number }> {
  return db.transaction(async (tx) => {
    const ov = (await tx.query<any>(`SELECT id,"studentId","courseId","scopeType",status,"maxSessions","sessionsUsed","unverifiedPolicy",${tsOut('"expiresAt"', 'expiresAt')} FROM "TestingOverride" WHERE id=$1 FOR UPDATE`, [overrideId]))[0];
    if (!ov || ov.studentId !== studentId) fail('NOT_FOUND', 'No such testing session for this student.', 404);
    if (ov.scopeType !== 'COURSE_EXAM') fail('WRONG_SCOPE', 'This override is not for the course exam.', 409);
    if (ov.status === 'REVOKED') fail('OVERRIDE_REVOKED', 'This testing session was revoked.', 403);
    if (new Date(ov.expiresAt).getTime() <= clock().getTime()) fail('OVERRIDE_EXPIRED', 'This testing session has expired.', 403);
    if (ov.status !== 'ACTIVE' || ov.sessionsUsed >= ov.maxSessions) fail('OVERRIDE_EXHAUSTED', 'This testing session has no attempts left.', 403);
    const open = await tx.query(`SELECT id FROM "TestingExamAttempt" WHERE "overrideId"=$1 AND status='in_progress'`, [overrideId]); if (open.length) fail('ATTEMPT_OPEN', 'A testing attempt is already in progress.', 409);
    const { rules } = await getRules(tx, ov.courseId);
    const topics = (await tx.query<{ topicId: string }>(`SELECT "topicId" FROM "CourseExamTopic" WHERE "courseId"=$1 ORDER BY "sortOrder"`, [ov.courseId])).map((t) => t.topicId);
    if (!topics.length) fail('NO_TOPICS_CONFIGURED', 'No topics are configured for the course exam.', 409);
    // 1) the Developer's explicitly listed questions (may include UNVERIFIED ones)
    const listed = await tx.query<any>(`SELECT v.id AS "versionId", q.id AS "questionId", q."topicId", q."questionType", v.marks, v."stemHash", v."expectedMinutes" FROM "TestingOverrideQuestion" t JOIN "ExamQuestionVersion" v ON v.id=t."questionVersionId" JOIN "ExamQuestion" q ON q.id=v."questionId" WHERE t."overrideId"=$1`, [overrideId]);
    // 2) fill the rest from VERIFIED + PUBLISHED questions only
    const pool = (await tx.query<PoolItem>(`SELECT v.id AS "versionId", q.id AS "questionId", q."topicId", q."questionType", v.marks, v."stemHash", v."expectedMinutes" FROM "ExamQuestion" q JOIN "ExamQuestionVersion" v ON v.id=q."currentPublishedVersionId" WHERE q."courseId"=$1 AND q.lifecycle='ACTIVE' AND q."topicId" = ANY($2::text[]) AND v."verificationStatus"='VERIFIED' AND v."publicationStatus"='PUBLISHED'`, [ov.courseId, topics]))
      .filter((p) => !listed.some((l: PoolItem) => l.versionId === p.versionId || l.questionId === p.questionId));
    const id = newId();
    const reduced = { minPoolDepth: 1, structure: { sections: rules.structure.sections.map((s) => ({ ...s, count: Math.max(0, s.count - listed.filter((l: PoolItem) => l.questionType === s.type).length) })).filter((s) => s.count > 0) } };
    const sel = selectQuestions(pool, reduced, topics, new Set(), mulberry32(o.seed ?? seedFrom(id)));
    const all: PoolItem[] = [...listed, ...sel.picked];
    if (!all.length) fail('NOTHING_TO_SERVE', 'There are no questions to serve in this testing session.', 409);
    const vers = await tx.query<any>(`SELECT id, stem, options, rubric, "solutionStatus", "workedSolution", "verificationStatus" FROM "ExamQuestionVersion" WHERE id = ANY($1::text[])`, [all.map((p) => p.versionId)]);
    const byId = new Map(vers.map((v) => [v.id, v]));
    const served: (ServedQuestion & { verificationAtServe: string })[] = all.map((p, i) => { const v = byId.get(p.versionId); return { position: i + 1, versionId: p.versionId, questionId: p.questionId, topicId: p.topicId, type: p.questionType, marks: p.marks, stem: v.stem, options: v.options, rubric: v.rubric, solutionStatus: v.solutionStatus, workedSolution: null, verificationAtServe: v.verificationStatus === 'VERIFIED' ? 'VERIFIED' : 'UNVERIFIED' }; });
    const now = clock(), deadline = new Date(now.getTime() + rules.durationSeconds * 1000);
    const shortage = sel.shortages.length ? { sections: sel.shortages } : null;
    await tx.query(`INSERT INTO "TestingExamAttempt"(id,"overrideId","studentId","courseId","attemptNumber",status,"startedAt","deadlineAt","configSnapshot","servedQuestions",shortage,"createdAt","updatedAt")
      VALUES ($1,$2,$3,$4,$5,'in_progress',$6::timestamp,$7::timestamp,$8::jsonb,$9::jsonb,$10::jsonb,$6::timestamp,$6::timestamp)`,
      [id, overrideId, studentId, ov.courseId, ov.sessionsUsed + 1, iso(now), iso(deadline), JSON.stringify({ rules, label: 'TESTING_SESSION' }), JSON.stringify(served), shortage ? JSON.stringify(shortage) : null]);
    for (const s of served) await tx.query(`INSERT INTO "TestingExamAttemptQuestion"(id,"attemptId",position,"questionVersionId","topicId",marks,"verificationAtServe") VALUES ($1,$2,$3,$4,$5,$6,$7)`, [newId(), id, s.position, s.versionId, s.topicId, s.marks, s.verificationAtServe]);
    const used = ov.sessionsUsed + 1;
    await tx.query(`UPDATE "TestingOverride" SET "sessionsUsed"=$2, "firstUsedAt"=COALESCE("firstUsedAt",$3::timestamp), "lastUsedAt"=$3::timestamp, status=CASE WHEN $2 >= "maxSessions" THEN 'EXHAUSTED' ELSE status END WHERE id=$1`, [overrideId, used, iso(now)]);
    const unv = served.filter((s) => s.verificationAtServe === 'UNVERIFIED').length;
    await tx.query(`INSERT INTO "AuditLog"(id,at,"actorId","actorRole",action,"entityType","entityId",after) VALUES ($1,$2::timestamp,$3,'STUDENT','TESTING_START','TestingExamAttempt',$4,$5::jsonb)`, [newId(), iso(now), studentId, id, JSON.stringify({ overrideId, questions: served.length, unverifiedServed: unv, shortage })]);
    return { attemptId: id, shortage, unverifiedServed: unv };
  });
}

/** Student view: always labelled TESTING_SESSION; each unverified question is labelled UNVERIFIED. No rubric, no solution. */
export async function getTestingAttemptView(db: SqlClient, studentId: string, attemptId: string, clock: Clock = systemClock) {
  const a = (await db.query<any>(`SELECT id,"studentId",status,rev,"savedAnswers","servedQuestions",shortage,"tabSwitchCount","warningState","warningShownAt",${tsOut('"deadlineAt"', 'deadlineAt')} FROM "TestingExamAttempt" WHERE id=$1`, [attemptId]))[0];
  if (!a || a.studentId !== studentId) fail('NOT_FOUND', 'Attempt not found.', 404);
  return { label: 'TESTING_SESSION', id: a.id, status: a.status, rev: a.rev, tab: tabView(a), deadlineAt: a.deadlineAt, remainingMs: Math.max(0, new Date(a.deadlineAt).getTime() - clock().getTime()), shortage: a.shortage, savedAnswers: a.savedAnswers,
    questions: (a.servedQuestions as any[]).map((q) => ({ position: q.position, versionId: q.versionId, type: q.type, marks: q.marks, stem: q.stem, options: q.options, label: q.verificationAtServe === 'UNVERIFIED' ? 'UNVERIFIED' : undefined })) };
}

export async function saveTestingAnswers(db: SqlClient, studentId: string, attemptId: string, answers: Record<string, string>, expectedRev: number, cfg: Pick<GradingConfig, 'maxAttempts'>, clock: Clock = systemClock) {
  return db.transaction(async (tx) => {
    const a = (await tx.query<any>(`SELECT id,"studentId",status,rev,"savedAnswers","servedQuestions",${tsOut('"deadlineAt"', 'deadlineAt')},"warningState","warningShownAt" FROM "TestingExamAttempt" WHERE id=$1 FOR UPDATE`, [attemptId]))[0];
    if (!a || a.studentId !== studentId) fail('NOT_FOUND', 'Attempt not found.', 404);
    if (a.status !== 'in_progress') return { ok: false as const, reason: 'NOT_IN_PROGRESS' as const };
    if (clock().getTime() >= new Date(a.deadlineAt).getTime()) { await submitTestingLocked(tx, a, 'deadline', cfg, clock); return { ok: false as const, reason: 'DEADLINE_PASSED' as const }; }
    if (savesBlocked(a)) return { ok: false as const, reason: 'WARNING_PENDING' as const };
    if (a.rev !== expectedRev) return { ok: false as const, reason: 'CONFLICT' as const, rev: a.rev };
    const valid = new Set((a.servedQuestions as ServedQuestion[]).map((q) => q.versionId));
    for (const [k, v] of Object.entries(answers)) { if (!valid.has(k)) fail('UNKNOWN_QUESTION', 'An answer refers to a question that is not in this attempt.'); if (typeof v !== 'string' || v.length > 20000) fail('INVALID_ANSWER', 'Answers must be text up to 20,000 characters.'); }
    await tx.query(`UPDATE "TestingExamAttempt" SET "savedAnswers"="savedAnswers" || $2::jsonb, rev=rev+1, "updatedAt"=$3::timestamp WHERE id=$1`, [attemptId, JSON.stringify(answers), iso(clock())]);
    return { ok: true as const, rev: a.rev + 1 };
  });
}

async function submitTestingLocked(tx: SqlClient, a: any, reason: string, cfg: Pick<GradingConfig, 'maxAttempts'>, clock: Clock): Promise<void> {
  const served = a.servedQuestions as ServedQuestion[], saved = (a.savedAnswers ?? {}) as Record<string, string>, now = iso(clock());
  await tx.query(`UPDATE "TestingExamAttempt" SET status='grading', "submittedAt"=$2::timestamp, "submitReason"=$3, "autoSubmitted"=$4, "gradingStartedAt"=$2::timestamp, "updatedAt"=$2::timestamp WHERE id=$1`, [a.id, now, reason, reason !== 'student']);
  await enqueueJobs(tx, 'TESTING', a.id, served.map((q) => ({ questionVersionId: q.versionId, answerText: String(saved[q.versionId] ?? ''), maxMarks: q.marks })), cfg, clock);
}

const TESTING: AttemptKindSpec = { table: 'TestingExamAttempt', ownerColumn: 'studentId' };
/** Same tab-switch rules as the official exam, so a real-student pilot behaves exactly like the real thing. */
export const recordTestingVisibility = (db: SqlClient, studentId: string, attemptId: string, state: unknown, eventId: unknown, cfg: Pick<GradingConfig, 'maxAttempts'>, clock: Clock = systemClock) =>
  tabs.recordVisibility(db, TESTING, studentId, attemptId, state, eventId, (tx, row, reason) => submitTestingLocked(tx, row, reason, cfg, clock), clock);
export const answerTestingWarning = (db: SqlClient, studentId: string, attemptId: string, choice: unknown, cfg: Pick<GradingConfig, 'maxAttempts'>, clock: Clock = systemClock) =>
  tabs.answerWarning(db, TESTING, studentId, attemptId, choice, (tx, row, reason) => submitTestingLocked(tx, row, reason, cfg, clock), clock);

/** Sweeper: a testing attempt the student abandoned is submitted at its deadline (same as official attempts), so it never stays open or ungraded. */
export async function expireOverdueTesting(db: SqlClient, cfg: Pick<GradingConfig, 'maxAttempts'>, clock: Clock = systemClock): Promise<number> {
  const due = await db.query<{ id: string }>(`SELECT id FROM "TestingExamAttempt" WHERE status='in_progress' AND "deadlineAt" <= $1::timestamp`, [iso(clock())]);
  let n = 0;
  for (const d of due) await db.transaction(async (tx) => {
    const a = (await tx.query<any>(`SELECT id,"studentId",status,"savedAnswers","servedQuestions" FROM "TestingExamAttempt" WHERE id=$1 FOR UPDATE`, [d.id]))[0];
    if (a && a.status === 'in_progress') { await submitTestingLocked(tx, a, 'deadline', cfg, clock); n++; }
  });
  return n;
}

export async function submitTestingAttempt(db: SqlClient, studentId: string, attemptId: string, cfg: Pick<GradingConfig, 'maxAttempts'>, clock: Clock = systemClock) {
  return db.transaction(async (tx) => {
    const a = (await tx.query<any>(`SELECT id,"studentId",status,"savedAnswers","servedQuestions",${tsOut('"deadlineAt"', 'deadlineAt')} FROM "TestingExamAttempt" WHERE id=$1 FOR UPDATE`, [attemptId]))[0];
    if (!a || a.studentId !== studentId) fail('NOT_FOUND', 'Attempt not found.', 404);
    if (a.status !== 'in_progress') return { status: a.status };
    await submitTestingLocked(tx, a, clock().getTime() >= new Date(a.deadlineAt).getTime() ? 'deadline' : 'student', cfg, clock);
    return { status: 'grading' };
  });
}

/** Testing finalisation writes ONLY the TestingExamAttempt row: no CourseExamResult, no mastery, no achievement, no unlock change. */
export async function finalizeTestingIfReady(db: SqlClient, attemptId: string, clock: Clock = systemClock): Promise<{ status: string; progress: AttemptProgress; percentage?: number }> {
  return db.transaction(async (tx) => {
    const a = (await tx.query<any>(`SELECT id,status,"servedQuestions" FROM "TestingExamAttempt" WHERE id=$1 FOR UPDATE`, [attemptId]))[0];
    if (!a) fail('NOT_FOUND', 'Attempt not found.', 404);
    const prog = await attemptProgress(tx, 'TESTING', attemptId);
    if (a.status === 'completed') return { status: 'completed', progress: prog };
    if (a.status === 'in_progress') fail('NOT_SUBMITTED', 'The attempt has not been submitted.', 409);
    if (prog.pending > 0) return { status: 'grading', progress: prog };
    if (!prog.ready) { await tx.query(`UPDATE "TestingExamAttempt" SET status='review_pending' WHERE id=$1`, [attemptId]); return { status: 'review_pending', progress: prog }; }
    const jobs = await tx.query<any>(`SELECT "questionVersionId" v, "awardedMarks"::float m, "criterionMarks" c, source FROM "AnswerGradingJob" WHERE "testingAttemptId"=$1`, [attemptId]);
    const jm = new Map(jobs.map((j) => [j.v, j]));
    let score = 0, max = 0; const results: unknown[] = [];
    for (const q of a.servedQuestions as ServedQuestion[]) {
      const j = jm.get(q.versionId), awarded = Math.min(q.marks, Math.max(0, j?.m ?? 0)); score += awarded; max += q.marks;
      await tx.query(`UPDATE "TestingExamAttemptQuestion" SET "awardedMarks"=$3, graded=true WHERE "attemptId"=$1 AND "questionVersionId"=$2`, [attemptId, q.versionId, awarded]);
      results.push({ position: q.position, versionId: q.versionId, awarded, max: q.marks, criteria: j?.c ?? null });
    }
    const pct = max > 0 ? Math.round((score / max) * 10000) / 100 : 0, now = iso(clock());
    await tx.query(`UPDATE "TestingExamAttempt" SET status='completed', score=$2, "maxScore"=$3, percentage=$4, passed=NULL, results=$5::jsonb, "gradedAt"=$6::timestamp, "finalizedAt"=$6::timestamp, "updatedAt"=$6::timestamp WHERE id=$1`, [attemptId, score, max, pct, JSON.stringify(results), now]);
    return { status: 'completed', progress: prog, percentage: pct };
  });
}
