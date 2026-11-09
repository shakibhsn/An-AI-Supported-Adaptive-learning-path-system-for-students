/**
 * Developer-side management of temporary testing access, built ON the existing testing grants (TestingOverride / TestingAssessmentAttempt /
 * TestingExamAttempt): a student directory (identity verification), multi-student and multi-assessment grants with a per-student report, and a
 * monitor. It creates no table and no second testing system: every grant is still created by grantOverride(), so all of its rules (reason,
 * expiry <= 30 days, 1-5 sessions, self-grant refusal, audit) apply unchanged.
 */
import { Clock, SqlClient, fail, iso, systemClock, tsOut, ServiceError } from './sql';
import { Actor } from './questionBank.service';
import { GrantInput, grantOverride } from './testingExam.service';

const needDev = (a: Actor) => { if (a.role !== 'DEVELOPER' && a.role !== 'ADMIN') fail('FORBIDDEN', 'Developer or Admin role required.', 403); };
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => '\\' + c);

export const MAX_BATCH_STUDENTS = 500;
export const MAX_BATCH_GRANTS = 2000;

// ---------------------------------------------------------------- student directory
export interface StudentRow { id: string; name: string; studentId: string | null; email: string; role: string; registeredAt: string; selectable: boolean; notSelectableReason: string | null }

/**
 * Searchable directory of registered accounts for identity checks. Returns only what is needed to tell students apart: name, Student ID, email, role,
 * registration time. NEVER the password hash or any token. Search is case-insensitive and partial over name, email (the login identifier; there is no
 * separate username column) and Student ID; an exact Student ID or email match is listed first.
 */
export async function searchStudents(db: SqlClient, actor: Actor, o: { q?: string; limit?: number; offset?: number } = {}): Promise<{ students: StudentRow[]; total: number; limit: number; offset: number }> {
  needDev(actor);
  const q = String(o.q ?? '').trim().slice(0, 100), limit = Math.min(100, Math.max(1, Math.floor(Number(o.limit) || 25))), offset = Math.max(0, Math.floor(Number(o.offset) || 0));
  const like = '%' + likeEscape(q) + '%';
  const where = `($1 = '' OR u.name ILIKE $2 ESCAPE '\\' OR u.email ILIKE $2 ESCAPE '\\' OR u."studentId" ILIKE $2 ESCAPE '\\')`;
  const total = (await db.query<{ n: number }>(`SELECT count(*)::int n FROM "User" u WHERE ${where}`, [q, like]))[0].n;
  const rows = await db.query<any>(`SELECT u.id, u.name, u."studentId", u.email, COALESCE(r.role,'STUDENT') AS role, ${tsOut('u."createdAt"', 'registeredAt')}
      FROM "User" u LEFT JOIN "UserRole" r ON r."userId"=u.id WHERE ${where}
      ORDER BY (lower(COALESCE(u."studentId",''))=lower($1) OR lower(u.email)=lower($1)) DESC, lower(u.name), u.id LIMIT $3 OFFSET $4`, [q, like, limit, offset]);
  return { total, limit, offset, students: rows.map((r) => {
    const isStudent = r.role === 'STUDENT';
    return { id: r.id, name: r.name, studentId: String(r.studentId ?? '').trim() ? r.studentId : null,      // a blank Student ID is shown as missing, never invented
       email: r.email, role: r.role, registeredAt: r.registeredAt, selectable: isStudent && r.id !== actor.id,
      notSelectableReason: r.id === actor.id ? 'This is your own account.' : isStudent ? null : 'Developer/Admin accounts are not testing students.' };
  }) };
}

// ---------------------------------------------------------------- batch grants
export type Level = 'EASY' | 'MEDIUM' | 'HARD';
export type BatchItem = { type: 'TOPIC_ASSESSMENT'; topicIds: string[]; difficulties: Level[] } | { type: 'TOPIC_FINAL'; topicIds: string[] } | { type: 'COURSE_EXAM'; unverifiedPolicy?: 'NONE' | 'LISTED_ONLY'; questionVersionIds?: string[] };
export interface BatchGrantInput {
  students: { userId: string; expectedEmail?: string | null; expectedStudentId?: string | null }[];
  courseId: string; items: BatchItem[]; reason: string; expiresAt: Date; maxSessions?: number; allowAnother?: boolean;
}
export interface GrantRef { overrideId: string; scopeType: string; topicId: string | null; difficulty: string | null }
export interface StudentOutcome { userId: string; name: string | null; email: string | null; studentId: string | null; status: 'GRANTED' | 'ALREADY_ACTIVE' | 'FAILED'; created: GrantRef[]; alreadyActive: GrantRef[]; error: { code: string; message: string } | null }
export interface BatchResult { results: StudentOutcome[]; totals: { students: number; granted: number; alreadyActive: number; failed: number; grantsCreated: number } }

/** The (topic x level) expansion plus the course exam: what one student would receive. */
export function expandItems(items: BatchItem[]): { scopeType: 'TOPIC_ASSESSMENT' | 'TOPIC_FINAL' | 'COURSE_EXAM'; topicId: string | null; difficulty: Level | null; unverifiedPolicy?: 'NONE' | 'LISTED_ONLY'; questionVersionIds?: string[] }[] {
  const out: ReturnType<typeof expandItems> = []; const seen = new Set<string>();
  for (const it of items) {
    if (it.type === 'COURSE_EXAM') { if (!seen.has('CE')) { seen.add('CE'); out.push({ scopeType: 'COURSE_EXAM', topicId: null, difficulty: null, unverifiedPolicy: it.unverifiedPolicy ?? 'NONE', questionVersionIds: it.questionVersionIds ?? [] }); } continue; }
    if (it.type === 'TOPIC_FINAL') { for (const t of [...new Set(it.topicIds)]) { const k = `${t}|FINAL`; if (!seen.has(k)) { seen.add(k); out.push({ scopeType: 'TOPIC_FINAL', topicId: t, difficulty: null }); } } continue; }
    for (const t of [...new Set(it.topicIds)]) for (const d of [...new Set(it.difficulties)]) { const k = `${t}|${d}`; if (!seen.has(k)) { seen.add(k); out.push({ scopeType: 'TOPIC_ASSESSMENT', topicId: t, difficulty: d }); } }
  }
  return out;
}

/**
 * Grants to many students at once. Each student is ONE transaction (all of their grants or none), so a failure never leaves a half-granted student;
 * other students are unaffected and the result says exactly who succeeded. The target is always the verified database account: when the caller
 * supplies the email / Student ID it saw in the confirmation screen they must still match that account, otherwise that student is refused.
 * An identical grant that is still usable is not duplicated (double-click, re-submit) unless allowAnother is set.
 */
export async function batchGrant(db: SqlClient, actor: Actor, b: BatchGrantInput, clock: Clock = systemClock): Promise<BatchResult> {
  needDev(actor);
  if (!Array.isArray(b.students) || !b.students.length) fail('NO_STUDENTS', 'Select at least one student.');
  const ids = [...new Set(b.students.map((s) => String(s?.userId ?? '')).filter(Boolean))];
  if (ids.length !== b.students.length) fail('INVALID_STUDENTS', 'Every selected student needs a distinct account id.');
  if (ids.length > MAX_BATCH_STUDENTS) fail('TOO_MANY_STUDENTS', `At most ${MAX_BATCH_STUDENTS} students per request.`);
  if (!Array.isArray(b.items) || !b.items.length) fail('NO_ASSESSMENTS', 'Select at least one assessment (a topic and level, or the course final exam).');
  const plan = expandItems(b.items);
  if (!plan.length) fail('NO_ASSESSMENTS', 'Select at least one topic and one level, or the course final exam.');
  if (plan.length * ids.length > MAX_BATCH_GRANTS) fail('TOO_MANY_GRANTS', `At most ${MAX_BATCH_GRANTS} grants per request (${plan.length} per student x ${ids.length} students).`);
  const course = await db.query(`SELECT id FROM "Course" WHERE id=$1`, [b.courseId]); if (!course.length) fail('NOT_FOUND', 'Course not found.', 404);
  const topicIds = [...new Set(plan.map((p) => p.topicId).filter(Boolean) as string[])];
  if (topicIds.length) { const ok = await db.query<{ id: string }>(`SELECT id FROM "Topic" WHERE "courseId"=$1 AND id = ANY($2::text[])`, [b.courseId, topicIds]); if (ok.length !== topicIds.length) fail('INVALID_TOPIC', 'A selected topic does not belong to the course.'); }
  // validate the shared parameters ONCE, before touching any student (same rules as a single grant)
  if ((b.reason ?? '').trim().length < 10) fail('REASON_REQUIRED', 'A reason of at least 10 characters is required.');
  if (!(b.expiresAt instanceof Date) || Number.isNaN(b.expiresAt.getTime()) || !(b.expiresAt.getTime() > clock().getTime())) fail('INVALID_EXPIRY', 'The expiry must be in the future.');
  if (b.expiresAt.getTime() - clock().getTime() > 30 * 86400_000) fail('INVALID_EXPIRY', 'A testing override may last at most 30 days.');

  const results: StudentOutcome[] = [];
  for (const sel of b.students) {
    const out: StudentOutcome = { userId: sel.userId, name: null, email: null, studentId: null, status: 'FAILED', created: [], alreadyActive: [], error: null };
    try {
      await db.transaction(async (tx) => {
        await tx.query(`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext($1))) AS l`, ['testing_grant:' + sel.userId]);       // two requests for the same student queue up here
        const u = (await tx.query<any>(`SELECT u.id, u.name, u.email, u."studentId", COALESCE(r.role,'STUDENT') AS role FROM "User" u LEFT JOIN "UserRole" r ON r."userId"=u.id WHERE u.id=$1`, [sel.userId]))[0];
        if (!u) fail('NOT_FOUND', 'No such account.', 404);
        out.name = u.name; out.email = u.email; out.studentId = u.studentId ?? null;
        if (u.id === actor.id) fail('SELF_GRANT', 'You cannot grant a testing session to yourself.', 403);
        if (u.role !== 'STUDENT') fail('NOT_A_STUDENT', 'Developer/Admin accounts are not testing students.', 409);
        if (sel.expectedEmail != null && String(sel.expectedEmail).trim().toLowerCase() !== String(u.email).toLowerCase()) fail('IDENTITY_MISMATCH', 'The email you confirmed does not belong to this account. Search again and re-select the student.', 409);
        if (sel.expectedStudentId !== undefined && sel.expectedStudentId !== null && String(sel.expectedStudentId) !== String(u.studentId ?? '')) fail('IDENTITY_MISMATCH', 'The Student ID you confirmed does not belong to this account. Search again and re-select the student.', 409);
        for (const p of plan) {
          const dup = await tx.query<{ id: string }>(`SELECT id FROM "TestingOverride" WHERE "studentId"=$1 AND "courseId"=$2 AND "scopeType"=$3 AND COALESCE("topicId",'')=COALESCE($4,'') AND COALESCE(difficulty,'')=COALESCE($5,'')
              AND status='ACTIVE' AND "expiresAt" > $6::timestamp AND "sessionsUsed" < "maxSessions" LIMIT 1`, [u.id, b.courseId, p.scopeType, p.topicId, p.difficulty, iso(clock())]);
          if (dup.length && !b.allowAnother) { out.alreadyActive.push({ overrideId: dup[0].id, scopeType: p.scopeType, topicId: p.topicId, difficulty: p.difficulty }); continue; }
          const g: GrantInput = { studentId: u.id, courseId: b.courseId, scopeType: p.scopeType, topicId: p.topicId, difficulty: p.difficulty, reason: b.reason, expiresAt: b.expiresAt, maxSessions: b.maxSessions, unverifiedPolicy: p.unverifiedPolicy, questionVersionIds: p.questionVersionIds };
          const r = await grantOverride(tx, actor, g, clock);
          out.created.push({ overrideId: r.overrideId, scopeType: p.scopeType, topicId: p.topicId, difficulty: p.difficulty });
        }
      });
      out.status = out.created.length ? 'GRANTED' : 'ALREADY_ACTIVE';
    } catch (e) {
      out.created = []; out.alreadyActive = []; out.status = 'FAILED';        // the student's transaction was rolled back: nothing of theirs is active
      out.error = e instanceof ServiceError ? { code: e.code, message: e.message } : { code: 'ERROR', message: 'The grant could not be saved.' };
    }
    results.push(out);
  }
  const t = { students: results.length, granted: results.filter((r) => r.status === 'GRANTED').length, alreadyActive: results.filter((r) => r.status === 'ALREADY_ACTIVE').length, failed: results.filter((r) => r.status === 'FAILED').length, grantsCreated: results.reduce((n, r) => n + r.created.length, 0) };
  return { results, totals: t };
}

// ---------------------------------------------------------------- monitor
export type MonitorState = 'NOT_STARTED' | 'TESTING' | 'GRADING' | 'COMPLETED' | 'EXPIRED' | 'REVOKED';
export interface AttemptSummary { kind: 'ASSESSMENT' | 'COURSE_EXAM' | 'FINAL_TEST'; id: string; status: string; startedAt: string; finishedAt: string | null; percentage: number | null; score: number | null; maxScore: number | null; gradingPending: number; needsReview: number }
export interface MonitorRow {
  overrideId: string; student: { id: string; name: string; studentId: string | null; email: string }; courseCode: string; scopeType: string; topicId: string | null; topicName: string | null; difficulty: string | null;
  grantStatus: string; effectiveStatus: string; state: MonitorState; reason: string; maxSessions: number; sessionsUsed: number; createdAt: string; expiresAt: string; revokedAt: string | null; grantedBy: string | null;
  attempts: AttemptSummary[]; label: 'TESTING_SESSION - NOT COUNTED';
}

/** All grants (filterable) with their attempts and a derived state, for the Developer monitor. Read-only; no impersonation. */
export async function monitorGrants(db: SqlClient, actor: Actor, f: { courseId?: string; studentUserId?: string; studentQuery?: string; state?: string; difficulty?: string; scopeType?: string; limit?: number; offset?: number } = {}, clock: Clock = systemClock):
  Promise<{ rows: MonitorRow[]; total: number; counts: Record<string, number>; limit: number; offset: number }> {
  needDev(actor);
  const where: string[] = []; const p: unknown[] = [];
  const add = (sql: string, v: unknown) => { p.push(v); where.push(sql.replace('?', '$' + p.length)); };
  if (f.courseId) add('o."courseId"=?', f.courseId);
  if (f.studentUserId) add('o."studentId"=?', f.studentUserId);
  if (f.difficulty && ['EASY', 'MEDIUM', 'HARD'].includes(f.difficulty)) add('o.difficulty=?', f.difficulty);
  if (f.scopeType && ['COURSE_EXAM', 'TOPIC_ASSESSMENT', 'TOPIC_FINAL'].includes(f.scopeType)) add('o."scopeType"=?', f.scopeType);
  const sq = String(f.studentQuery ?? '').trim().slice(0, 100);
  if (sq) { p.push('%' + likeEscape(sq) + '%'); where.push(`(u.name ILIKE $${p.length} ESCAPE '\\' OR u.email ILIKE $${p.length} ESCAPE '\\' OR u."studentId" ILIKE $${p.length} ESCAPE '\\')`); }
  const grants = await db.query<any>(`SELECT o.id, o."studentId" AS uid, u.name, u."studentId" AS "universityId", u.email, c.code AS "courseCode", o."scopeType", o."topicId", tp.name AS "topicName", o.difficulty, o.status, o.reason, o."maxSessions", o."sessionsUsed",
      ${tsOut('o."createdAt"', 'createdAt')}, ${tsOut('o."expiresAt"', 'expiresAt')}, ${tsOut('o."revokedAt"', 'revokedAt')}, gb.email AS "grantedBy"
    FROM "TestingOverride" o JOIN "User" u ON u.id=o."studentId" JOIN "Course" c ON c.id=o."courseId" LEFT JOIN "Topic" tp ON tp.id=o."topicId" LEFT JOIN "User" gb ON gb.id=o."grantedById"
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY o."createdAt" DESC, o.id DESC LIMIT 2000`, p);
  const ids = grants.map((g) => g.id);
  const att = ids.length ? await db.query<any>(`SELECT 'ASSESSMENT' AS kind, a.id, a."overrideId", a.status, ${tsOut('a."startedAt"', 'startedAt')}, ${tsOut('a."completedAt"', 'finishedAt')}, a.percentage, a.score, a."maxScore", 0 AS "gradingPending", 0 AS "needsReview"
      FROM "TestingAssessmentAttempt" a WHERE a."overrideId" = ANY($1::text[])
    UNION ALL SELECT 'COURSE_EXAM', e.id, e."overrideId", e.status, ${tsOut('e."startedAt"', 'startedAt')}, ${tsOut('e."submittedAt"', 'finishedAt')}, e.percentage, e.score, e."maxScore",
      (SELECT count(*)::int FROM "AnswerGradingJob" j WHERE j."testingAttemptId"=e.id AND j.status IN ('QUEUED','RUNNING')), (SELECT count(*)::int FROM "AnswerGradingJob" j WHERE j."testingAttemptId"=e.id AND j.status='NEEDS_REVIEW')
      FROM "TestingExamAttempt" e WHERE e."overrideId" = ANY($1::text[])
    UNION ALL SELECT 'FINAL_TEST', x.id, x."configSnapshot"->>'testingOverrideId', x.status, ${tsOut('x."startedAt"', 'startedAt')}, ${tsOut('x."submittedAt"', 'finishedAt')}, x.percentage, x.score, x."maxScore", 0, 0
      FROM "ExamAttempt" x WHERE x."isDevTest"=true AND x."configSnapshot"->>'testingOverrideId' = ANY($1::text[]) ORDER BY "startedAt"`, [ids]) : [];
  const byGrant = new Map<string, AttemptSummary[]>();
  for (const a of att) { const l = byGrant.get(a.overrideId) ?? []; l.push({ kind: a.kind, id: a.id, status: a.status, startedAt: a.startedAt, finishedAt: a.finishedAt ?? null, percentage: a.percentage ?? null, score: a.score ?? null, maxScore: a.maxScore ?? null, gradingPending: Number(a.gradingPending), needsReview: Number(a.needsReview) }); byGrant.set(a.overrideId, l); }
  const now = clock().getTime();
  let rows: MonitorRow[] = grants.map((g) => {
    const attempts = byGrant.get(g.id) ?? [];
    const expired = g.status === 'ACTIVE' && new Date(g.expiresAt).getTime() <= now;
    const effective = g.status === 'ACTIVE' ? (expired ? 'EXPIRED' : 'ACTIVE') : g.status;
    const open = attempts.some((a) => a.status === 'in_progress'), grading = attempts.some((a) => ['grading', 'review_pending', 'submitted'].includes(a.status));
    const state: MonitorState = open ? 'TESTING' : grading ? 'GRADING' : attempts.length ? 'COMPLETED' : g.status === 'REVOKED' ? 'REVOKED' : effective === 'EXPIRED' ? 'EXPIRED' : 'NOT_STARTED';
    return { overrideId: g.id, student: { id: g.uid, name: g.name, studentId: String(g.universityId ?? '').trim() ? g.universityId : null, email: g.email }, courseCode: g.courseCode, scopeType: g.scopeType, topicId: g.topicId, topicName: g.topicName, difficulty: g.difficulty,
      grantStatus: g.status, effectiveStatus: effective, state, reason: g.reason, maxSessions: g.maxSessions, sessionsUsed: g.sessionsUsed, createdAt: g.createdAt, expiresAt: g.expiresAt, revokedAt: g.revokedAt ?? null, grantedBy: g.grantedBy ?? null, attempts, label: 'TESTING_SESSION - NOT COUNTED' };
  });
  const counts: Record<string, number> = { NOT_STARTED: 0, TESTING: 0, GRADING: 0, COMPLETED: 0, EXPIRED: 0, REVOKED: 0 };
  rows.forEach((r) => { counts[r.state]++; });
  if (f.state && f.state in counts) rows = rows.filter((r) => r.state === f.state);
  const limit = Math.min(200, Math.max(1, Math.floor(Number(f.limit) || 50))), offset = Math.max(0, Math.floor(Number(f.offset) || 0));
  return { rows: rows.slice(offset, offset + limit), total: rows.length, counts, limit, offset };
}

/** One student's complete testing history (all grants and attempts), for the Developer. Never opens or acts as the student's session. */
export async function studentTestingHistory(db: SqlClient, actor: Actor, userId: string, clock: Clock = systemClock) {
  needDev(actor);
  const u = (await db.query<any>(`SELECT u.id, u.name, u.email, u."studentId", COALESCE(r.role,'STUDENT') AS role FROM "User" u LEFT JOIN "UserRole" r ON r."userId"=u.id WHERE u.id=$1`, [userId]))[0];
  if (!u) fail('NOT_FOUND', 'No such account.', 404);
  const m = await monitorGrants(db, actor, { studentUserId: userId, limit: 200 }, clock);
  return { student: { id: u.id, name: u.name, studentId: String(u.studentId ?? '').trim() ? u.studentId : null, email: u.email, role: u.role }, grants: m.rows, counts: m.counts, label: 'TESTING_SESSION - NOT COUNTED' };
}
