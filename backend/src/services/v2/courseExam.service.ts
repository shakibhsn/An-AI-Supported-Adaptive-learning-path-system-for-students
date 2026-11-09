/**
 * Course-level final exam (OFFICIAL attempts, Option B). Tables: CourseExamConfig / CourseExamTopic / CourseExamAttempt(+Question) / CourseExamResult.
 * Server-authoritative: the deadline, the questions, the marks and the pass decision are computed here, never by the client.
 * The per-topic exam (ExamAttempt) is untouched. This module must never import testing code (see the isolation test).
 */
import { Clock, SqlClient, fail, iso, newId, systemClock, tsOut } from './sql';
import { audit, Actor } from './questionBank.service';
import { CourseExamRules, totalMarks, totalQuestions, validateRules } from './courseExamConfig';
import { ServedQuestion, getRules } from './courseExamRules';
import { PoolItem, mulberry32, seedFrom, selectQuestions } from './courseExamSelection';
import { AttemptProgress, attemptProgress, enqueueJobs } from './gradingWorker.service';
import { GradingConfig } from './gradingBudget';
import * as tabs from './tabIntegrity';
import { AttemptKindSpec, savesBlocked, tabView } from './tabIntegrity';

/** Same thresholds as the Topic Assessment hub (assessment.service ASSESSMENT_CONFIG: Easy 80, Medium 85, Hard = submitted). A test asserts they stay equal. */
export const UNLOCK_THRESHOLDS = { easy: 80, medium: 85 } as const;

// ---------------------------------------------------------------- configuration
export { getRules };

export async function saveRules(db: SqlClient, actor: Actor, courseId: string, patch: Partial<CourseExamRules>, clock: Clock = systemClock): Promise<{ warnings: string[] }> {
  if (actor.role !== 'DEVELOPER' && actor.role !== 'ADMIN') fail('FORBIDDEN', 'Developer or Admin role required.', 403);
  const cur = (await getRules(db, courseId)).rules;
  const next: CourseExamRules = { ...cur, ...patch };
  const rep = validateRules(next);
  if (rep.errors.length) fail('INVALID_CONFIG', rep.errors.join('; '));
  await db.transaction(async (tx) => {
    const now = iso(clock());
    await tx.query(`INSERT INTO "CourseExamConfig"(id,"courseId",enabled,"durationSeconds","passPercentage",structure,"maxAttempts","cooldownHours","reviewMode","minPoolDepth","updatedById","createdAt","updatedAt")
      VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12::timestamp,$12::timestamp)
      ON CONFLICT ("courseId") DO UPDATE SET enabled=EXCLUDED.enabled,"durationSeconds"=EXCLUDED."durationSeconds","passPercentage"=EXCLUDED."passPercentage",structure=EXCLUDED.structure,"maxAttempts"=EXCLUDED."maxAttempts","cooldownHours"=EXCLUDED."cooldownHours","reviewMode"=EXCLUDED."reviewMode","minPoolDepth"=EXCLUDED."minPoolDepth","updatedById"=EXCLUDED."updatedById","updatedAt"=EXCLUDED."updatedAt"`,
      [newId(), courseId, next.enabled, next.durationSeconds, next.passPercentage, JSON.stringify(next.structure), next.maxAttempts, next.cooldownHours, next.reviewMode, next.minPoolDepth, actor.id, now]);
    await audit(tx, clock, actor, 'COURSE_EXAM_CONFIG', 'CourseExamConfig', courseId, cur, next);
  });
  return { warnings: rep.warnings };
}

/** Explicit, fail-closed list of topics that count toward the course exam (no row = not part of it). */
export async function setCourseTopics(db: SqlClient, actor: Actor, courseId: string, topicIds: string[], clock: Clock = systemClock): Promise<void> {
  if (actor.role !== 'DEVELOPER' && actor.role !== 'ADMIN') fail('FORBIDDEN', 'Developer or Admin role required.', 403);
  await db.transaction(async (tx) => {
    const ok = await tx.query<{ id: string }>(`SELECT id FROM "Topic" WHERE "courseId"=$1 AND id = ANY($2::text[])`, [courseId, topicIds]);
    if (ok.length !== new Set(topicIds).size) fail('INVALID_TOPICS', 'Every topic must belong to the course.');
    await tx.query(`DELETE FROM "CourseExamTopic" WHERE "courseId"=$1`, [courseId]);
    let i = 0; for (const t of new Set(topicIds)) await tx.query(`INSERT INTO "CourseExamTopic"("courseId","topicId","sortOrder") VALUES ($1,$2,$3)`, [courseId, t, i++]);
    await audit(tx, clock, actor, 'COURSE_EXAM_TOPICS', 'CourseExamConfig', courseId, null, { topicIds });
  });
}

// ---------------------------------------------------------------- unlock rule
export interface TopicProgress { topicId: string; easyBest: number | null; mediumBest: number | null; hardDone: boolean; complete: boolean }
export interface CourseUnlock { eligible: boolean; topics: TopicProgress[]; missing: { topicId: string; need: string[] }[]; reason: string | null }

/** Unlocked only when EVERY listed topic has Easy >= 80, Medium >= 85 and Hard submitted. No listed topics = locked (fail-closed). */
export async function courseUnlock(db: SqlClient, userId: string, courseId: string): Promise<CourseUnlock> {
  const topics = await db.query<{ topicId: string }>(`SELECT "topicId" FROM "CourseExamTopic" WHERE "courseId"=$1 ORDER BY "sortOrder"`, [courseId]);
  if (!topics.length) return { eligible: false, topics: [], missing: [], reason: 'NO_TOPICS_CONFIGURED' };
  const rows = await db.query<{ topicId: string; difficulty: string; best: number | null; n: number }>(
    `SELECT "topicId", difficulty, max(percentage)::float AS best, count(*)::int AS n FROM "AssessmentAttempt" WHERE "userId"=$1 AND status='completed' AND "topicId" = ANY($2::text[]) GROUP BY "topicId", difficulty`, [userId, topics.map((t) => t.topicId)]);
  const out: TopicProgress[] = [], missing: { topicId: string; need: string[] }[] = [];
  for (const t of topics) {
    const g = (d: string) => rows.find((r) => r.topicId === t.topicId && r.difficulty === d);
    const easy = g('EASY')?.best ?? null, med = g('MEDIUM')?.best ?? null, hard = !!g('HARD');
    const need: string[] = [];
    if (easy === null || easy < UNLOCK_THRESHOLDS.easy) need.push(`Easy >= ${UNLOCK_THRESHOLDS.easy}%`);
    if (med === null || med < UNLOCK_THRESHOLDS.medium) need.push(`Medium >= ${UNLOCK_THRESHOLDS.medium}%`);
    if (!hard) need.push('Hard submitted');
    out.push({ topicId: t.topicId, easyBest: easy, mediumBest: med, hardDone: hard, complete: need.length === 0 });
    if (need.length) missing.push({ topicId: t.topicId, need });
  }
  return { eligible: missing.length === 0, topics: out, missing, reason: missing.length ? 'TOPICS_INCOMPLETE' : null };
}

// ---------------------------------------------------------------- state
export interface ExamState {
  courseId: string; configured: boolean; enabled: boolean; unlock: CourseUnlock; attemptsUsed: number; attemptsLeft: number; openAttemptId: string | null;
  passed: boolean; bestPercentage: number | null; cooldownUntil: string | null; canStart: boolean; lockReason: string | null; rules: { durationSeconds: number; passPercentage: number; totalQuestions: number; totalMarks: number; maxAttempts: number; cooldownHours: number; sections: { type: string; label: string; count: number; marksEach: number }[] };
  /** The student's most recent official attempt (any status), for "view result" / grading progress. */
  latestAttempt: { id: string; status: string } | null;
}

export async function getState(db: SqlClient, userId: string, courseId: string, clock: Clock = systemClock): Promise<ExamState> {
  const { rules, exists } = await getRules(db, courseId);
  const unlock = await courseUnlock(db, userId, courseId);
  const att = await db.query<any>(`SELECT id,status,${tsOut('"submittedAt"', 'submittedAt')},${tsOut('"deadlineAt"', 'deadlineAt')} FROM "CourseExamAttempt" WHERE "userId"=$1 AND "courseId"=$2 AND "isDevTest"=false ORDER BY "attemptNumber"`, [userId, courseId]);
  const res = (await db.query<any>(`SELECT "bestPercentage",passed FROM "CourseExamResult" WHERE "userId"=$1 AND "courseId"=$2`, [userId, courseId]))[0];
  const open = att.find((a) => a.status === 'in_progress');
  const last = att[att.length - 1];
  let cooldownUntil: string | null = null;
  if (last && last.status !== 'in_progress' && rules.cooldownHours > 0) {
    const base = new Date(last.submittedAt ?? last.deadlineAt).getTime();
    const until = base + rules.cooldownHours * 3600_000;
    if (until > clock().getTime()) cooldownUntil = new Date(until).toISOString();
  }
  const passed = !!res?.passed, left = Math.max(0, rules.maxAttempts - att.length);
  let lockReason: string | null = null;
  if (!exists || !rules.enabled) lockReason = 'EXAM_DISABLED'; else if (passed) lockReason = 'ALREADY_PASSED'; else if (open) lockReason = null;
  else if (!unlock.eligible) lockReason = unlock.reason; else if (left === 0) lockReason = 'ATTEMPTS_EXHAUSTED'; else if (cooldownUntil) lockReason = 'COOLDOWN';
  return { courseId, configured: exists, enabled: rules.enabled, unlock, attemptsUsed: att.length, attemptsLeft: left, openAttemptId: open?.id ?? null, passed, bestPercentage: res?.bestPercentage ?? null, cooldownUntil,
    canStart: lockReason === null && !open, lockReason, rules: { durationSeconds: rules.durationSeconds, passPercentage: rules.passPercentage, totalQuestions: totalQuestions(rules.structure), totalMarks: totalMarks(rules.structure), maxAttempts: rules.maxAttempts, cooldownHours: rules.cooldownHours,
      sections: rules.structure.sections.map((s) => ({ type: s.type, label: s.label ?? (s.type === 'SHORT_ANSWER' ? 'Short theory' : 'Problem solving'), count: s.count, marksEach: s.marksEach })) },
    latestAttempt: last ? { id: last.id, status: last.status } : null };
}

// ---------------------------------------------------------------- attempts
export type { ServedQuestion };

export async function loadPool(tx: SqlClient, courseId: string, topicIds: string[]): Promise<PoolItem[]> {
  return tx.query<PoolItem>(`SELECT v.id AS "versionId", q.id AS "questionId", q."topicId", q."questionType", v.marks, v."stemHash", v."expectedMinutes"
    FROM "ExamQuestion" q JOIN "ExamQuestionVersion" v ON v.id=q."currentPublishedVersionId"
    WHERE q."courseId"=$1 AND q.lifecycle='ACTIVE' AND q."topicId" = ANY($2::text[]) AND v."verificationStatus"='VERIFIED' AND v."publicationStatus"='PUBLISHED'`, [courseId, topicIds]);
}

export interface StartOptions { devTest?: boolean; actorIsDeveloper?: boolean; seed?: number }

export async function startAttempt(db: SqlClient, userId: string, courseId: string, o: StartOptions = {}, clock: Clock = systemClock): Promise<{ attemptId: string }> {
  if (o.devTest && !o.actorIsDeveloper) fail('FORBIDDEN', 'Only a Developer can start a self-test attempt.', 403);
  return db.transaction(async (tx) => {
    const { rules, exists } = await getRules(tx, courseId);
    if (!o.devTest) {
      const st = await getState(tx, userId, courseId, clock);
      if (st.openAttemptId) fail('ATTEMPT_OPEN', 'An attempt is already in progress.', 409);
      if (!st.canStart) fail(st.lockReason ?? 'LOCKED', `The course exam is not available: ${st.lockReason}.`, 409);
    } else if (!exists) fail('NOT_CONFIGURED', 'The course exam is not configured.', 409);
    const rep = validateRules(rules); if (rep.errors.length) fail('INVALID_CONFIG', rep.errors.join('; '), 409);
    const topics = (await tx.query<{ topicId: string }>(`SELECT "topicId" FROM "CourseExamTopic" WHERE "courseId"=$1 ORDER BY "sortOrder"`, [courseId])).map((t) => t.topicId);
    if (!topics.length) fail('NO_TOPICS_CONFIGURED', 'No topics are configured for the course exam.', 409);
    const pool = await loadPool(tx, courseId, topics);
    const seen = new Set((await tx.query<{ v: string }>(`SELECT aq."questionVersionId" AS v FROM "CourseExamAttemptQuestion" aq JOIN "CourseExamAttempt" a ON a.id=aq."attemptId" WHERE a."userId"=$1 AND a."courseId"=$2 AND a."isDevTest"=false`, [userId, courseId])).map((r) => r.v));
    const prior = (await tx.query<{ n: number }>(`SELECT count(*)::int n FROM "CourseExamAttempt" WHERE "userId"=$1 AND "courseId"=$2 AND "isDevTest"=$3`, [userId, courseId, !!o.devTest]))[0].n;
    const id = newId();
    const sel = selectQuestions(pool, rules, topics, seen, mulberry32(o.seed ?? seedFrom(id)));
    if (sel.shortages.length) fail('POOL_INSUFFICIENT', 'Not enough VERIFIED and PUBLISHED questions: ' + sel.shortages.map((s) => `${s.type} needs ${s.needed}, has ${s.available} (${s.reason})`).join('; '), 409);
    const vers = await tx.query<any>(`SELECT id, stem, options, rubric, "solutionStatus", "workedSolution" FROM "ExamQuestionVersion" WHERE id = ANY($1::text[])`, [sel.picked.map((p) => p.versionId)]);
    const byId = new Map(vers.map((v) => [v.id, v]));
    const served: ServedQuestion[] = sel.picked.map((p, i) => { const v = byId.get(p.versionId); return { position: i + 1, versionId: p.versionId, questionId: p.questionId, topicId: p.topicId, type: p.questionType, marks: p.marks, stem: v.stem, options: v.options, rubric: v.rubric, solutionStatus: v.solutionStatus, workedSolution: v.solutionStatus === 'VERIFIED' ? v.workedSolution : null }; });
    const now = clock(), deadline = new Date(now.getTime() + rules.durationSeconds * 1000);
    await tx.query(`INSERT INTO "CourseExamAttempt"(id,"userId","courseId","attemptNumber","isDevTest",status,"startedAt","deadlineAt","configSnapshot","servedQuestions","createdAt","updatedAt")
      VALUES ($1,$2,$3,$4,$5,'in_progress',$6::timestamp,$7::timestamp,$8::jsonb,$9::jsonb,$6::timestamp,$6::timestamp)`,
      [id, userId, courseId, prior + 1, !!o.devTest, iso(now), iso(deadline), JSON.stringify({ rules, perTopic: sel.perTopic, takenAt: iso(now) }), JSON.stringify(served)]);
    for (const s of served) await tx.query(`INSERT INTO "CourseExamAttemptQuestion"(id,"attemptId",position,"questionVersionId","topicId",marks) VALUES ($1,$2,$3,$4,$5,$6)`, [newId(), id, s.position, s.versionId, s.topicId, s.marks]);
    await tx.query(`INSERT INTO "AuditLog"(id,at,"actorId","actorRole",action,"entityType","entityId",after) VALUES ($1,$2::timestamp,$3,$4,$5,'CourseExamAttempt',$6,$7::jsonb)`, [newId(), iso(now), userId, o.devTest ? 'DEVELOPER' : 'STUDENT', o.devTest ? 'COURSE_EXAM_START_DEVTEST' : 'COURSE_EXAM_START', id, JSON.stringify({ courseId, attemptNumber: prior + 1, questions: served.length })]);
    return { attemptId: id };
  });
}

/**
 * Developer practice run: an isDevTest attempt on the PUBLISHED, VERIFIED pool with the course's configuration. It never counts: no CourseExamResult, no attempt number or
 * cooldown in the official sequence, no effect on eligibility. Only a Developer/Admin may start one (checked here AND by the route). One open practice run per course is resumed.
 */
export async function startPractice(db: SqlClient, userId: string, courseId: string, isDeveloper: boolean, o: { seed?: number } = {}, clock: Clock = systemClock): Promise<{ attemptId: string; resumed: boolean }> {
  if (!isDeveloper) fail('FORBIDDEN', 'Only a Developer can start a practice run.', 403);
  const open = (await db.query<{ id: string }>(`SELECT id FROM "CourseExamAttempt" WHERE "userId"=$1 AND "courseId"=$2 AND "isDevTest"=true AND status='in_progress' AND "deadlineAt" > $3::timestamp ORDER BY "startedAt" DESC LIMIT 1`, [userId, courseId, iso(clock())]))[0];
  if (open) return { attemptId: open.id, resumed: true };
  const r = await startAttempt(db, userId, courseId, { devTest: true, actorIsDeveloper: true, seed: o.seed }, clock);
  return { attemptId: r.attemptId, resumed: false };
}

/** Student-visible attempt: stems, options and marks only. Never the rubric, the model solution or other students' data. */
export async function getAttemptView(db: SqlClient, userId: string, attemptId: string, clock: Clock = systemClock) {
  const a = (await db.query<any>(`SELECT id,"userId",status,rev,"savedAnswers","servedQuestions",${tsOut('"deadlineAt"', 'deadlineAt')},${tsOut('"startedAt"', 'startedAt')},"isDevTest","tabSwitchCount","warningState","warningShownAt" FROM "CourseExamAttempt" WHERE id=$1`, [attemptId]))[0];
  if (!a || a.userId !== userId) fail('NOT_FOUND', 'Attempt not found.', 404);
  const remainingMs = Math.max(0, new Date(a.deadlineAt).getTime() - clock().getTime());
  return { id: a.id, status: a.status, practice: !!a.isDevTest, rev: a.rev, deadlineAt: a.deadlineAt, serverNow: iso(clock()), remainingMs, savedAnswers: a.savedAnswers, tab: tabView(a),
    questions: (a.servedQuestions as ServedQuestion[]).map((q) => ({ position: q.position, versionId: q.versionId, type: q.type, marks: q.marks, stem: q.stem, options: q.options, topicId: q.topicId })) };
}

export type SaveResult = { ok: true; rev: number } | { ok: false; reason: 'CONFLICT'; rev: number; savedAnswers: Record<string, string> } | { ok: false; reason: 'DEADLINE_PASSED' | 'NOT_IN_PROGRESS' | 'WARNING_PENDING' };

export async function saveAnswers(db: SqlClient, userId: string, attemptId: string, answers: Record<string, string>, expectedRev: number, cfg: Pick<GradingConfig, 'maxAttempts'>, clock: Clock = systemClock): Promise<SaveResult> {
  return db.transaction(async (tx) => {
    const a = (await tx.query<any>(`SELECT id,"userId",status,rev,"savedAnswers",${tsOut('"deadlineAt"', 'deadlineAt')},"servedQuestions","warningState","warningShownAt" FROM "CourseExamAttempt" WHERE id=$1 FOR UPDATE`, [attemptId]))[0];
    if (!a || a.userId !== userId) fail('NOT_FOUND', 'Attempt not found.', 404);
    if (a.status !== 'in_progress') return { ok: false as const, reason: 'NOT_IN_PROGRESS' as const };
    if (clock().getTime() >= new Date(a.deadlineAt).getTime()) { await submitLocked(tx, a, 'deadline', cfg, clock); return { ok: false as const, reason: 'DEADLINE_PASSED' as const }; }
    if (savesBlocked(a)) return { ok: false as const, reason: 'WARNING_PENDING' as const };     // the confirmation dialog is open and unanswered
    if (a.rev !== expectedRev) return { ok: false as const, reason: 'CONFLICT' as const, rev: a.rev, savedAnswers: a.savedAnswers };
    const valid = new Set((a.servedQuestions as ServedQuestion[]).map((q) => q.versionId));
    for (const [k, v] of Object.entries(answers)) { if (!valid.has(k)) fail('UNKNOWN_QUESTION', 'An answer refers to a question that is not in this attempt.'); if (typeof v !== 'string' || v.length > 20000) fail('INVALID_ANSWER', 'Answers must be text up to 20,000 characters.'); }
    await tx.query(`UPDATE "CourseExamAttempt" SET "savedAnswers"="savedAnswers" || $2::jsonb, rev=rev+1, "updatedAt"=$3::timestamp WHERE id=$1`, [attemptId, JSON.stringify(answers), iso(clock())]);
    return { ok: true as const, rev: a.rev + 1 };
  });
}

const OFFICIAL: AttemptKindSpec = { table: 'CourseExamAttempt', ownerColumn: 'userId' };
/** Tab-switch integrity, identical to the per-topic exam: first leave warns on return, second leave (or declining the dialog) submits. */
export const recordVisibility = (db: SqlClient, userId: string, attemptId: string, state: unknown, eventId: unknown, cfg: Pick<GradingConfig, 'maxAttempts'>, clock: Clock = systemClock) =>
  tabs.recordVisibility(db, OFFICIAL, userId, attemptId, state, eventId, (tx, row, reason) => submitLocked(tx, row, reason, cfg, clock), clock);
export const answerWarning = (db: SqlClient, userId: string, attemptId: string, choice: unknown, cfg: Pick<GradingConfig, 'maxAttempts'>, clock: Clock = systemClock) =>
  tabs.answerWarning(db, OFFICIAL, userId, attemptId, choice, (tx, row, reason) => submitLocked(tx, row, reason, cfg, clock), clock);

async function submitLocked(tx: SqlClient, a: any, reason: string, cfg: Pick<GradingConfig, 'maxAttempts'>, clock: Clock): Promise<void> {
  const served = a.servedQuestions as ServedQuestion[], saved = (a.savedAnswers ?? {}) as Record<string, string>;
  const now = iso(clock());
  await tx.query(`UPDATE "CourseExamAttempt" SET status='grading', "submittedAt"=$2::timestamp, "submitReason"=$3, "autoSubmitted"=$4, "gradingStartedAt"=$2::timestamp, "updatedAt"=$2::timestamp WHERE id=$1`, [a.id, now, reason, reason !== 'student']);
  await enqueueJobs(tx, 'COURSE', a.id, served.map((q) => ({ questionVersionId: q.versionId, answerText: String(saved[q.versionId] ?? ''), maxMarks: q.marks })), cfg, clock);
  await tx.query(`INSERT INTO "AuditLog"(id,at,"actorId","actorRole",action,"entityType","entityId",after) VALUES ($1,$2::timestamp,$3,'STUDENT','COURSE_EXAM_SUBMIT','CourseExamAttempt',$4,$5::jsonb)`, [newId(), now, a.userId, a.id, JSON.stringify({ reason, answered: Object.values(saved).filter((s) => String(s).trim()).length })]);
}

/** Idempotent. Accepts only the answers already saved on the server; after the deadline the same call submits with reason "deadline". */
export async function submitAttempt(db: SqlClient, userId: string, attemptId: string, cfg: Pick<GradingConfig, 'maxAttempts'>, clock: Clock = systemClock): Promise<{ status: string }> {
  return db.transaction(async (tx) => {
    const a = (await tx.query<any>(`SELECT id,"userId",status,"savedAnswers","servedQuestions",${tsOut('"deadlineAt"', 'deadlineAt')} FROM "CourseExamAttempt" WHERE id=$1 FOR UPDATE`, [attemptId]))[0];
    if (!a || a.userId !== userId) fail('NOT_FOUND', 'Attempt not found.', 404);
    if (a.status !== 'in_progress') return { status: a.status };
    await submitLocked(tx, a, clock().getTime() >= new Date(a.deadlineAt).getTime() ? 'deadline' : 'student', cfg, clock);
    return { status: 'grading' };
  });
}

/** Sweeper: submits every attempt whose deadline passed (student closed the tab). Safe to run repeatedly. */
export async function expireOverdue(db: SqlClient, cfg: Pick<GradingConfig, 'maxAttempts'>, clock: Clock = systemClock): Promise<number> {
  const due = await db.query<{ id: string }>(`SELECT id FROM "CourseExamAttempt" WHERE status='in_progress' AND "deadlineAt" <= $1::timestamp`, [iso(clock())]);
  let n = 0;
  for (const d of due) await db.transaction(async (tx) => {
    const a = (await tx.query<any>(`SELECT id,"userId",status,"savedAnswers","servedQuestions" FROM "CourseExamAttempt" WHERE id=$1 FOR UPDATE`, [d.id]))[0];
    if (a && a.status === 'in_progress') { await submitLocked(tx, a, 'deadline', cfg, clock); n++; }
  });
  return n;
}

export interface FinalizeOutcome { status: 'grading' | 'review_pending' | 'completed'; progress: AttemptProgress; percentage?: number; passed?: boolean }

/**
 * Moves a graded attempt forward. OFFICIAL pass/fail and the CourseExamResult are written ONLY when every answer has an accepted grade
 * (DONE, including human-reviewed ones). Answers waiting for review keep the attempt in review_pending with provisional marks.
 */
export async function finalizeIfReady(db: SqlClient, attemptId: string, clock: Clock = systemClock): Promise<FinalizeOutcome> {
  return db.transaction(async (tx) => {
    const a = (await tx.query<any>(`SELECT id,"userId","courseId",status,"isDevTest","configSnapshot","servedQuestions" FROM "CourseExamAttempt" WHERE id=$1 FOR UPDATE`, [attemptId]))[0];
    if (!a) fail('NOT_FOUND', 'Attempt not found.', 404);
    const prog = await attemptProgress(tx, 'COURSE', attemptId);
    if (a.status === 'completed') return { status: 'completed' as const, progress: prog };
    if (a.status === 'in_progress' || a.status === 'expired') fail('NOT_SUBMITTED', 'The attempt has not been submitted.', 409);
    if (prog.pending > 0) return { status: 'grading' as const, progress: prog };
    if (!prog.ready) { await tx.query(`UPDATE "CourseExamAttempt" SET status='review_pending' WHERE id=$1`, [attemptId]); return { status: 'review_pending' as const, progress: prog }; }
    const jobs = await tx.query<any>(`SELECT "questionVersionId" v, "awardedMarks"::float m, "criterionMarks" c, source FROM "AnswerGradingJob" WHERE "courseAttemptId"=$1`, [attemptId]);
    const jm = new Map(jobs.map((j) => [j.v, j]));
    const served = a.servedQuestions as ServedQuestion[];
    let score = 0, max = 0; const results: unknown[] = [];
    for (const q of served) {
      const j = jm.get(q.versionId); const awarded = Math.min(q.marks, Math.max(0, j?.m ?? 0));
      score += awarded; max += q.marks;
      await tx.query(`UPDATE "CourseExamAttemptQuestion" SET "awardedMarks"=$3, graded=true WHERE "attemptId"=$1 AND "questionVersionId"=$2`, [attemptId, q.versionId, awarded]);
      results.push({ position: q.position, versionId: q.versionId, topicId: q.topicId, type: q.type, awarded, max: q.marks, source: j?.source ?? null, criteria: j?.c ?? null });
    }
    const pct = max > 0 ? Math.round((score / max) * 10000) / 100 : 0;
    const passMark = (a.configSnapshot as any).rules.passPercentage as number;
    const passed = pct >= passMark;
    const now = iso(clock());
    await tx.query(`UPDATE "CourseExamAttempt" SET status='completed', score=$2, "maxScore"=$3, percentage=$4, passed=$5, results=$6::jsonb, "resultSummary"=$7::jsonb, "gradedAt"=$8::timestamp, "finalizedAt"=$8::timestamp, "updatedAt"=$8::timestamp WHERE id=$1`,
      [attemptId, score, max, pct, passed, JSON.stringify(results), JSON.stringify({ passMark, tabSwitches: 0 }), now]);
    if (!a.isDevTest) {
      const used = (await tx.query<{ n: number }>(`SELECT count(*)::int n FROM "CourseExamAttempt" WHERE "userId"=$1 AND "courseId"=$2 AND "isDevTest"=false AND status IN ('completed','review_pending','grading','submitted','expired')`, [a.userId, a.courseId]))[0].n;
      const cur = (await tx.query<any>(`SELECT id,"bestPercentage",passed,"passedAt" FROM "CourseExamResult" WHERE "userId"=$1 AND "courseId"=$2 FOR UPDATE`, [a.userId, a.courseId]))[0];
      if (!cur) await tx.query(`INSERT INTO "CourseExamResult"(id,"userId","courseId","bestPercentage","bestAttemptId",passed,"passedAt","attemptsUsed","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7::timestamp,$8,$9::timestamp)`, [newId(), a.userId, a.courseId, pct, attemptId, passed, passed ? now : null, used, now]);
      else await tx.query(`UPDATE "CourseExamResult" SET "bestPercentage"=GREATEST("bestPercentage",$2), "bestAttemptId"=CASE WHEN $2 > "bestPercentage" THEN $3 ELSE "bestAttemptId" END, passed=(passed OR $4), "passedAt"=COALESCE("passedAt", CASE WHEN $4 THEN $5::timestamp END), "attemptsUsed"=$6, "updatedAt"=$5::timestamp WHERE id=$1`, [cur.id, pct, attemptId, passed, now, used]);
    }
    await tx.query(`INSERT INTO "AuditLog"(id,at,"actorId","actorRole",action,"entityType","entityId",after) VALUES ($1,$2::timestamp,'system','SYSTEM','COURSE_EXAM_FINALIZE','CourseExamAttempt',$3,$4::jsonb)`, [newId(), now, attemptId, JSON.stringify({ percentage: pct, passed, official: !a.isDevTest })]);
    return { status: 'completed' as const, progress: prog, percentage: pct, passed };
  });
}

export async function getResult(db: SqlClient, userId: string, attemptId: string) {
  const a = (await db.query<any>(`SELECT id,"userId","courseId",status,score,"maxScore",percentage,passed,results,"isDevTest" FROM "CourseExamAttempt" WHERE id=$1`, [attemptId]))[0];
  if (!a || a.userId !== userId) fail('NOT_FOUND', 'Attempt not found.', 404);
  if (a.status !== 'completed') return { status: a.status, graded: false as const, practice: !!a.isDevTest };
  const perTopic: Record<string, { awarded: number; max: number }> = {};
  for (const r of a.results as any[]) { const t = (perTopic[r.topicId] ??= { awarded: 0, max: 0 }); t.awarded += r.awarded; t.max += r.max; }
  return { status: a.status, graded: true as const, practice: !!a.isDevTest, ...(a.isDevTest ? { note: 'DEVELOPER_PRACTICE: this run is not recorded as an official result.' } : {}), score: a.score, maxScore: a.maxScore, percentage: a.percentage, passed: a.passed, perTopic };
}

/** Answer review comes from the attempt's frozen snapshot only (never live bank data) and respects reviewMode. */
export async function getReview(db: SqlClient, userId: string, attemptId: string) {
  const a = (await db.query<any>(`SELECT id,"userId","courseId",status,passed,"servedQuestions","savedAnswers",results,"configSnapshot","isDevTest" FROM "CourseExamAttempt" WHERE id=$1`, [attemptId]))[0];
  if (!a || a.userId !== userId) fail('NOT_FOUND', 'Attempt not found.', 404);
  if (a.status !== 'completed') fail('NOT_READY', 'The review is available after grading is complete.', 409);
  const rules = (a.configSnapshot as any).rules as CourseExamRules;
  const att = (await db.query<{ n: number }>(`SELECT count(*)::int n FROM "CourseExamAttempt" WHERE "userId"=$1 AND "courseId"=$2 AND "isDevTest"=false AND status='completed'`, [a.userId, a.courseId]))[0].n;
  const res = (await db.query<any>(`SELECT passed FROM "CourseExamResult" WHERE "userId"=$1 AND "courseId"=$2`, [a.userId, a.courseId]))[0];
  const allowed = rules.reviewMode === 'ALWAYS' || (rules.reviewMode === 'PASS_OR_EXHAUSTED' && (!!res?.passed || att >= rules.maxAttempts));
  if (!allowed && !a.isDevTest) fail('REVIEW_LOCKED', 'The answer review is available after you pass or use all attempts.', 403);
  const rm = new Map((a.results as any[]).map((r) => [r.versionId, r]));
  return (a.servedQuestions as ServedQuestion[]).map((q) => ({ position: q.position, stem: q.stem, yourAnswer: a.savedAnswers?.[q.versionId] ?? '', awarded: rm.get(q.versionId)?.awarded ?? 0, max: q.marks, criteria: rm.get(q.versionId)?.criteria ?? null, modelSolution: q.solutionStatus === 'VERIFIED' ? q.workedSolution : null }));
}
