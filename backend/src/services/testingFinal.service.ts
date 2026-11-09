/**
 * TOPIC FINAL TEST testing sessions for a real student (Developer-granted override of scope TOPIC_FINAL, migration M6).
 *
 * The attempt is an ordinary topic Final Test attempt run by the SAME engine (exam.service: same bank-only question pool, complexity-based duration,
 * server-authoritative timer, autosave, tab integrity, grading) but stored with isDevTest = true, which the engine already isolates completely: it is
 * never counted as an official attempt, never changes mastery, TopicExamResult, achievements, the attempt limit or the cooldown, and never appears in
 * the official exam state. The grant it came from is recorded in the attempt's configSnapshot.testingOverrideId (no schema change).
 *
 * Scope: the grant names ONE student, ONE course and ONE topic. The attempt is always for the grant's own topic, so an Array grant can never start the
 * Linked List Final Test. Revoked / expired / used-up grants cannot start a NEW attempt; an attempt already started may be finished (same policy as the
 * Easy / Medium / Hard testing sessions).
 */
import { Clock, ServiceError, SqlClient, fail, iso, newId, systemClock, tsOut } from './v2/sql';
import { startExam, StartOptions } from './exam.service';

export type Starter = (userId: string, topicId: string, opts: StartOptions) => ReturnType<typeof startExam>;

export async function startTestingFinal(db: SqlClient, studentId: string, overrideId: string, clock: Clock = systemClock, starter: Starter = startExam):
  Promise<{ attemptId: string; resumed: boolean; topicId: string; topicName: string | null; label: 'TESTING_SESSION' }> {
  // 1. read + validate the grant (locked, so two requests for one grant queue up)
  const ov = await db.transaction(async (tx) => {
    const o = (await tx.query<any>(`SELECT o.id,o."studentId",o."courseId",o."scopeType",o."topicId",o.status,o."maxSessions",o."sessionsUsed",${tsOut('o."expiresAt"', 'expiresAt')}, t.name AS "topicName", t."courseId" AS "topicCourseId"
      FROM "TestingOverride" o LEFT JOIN "Topic" t ON t.id=o."topicId" WHERE o.id=$1 FOR UPDATE OF o`, [overrideId]))[0];
    if (!o || o.studentId !== studentId) fail('NOT_FOUND', 'No such testing session for this student.', 404);
    if (o.scopeType !== 'TOPIC_FINAL') fail('WRONG_SCOPE', 'This testing session is not for a topic Final Test.', 409);
    if (!o.topicId || o.topicCourseId !== o.courseId) fail('INVALID_TOPIC', 'The topic of this testing session does not belong to its course.', 409);
    const open = (await tx.query<{ id: string }>(`SELECT id FROM "ExamAttempt" WHERE "userId"=$1 AND "topicId"=$2 AND "isDevTest"=true AND status='in_progress' AND "configSnapshot"->>'testingOverrideId'=$3 ORDER BY "startedAt" DESC LIMIT 1`, [studentId, o.topicId, overrideId]))[0];
    if (open) return { ...o, openId: open.id };
    if (o.status === 'REVOKED') fail('OVERRIDE_REVOKED', 'This testing session was revoked.', 403);
    if (new Date(o.expiresAt).getTime() <= clock().getTime()) fail('OVERRIDE_EXPIRED', 'This testing session has expired.', 403);
    if (o.status !== 'ACTIVE' || o.sessionsUsed >= o.maxSessions) fail('OVERRIDE_EXHAUSTED', 'This testing session has no attempts left.', 403);
    return { ...o, openId: null };
  }).catch(async (e) => {
    if (e instanceof ServiceError && e.code === 'OVERRIDE_EXPIRED') await db.query(`UPDATE "TestingOverride" SET status='EXPIRED' WHERE id=$1 AND status='ACTIVE'`, [overrideId]).catch(() => undefined);
    throw e;
  });
  if (ov.openId) return { attemptId: ov.openId, resumed: true, topicId: ov.topicId, topicName: ov.topicName, label: 'TESTING_SESSION' };

  // 2. the engine builds the attempt for THIS grant's topic only, isolated (isDevTest), without the official unlock / attempt-limit rules
  const r = await starter(studentId, ov.topicId, { isDevTest: true, skipUnlock: true, ignoreAttemptLimits: true, testingOverrideId: overrideId });
  if (!r.ok) fail(r.code, r.error, r.status);
  if (r.resumed) return { attemptId: r.attemptId, resumed: true, topicId: ov.topicId, topicName: ov.topicName, label: 'TESTING_SESSION' };

  // 3. count the session (only a NEW attempt uses one) and audit
  const now = iso(clock());
  await db.transaction(async (tx) => {
    await tx.query(`UPDATE "TestingOverride" SET "sessionsUsed"=LEAST("sessionsUsed"+1,"maxSessions"), "firstUsedAt"=COALESCE("firstUsedAt",$2::timestamp), "lastUsedAt"=$2::timestamp,
      status=CASE WHEN "sessionsUsed"+1 >= "maxSessions" AND status='ACTIVE' THEN 'EXHAUSTED' ELSE status END WHERE id=$1`, [overrideId, now]);
    await tx.query(`INSERT INTO "AuditLog"(id,at,"actorId","actorRole",action,"entityType","entityId",after) VALUES ($1,$2::timestamp,$3,'STUDENT','TESTING_FINAL_START','ExamAttempt',$4,$5::jsonb)`,
      [newId(), now, studentId, r.attemptId, JSON.stringify({ overrideId, topicId: ov.topicId, courseId: ov.courseId, isDevTest: true })]);
  });
  return { attemptId: r.attemptId, resumed: false, topicId: ov.topicId, topicName: ov.topicName, label: 'TESTING_SESSION' };
}
