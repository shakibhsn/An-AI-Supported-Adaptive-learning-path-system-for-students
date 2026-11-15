/**
 * Question bank: questions, immutable versions, verification, limited admin exception, publication, coverage, audit.
 * Plain SQL over SqlClient (tables come from the PROPOSED M4a migration; not applied anywhere yet). Database triggers/CHECKs are the last
 * line of defence; this service adds the rules the database cannot express (roles, checklist, daily cap, environment policy).
 */
import { createHash } from 'crypto';
import { Clock, ServiceError, SqlClient, fail, iso, newId, systemClock, tsOut } from './sql';
import { normalizeText, validateRubric } from './rubric';

export type ActorRole = 'DEVELOPER' | 'ADMIN';
export interface Actor { id: string; role: ActorRole }
export type QuestionType = 'PROBLEM_SOLVING' | 'SHORT_ANSWER' | 'MCQ';
export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';
export type OutlineStatus = 'IN_OUTLINE' | 'OUT_OF_OUTLINE' | 'UNKNOWN';

export interface VersionInput {
  stem: string; options?: unknown; difficulty: Difficulty; marks: number; expectedMinutes: number; rubric: unknown;
  expectedConcepts?: string[]; workedSolution?: unknown; outlineStatus?: OutlineStatus; outlineRef?: string | null;
}
export interface QuestionInput extends VersionInput { courseId: string; topicId: string; subtopic?: string | null; questionType: QuestionType; legacyPracticeQuestionId?: string | null }

export const CHECKLIST_KEYS = ['stemCorrect', 'inOutline', 'solutionCorrect', 'rubricSumsToMarks', 'difficultyAppropriate', 'noDuplicate', 'timeReasonable', 'noAnswerLeak'] as const;
export type Checklist = Record<(typeof CHECKLIST_KEYS)[number], boolean>;

export interface QuestionBankPolicy { exceptionEnabled: boolean; production: boolean; exceptionDailyCap: number }
export function loadQuestionBankPolicy(env: Record<string, string | undefined> = process.env): QuestionBankPolicy {
  const production = env.NODE_ENV === 'production';
  return { production, exceptionEnabled: !production && env.VERIFIER_EXCEPTION_ENABLED === 'true', exceptionDailyCap: Number(env.VERIFIER_EXCEPTION_DAILY_CAP) > 0 ? Number(env.VERIFIER_EXCEPTION_DAILY_CAP) : 25 };
}

const hashStem = (s: string) => createHash('sha256').update(normalizeText(s)).digest('hex');
const needRole = (a: Actor) => { if (a.role !== 'DEVELOPER' && a.role !== 'ADMIN') fail('FORBIDDEN', 'Developer or Admin role required.', 403); };

export async function audit(tx: SqlClient, clock: Clock, actor: Actor, action: string, entityType: string, entityId: string, before: unknown, after: unknown, reason?: string | null, requestId?: string | null): Promise<void> {
  await tx.query(`INSERT INTO "AuditLog"(id,at,"actorId","actorRole",action,"entityType","entityId",before,after,reason,"requestId") VALUES ($1,$2::timestamp,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11)`,
    [newId(), iso(clock()), actor.id, actor.role, action, entityType, entityId, before === undefined ? null : JSON.stringify(before), after === undefined ? null : JSON.stringify(after), reason ?? null, requestId ?? null]);
}

function validateVersionInput(v: VersionInput, type: QuestionType): void {
  if (typeof v.stem !== 'string' || v.stem.trim().length < 10) fail('INVALID_STEM', 'The question text must be at least 10 characters.');
  if (!['EASY', 'MEDIUM', 'HARD'].includes(v.difficulty)) fail('INVALID_DIFFICULTY', 'Difficulty must be EASY, MEDIUM or HARD.');
  if (!(typeof v.marks === 'number' && v.marks > 0)) fail('INVALID_MARKS', 'Marks must be greater than 0.');
  if (!(typeof v.expectedMinutes === 'number' && v.expectedMinutes > 0)) fail('INVALID_TIME', 'Expected minutes must be greater than 0.');
  const errs = validateRubric(v.rubric, v.marks);
  if (errs.length) fail('INVALID_RUBRIC', errs.join('; '));
  if (type === 'MCQ' && !(Array.isArray(v.options) && v.options.length >= 2)) fail('INVALID_OPTIONS', 'An MCQ needs at least two options.');
}

/** The SAME validation createQuestion runs, without writing anything (for import dry runs): the problem it would reject with, or [] when valid. */
export function checkVersionInput(v: VersionInput, type: QuestionType): string[] {
  try { validateVersionInput(v, type); return []; } catch (e) { return [e instanceof ServiceError ? `${e.code}: ${e.message}` : String((e as Error).message ?? e)]; }
}
/** The SAME stem fingerprint createQuestion uses for its per-course duplicate check. */
export const stemHashOf = (s: string): string => hashStem(s);

export async function createQuestion(db: SqlClient, actor: Actor, input: QuestionInput, clock: Clock = systemClock): Promise<{ questionId: string; versionId: string }> {
  needRole(actor);
  validateVersionInput(input, input.questionType);
  return db.transaction(async (tx) => {
    const hash = hashStem(input.stem);
    const dup = await tx.query(`SELECT v.id FROM "ExamQuestionVersion" v JOIN "ExamQuestion" q ON q.id=v."questionId" WHERE q."courseId"=$1 AND v."stemHash"=$2 LIMIT 1`, [input.courseId, hash]);
    if (dup.length) fail('DUPLICATE_STEM', 'A question with the same text already exists in this course.', 409);
    const qid = newId(), vid = newId(), now = iso(clock());
    await tx.query(`INSERT INTO "ExamQuestion"(id,"courseId","topicId",subtopic,"questionType","legacyPracticeQuestionId","createdById","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8::timestamp)`,
      [qid, input.courseId, input.topicId, input.subtopic ?? null, input.questionType, input.legacyPracticeQuestionId ?? null, actor.id, now]);
    await insertVersion(tx, vid, qid, 1, input, hash, actor, now);
    await audit(tx, clock, actor, 'QUESTION_CREATE', 'ExamQuestion', qid, null, { versionId: vid, courseId: input.courseId, topicId: input.topicId, questionType: input.questionType });
    return { questionId: qid, versionId: vid };
  });
}

async function insertVersion(tx: SqlClient, vid: string, qid: string, no: number, v: VersionInput, hash: string, actor: Actor, now: string): Promise<void> {
  await tx.query(`INSERT INTO "ExamQuestionVersion"(id,"questionId","versionNo",stem,options,difficulty,marks,"expectedMinutes",rubric,"expectedConcepts","workedSolution","solutionStatus","outlineStatus","outlineRef","stemHash","authorId","createdAt")
    VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9::jsonb,$10::jsonb,$11::jsonb,$12,$13,$14,$15,$16,$17::timestamp)`,
    [vid, qid, no, v.stem, v.options === undefined ? null : JSON.stringify(v.options), v.difficulty, v.marks, v.expectedMinutes, JSON.stringify(v.rubric), v.expectedConcepts ? JSON.stringify(v.expectedConcepts) : null,
      v.workedSolution === undefined ? null : JSON.stringify(v.workedSolution), v.workedSolution === undefined ? 'NONE' : 'UNVERIFIED', v.outlineStatus ?? 'UNKNOWN', v.outlineRef ?? null, hash, actor.id, now]);
}

/** A new version never edits an old one. The new version starts UNVERIFIED and DRAFT; the currently published version keeps serving until the new one is verified and published. */
export async function createVersion(db: SqlClient, actor: Actor, questionId: string, input: VersionInput, clock: Clock = systemClock): Promise<{ versionId: string; versionNo: number }> {
  needRole(actor);
  return db.transaction(async (tx) => {
    const q = await tx.query<{ questionType: QuestionType; lifecycle: string }>(`SELECT "questionType", lifecycle FROM "ExamQuestion" WHERE id=$1 FOR UPDATE`, [questionId]);
    if (!q.length) fail('NOT_FOUND', 'Question not found.', 404);
    if (q[0].lifecycle !== 'ACTIVE') fail('NOT_ACTIVE', 'The question is not active.', 409);
    validateVersionInput(input, q[0].questionType);
    const max = await tx.query<{ n: number }>(`SELECT COALESCE(MAX("versionNo"),0)::int AS n FROM "ExamQuestionVersion" WHERE "questionId"=$1`, [questionId]);
    const no = max[0].n + 1, vid = newId(), now = iso(clock());
    await insertVersion(tx, vid, questionId, no, input, hashStem(input.stem), actor, now);
    await audit(tx, clock, actor, 'VERSION_CREATE', 'ExamQuestionVersion', vid, null, { questionId, versionNo: no });
    return { versionId: vid, versionNo: no };
  });
}

/** Edit an UNVERIFIED draft in place. VERIFIED versions are immutable (database trigger); the service rejects earlier with a clear message. */
export async function updateDraftVersion(db: SqlClient, actor: Actor, versionId: string, patch: Partial<VersionInput>, clock: Clock = systemClock): Promise<void> {
  needRole(actor);
  await db.transaction(async (tx) => {
    const r = await tx.query<any>(`SELECT v.*, q."questionType" FROM "ExamQuestionVersion" v JOIN "ExamQuestion" q ON q.id=v."questionId" WHERE v.id=$1 FOR UPDATE OF v`, [versionId]);
    if (!r.length) fail('NOT_FOUND', 'Version not found.', 404);
    const cur = r[0];
    if (cur.verificationStatus === 'VERIFIED') fail('IMMUTABLE', 'A VERIFIED version cannot be edited; create a new version.', 409);
    if (cur.publicationStatus === 'PUBLISHED') fail('IMMUTABLE', 'A published version cannot be edited.', 409);
    const merged: VersionInput = { stem: patch.stem ?? cur.stem, options: patch.options ?? cur.options, difficulty: patch.difficulty ?? cur.difficulty, marks: patch.marks ?? cur.marks, expectedMinutes: patch.expectedMinutes ?? cur.expectedMinutes, rubric: patch.rubric ?? cur.rubric };
    validateVersionInput(merged, cur.questionType);
    await tx.query(`UPDATE "ExamQuestionVersion" SET stem=$2, options=$3::jsonb, difficulty=$4, marks=$5, "expectedMinutes"=$6, rubric=$7::jsonb, "stemHash"=$8,
      "expectedConcepts"=COALESCE($9::jsonb,"expectedConcepts"), "workedSolution"=COALESCE($10::jsonb,"workedSolution") WHERE id=$1`,
      [versionId, merged.stem, merged.options === undefined || merged.options === null ? null : JSON.stringify(merged.options), merged.difficulty, merged.marks, merged.expectedMinutes, JSON.stringify(merged.rubric), hashStem(merged.stem),
        patch.expectedConcepts ? JSON.stringify(patch.expectedConcepts) : null, patch.workedSolution === undefined ? null : JSON.stringify(patch.workedSolution)]);
    await audit(tx, clock, actor, 'VERSION_EDIT_DRAFT', 'ExamQuestionVersion', versionId, { stem: cur.stem, marks: cur.marks }, { stem: merged.stem, marks: merged.marks });
  });
}

/** The outline decision belongs to the instructor/developer and is recorded with a reference; it is allowed on verified versions (not content). */
export async function setOutline(db: SqlClient, actor: Actor, versionId: string, status: OutlineStatus, ref: string | null, clock: Clock = systemClock): Promise<void> {
  needRole(actor);
  if (status === 'IN_OUTLINE' && !(ref && ref.trim())) fail('OUTLINE_REF_REQUIRED', 'IN_OUTLINE needs a syllabus reference (week/unit).');
  await db.transaction(async (tx) => {
    const r = await tx.query<any>(`SELECT "outlineStatus","outlineRef","publicationStatus" FROM "ExamQuestionVersion" WHERE id=$1 FOR UPDATE`, [versionId]);
    if (!r.length) fail('NOT_FOUND', 'Version not found.', 404);
    if (r[0].publicationStatus === 'PUBLISHED' && status !== 'IN_OUTLINE') fail('PUBLISHED', 'Unpublish the version before taking it out of the outline.', 409);
    await tx.query(`UPDATE "ExamQuestionVersion" SET "outlineStatus"=$2, "outlineRef"=$3 WHERE id=$1`, [versionId, status, ref]);
    await audit(tx, clock, actor, 'OUTLINE_SET', 'ExamQuestionVersion', versionId, { status: r[0].outlineStatus, ref: r[0].outlineRef }, { status, ref });
  });
}

export interface VerifyInput { outcome: 'APPROVED' | 'CHANGES_REQUESTED'; checklist: Checklist; note?: string; exceptionReason?: string }

export async function verifyVersion(db: SqlClient, actor: Actor, versionId: string, input: VerifyInput, policy: QuestionBankPolicy = loadQuestionBankPolicy(), clock: Clock = systemClock): Promise<{ verified: boolean; exceptionId: string | null }> {
  needRole(actor);
  return db.transaction(async (tx) => {
    const r = await tx.query<any>(`SELECT id,"authorId","verificationStatus" FROM "ExamQuestionVersion" WHERE id=$1 FOR UPDATE`, [versionId]);
    if (!r.length) fail('NOT_FOUND', 'Version not found.', 404);
    const v = r[0];
    if (v.verificationStatus === 'VERIFIED') fail('ALREADY_VERIFIED', 'This version is already verified.', 409);
    const now = iso(clock());
    const recordReview = async (exceptionId: string | null) => tx.query(`INSERT INTO "ExamQuestionVerification"(id,"versionId","reviewerId",outcome,checklist,note,"exceptionId",at) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8::timestamp)`,
      [newId(), versionId, actor.id, input.outcome, JSON.stringify(input.checklist), input.note ?? null, exceptionId, now]);
    if (input.outcome === 'CHANGES_REQUESTED') {
      if (!input.note || input.note.trim().length < 5) fail('NOTE_REQUIRED', 'Explain what must change.');
      await recordReview(null);
      await audit(tx, clock, actor, 'VERIFY_CHANGES_REQUESTED', 'ExamQuestionVersion', versionId, null, { note: input.note });
      return { verified: false, exceptionId: null };
    }
    const missing = CHECKLIST_KEYS.filter((k) => input.checklist?.[k] !== true);
    if (missing.length) fail('CHECKLIST_INCOMPLETE', `Every checklist item must be confirmed: ${missing.join(', ')}.`);
    if (v.authorId === actor.id) fail('SELF_REVIEW', 'The author cannot verify their own question. Another reviewer must verify it, or an Admin can approve a limited, audited exception (verifyWithException).', 403);
    const exceptionId: string | null = null;
    await recordReview(exceptionId);
    await tx.query(`UPDATE "ExamQuestionVersion" SET "verificationStatus"='VERIFIED', "verifiedById"=$2, "verifiedAt"=$3::timestamp, "verifiedUnderExceptionId"=$4 WHERE id=$1`, [versionId, actor.id, now, exceptionId]);
    await audit(tx, clock, actor, 'VERIFY_APPROVED', 'ExamQuestionVersion', versionId, { verificationStatus: 'UNVERIFIED' }, { verificationStatus: 'VERIFIED' });
    return { verified: true, exceptionId };
  });
}

export async function verifyWithException(db: SqlClient, verifier: Actor, approver: Actor, versionId: string, reason: string, checklist: Checklist, policy: QuestionBankPolicy = loadQuestionBankPolicy(), clock: Clock = systemClock): Promise<{ exceptionId: string }> {
  needRole(verifier);
  if (approver.role !== 'ADMIN') fail('FORBIDDEN', 'Only an Admin may approve the verifier exception.', 403);
  if (!policy.exceptionEnabled) fail('EXCEPTION_DISABLED', policy.production ? 'The verifier exception is disabled in production.' : 'The verifier exception is not enabled (VERIFIER_EXCEPTION_ENABLED).', 403);
  if ((reason ?? '').trim().length < 20) fail('EXCEPTION_REASON', 'The exception needs a reason of at least 20 characters.');
  const missing = CHECKLIST_KEYS.filter((k) => checklist?.[k] !== true);
  if (missing.length) fail('CHECKLIST_INCOMPLETE', `Every checklist item must be confirmed: ${missing.join(', ')}.`);
  return db.transaction(async (tx) => {
    const r = await tx.query<any>(`SELECT id,"authorId","verificationStatus" FROM "ExamQuestionVersion" WHERE id=$1 FOR UPDATE`, [versionId]);
    if (!r.length) fail('NOT_FOUND', 'Version not found.', 404);
    if (r[0].verificationStatus === 'VERIFIED') fail('ALREADY_VERIFIED', 'This version is already verified.', 409);
    if (approver.id === r[0].authorId) fail('EXCEPTION_APPROVER', 'The exception approver must be a different person than the author.', 403);
    const today = iso(clock()).slice(0, 10);
    const used = await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM "VerificationException" WHERE to_char("createdAt",'YYYY-MM-DD')=$1`, [today]);
    if (used[0].n >= policy.exceptionDailyCap) fail('EXCEPTION_CAP', `The daily exception cap (${policy.exceptionDailyCap}) is reached.`, 429);
    const exId = newId(), now = iso(clock());
    await tx.query(`INSERT INTO "VerificationException"(id,"versionId","authorId","approvedById",reason,"createdAt") VALUES ($1,$2,$3,$4,$5,$6::timestamp)`, [exId, versionId, r[0].authorId, approver.id, reason.trim(), now]);
    await tx.query(`INSERT INTO "ExamQuestionVerification"(id,"versionId","reviewerId",outcome,checklist,note,"exceptionId",at) VALUES ($1,$2,$3,'APPROVED',$4::jsonb,$5,$6,$7::timestamp)`, [newId(), versionId, verifier.id, JSON.stringify(checklist), 'verified under exception', exId, now]);
    await tx.query(`UPDATE "ExamQuestionVersion" SET "verificationStatus"='VERIFIED', "verifiedById"=$2, "verifiedAt"=$3::timestamp, "verifiedUnderExceptionId"=$4 WHERE id=$1`, [versionId, verifier.id, now, exId]);
    await audit(tx, clock, verifier, 'VERIFY_EXCEPTION', 'ExamQuestionVersion', versionId, { verificationStatus: 'UNVERIFIED' }, { verificationStatus: 'VERIFIED', exceptionId: exId, approverId: approver.id }, reason.trim());
    return { exceptionId: exId };
  });
}

export async function verifySolution(db: SqlClient, actor: Actor, versionId: string, clock: Clock = systemClock): Promise<void> {
  needRole(actor);
  await db.transaction(async (tx) => {
    const r = await tx.query<any>(`SELECT "solutionStatus","authorId" FROM "ExamQuestionVersion" WHERE id=$1 FOR UPDATE`, [versionId]);
    if (!r.length) fail('NOT_FOUND', 'Version not found.', 404);
    if (r[0].solutionStatus !== 'UNVERIFIED') fail('NO_SOLUTION', 'There is no unverified solution to verify.', 409);
    if (r[0].authorId === actor.id) fail('SELF_REVIEW', 'The author cannot verify their own solution.', 403);
    await tx.query(`UPDATE "ExamQuestionVersion" SET "solutionStatus"='VERIFIED', "solutionVerifiedById"=$2, "solutionVerifiedAt"=$3::timestamp WHERE id=$1`, [versionId, actor.id, iso(clock())]);
    await audit(tx, clock, actor, 'SOLUTION_VERIFIED', 'ExamQuestionVersion', versionId, { solutionStatus: 'UNVERIFIED' }, { solutionStatus: 'VERIFIED' });
  });
}

export async function publishVersion(db: SqlClient, actor: Actor, versionId: string, clock: Clock = systemClock): Promise<void> {
  needRole(actor);
  await db.transaction(async (tx) => {
    const r = await tx.query<any>(`SELECT v.id, v."questionId", v."verificationStatus", v."outlineStatus", v."publicationStatus", q.lifecycle, q."currentPublishedVersionId" FROM "ExamQuestionVersion" v JOIN "ExamQuestion" q ON q.id=v."questionId" WHERE v.id=$1 FOR UPDATE OF v, q`, [versionId]);
    if (!r.length) fail('NOT_FOUND', 'Version not found.', 404);
    const v = r[0];
    if (v.lifecycle !== 'ACTIVE') fail('NOT_ACTIVE', 'The question is not active.', 409);
    if (v.verificationStatus !== 'VERIFIED') fail('NOT_VERIFIED', 'Only a VERIFIED version can be published.', 409);
    if (v.outlineStatus !== 'IN_OUTLINE') fail('NOT_IN_OUTLINE', 'Only a version confirmed IN_OUTLINE can be published.', 409);
    if (v.publicationStatus === 'PUBLISHED') return;
    const now = iso(clock());
    if (v.currentPublishedVersionId && v.currentPublishedVersionId !== versionId) {
      await tx.query(`UPDATE "ExamQuestionVersion" SET "publicationStatus"='DRAFT', "publishedById"=NULL, "publishedAt"=NULL WHERE id=$1`, [v.currentPublishedVersionId]);
      await audit(tx, clock, actor, 'VERSION_SUPERSEDED', 'ExamQuestionVersion', v.currentPublishedVersionId, { publicationStatus: 'PUBLISHED' }, { publicationStatus: 'DRAFT' }, `replaced by ${versionId}`);
    }
    await tx.query(`UPDATE "ExamQuestionVersion" SET "publicationStatus"='PUBLISHED', "publishedById"=$2, "publishedAt"=$3::timestamp WHERE id=$1`, [versionId, actor.id, now]);
    await tx.query(`UPDATE "ExamQuestion" SET "currentPublishedVersionId"=$2 WHERE id=$1`, [v.questionId, versionId]);
    await audit(tx, clock, actor, 'PUBLISH', 'ExamQuestionVersion', versionId, { publicationStatus: 'DRAFT' }, { publicationStatus: 'PUBLISHED' });
  });
}

export async function unpublishVersion(db: SqlClient, actor: Actor, versionId: string, reason: string, clock: Clock = systemClock): Promise<void> {
  needRole(actor);
  if ((reason ?? '').trim().length < 5) fail('REASON_REQUIRED', 'A reason is required.');
  await db.transaction(async (tx) => {
    const r = await tx.query<any>(`SELECT "questionId","publicationStatus" FROM "ExamQuestionVersion" WHERE id=$1 FOR UPDATE`, [versionId]);
    if (!r.length) fail('NOT_FOUND', 'Version not found.', 404);
    if (r[0].publicationStatus !== 'PUBLISHED') return;
    await tx.query(`UPDATE "ExamQuestionVersion" SET "publicationStatus"='DRAFT', "publishedById"=NULL, "publishedAt"=NULL WHERE id=$1`, [versionId]);
    await tx.query(`UPDATE "ExamQuestion" SET "currentPublishedVersionId"=NULL WHERE id=$1 AND "currentPublishedVersionId"=$2`, [r[0].questionId, versionId]);
    await audit(tx, clock, actor, 'UNPUBLISH', 'ExamQuestionVersion', versionId, { publicationStatus: 'PUBLISHED' }, { publicationStatus: 'DRAFT' }, reason.trim());
  });
}

export async function archiveQuestion(db: SqlClient, actor: Actor, questionId: string, reason: string, clock: Clock = systemClock): Promise<void> {
  needRole(actor);
  if ((reason ?? '').trim().length < 5) fail('REASON_REQUIRED', 'A reason is required.');
  await db.transaction(async (tx) => {
    const r = await tx.query<any>(`SELECT lifecycle,"currentPublishedVersionId" FROM "ExamQuestion" WHERE id=$1 FOR UPDATE`, [questionId]);
    if (!r.length) fail('NOT_FOUND', 'Question not found.', 404);
    if (r[0].currentPublishedVersionId) await tx.query(`UPDATE "ExamQuestionVersion" SET "publicationStatus"='DRAFT', "publishedById"=NULL, "publishedAt"=NULL WHERE id=$1`, [r[0].currentPublishedVersionId]);
    await tx.query(`UPDATE "ExamQuestion" SET lifecycle='ARCHIVED', "currentPublishedVersionId"=NULL, "archivedAt"=$2::timestamp, "archivedById"=$3 WHERE id=$1`, [questionId, iso(clock()), actor.id]);
    await audit(tx, clock, actor, 'ARCHIVE', 'ExamQuestion', questionId, { lifecycle: r[0].lifecycle }, { lifecycle: 'ARCHIVED' }, reason.trim());
  });
}

export interface CoverageRow { topicId: string; questionType: string; published: number; verifiedNotPublished: number; unverified: number }
/** Per topic and type: how many questions are usable (VERIFIED+PUBLISHED), verified-only, and still unverified. This is the readiness gate input. */
export async function coverage(db: SqlClient, courseId: string): Promise<CoverageRow[]> {
  return db.query<CoverageRow>(`
    SELECT q."topicId", q."questionType",
      count(*) FILTER (WHERE v."publicationStatus"='PUBLISHED' AND v."verificationStatus"='VERIFIED' AND q.lifecycle='ACTIVE')::int AS published,
      count(*) FILTER (WHERE v."verificationStatus"='VERIFIED' AND v."publicationStatus"<>'PUBLISHED' AND q.lifecycle='ACTIVE')::int AS "verifiedNotPublished",
      count(*) FILTER (WHERE v."verificationStatus"='UNVERIFIED' AND q.lifecycle='ACTIVE')::int AS unverified
    FROM "ExamQuestion" q JOIN "ExamQuestionVersion" v ON v.id = COALESCE(q."currentPublishedVersionId", (SELECT id FROM "ExamQuestionVersion" WHERE "questionId"=q.id ORDER BY "versionNo" DESC LIMIT 1))
    WHERE q."courseId"=$1 GROUP BY q."topicId", q."questionType" ORDER BY 1,2`, [courseId]);
}

export interface ListFilter { courseId: string; topicId?: string; questionType?: string; verification?: 'VERIFIED' | 'UNVERIFIED'; publication?: 'PUBLISHED' | 'DRAFT'; limit?: number; offset?: number }
/** Latest version of each question with its status flags (for the Developer Panel list). Stems are returned; rubrics only via getVersion. */
export async function listQuestions(db: SqlClient, f: ListFilter) {
  const p: unknown[] = [f.courseId]; const w = ['q."courseId"=$1'];
  if (f.topicId) { p.push(f.topicId); w.push(`q."topicId"=$${p.length}`); }
  if (f.questionType) { p.push(f.questionType); w.push(`q."questionType"=$${p.length}`); }
  if (f.verification) { p.push(f.verification); w.push(`v."verificationStatus"=$${p.length}`); }
  if (f.publication) { p.push(f.publication); w.push(`v."publicationStatus"=$${p.length}`); }
  p.push(Math.min(200, Math.max(1, f.limit ?? 50)), Math.max(0, f.offset ?? 0));
  return db.query(`SELECT q.id AS "questionId", q."topicId", q."questionType", q.lifecycle, v.id AS "versionId", v."versionNo", v.difficulty, v.marks, v."expectedMinutes", q.subtopic, left(v.stem, 160) AS stem, v."verificationStatus", v."publicationStatus", v."outlineStatus", v."solutionStatus", v."authorId"
    FROM "ExamQuestion" q JOIN "ExamQuestionVersion" v ON v.id = (SELECT id FROM "ExamQuestionVersion" WHERE "questionId"=q.id ORDER BY "versionNo" DESC LIMIT 1)
    WHERE ${w.join(' AND ')} ORDER BY q."topicId", q."questionType", v."versionNo" DESC, q.id LIMIT $${p.length - 1} OFFSET $${p.length}`, p);
}
export async function getVersion(db: SqlClient, versionId: string) {
  const r = await db.query<any>(`SELECT v.*, q."courseId", q."topicId", q."questionType", q.lifecycle FROM "ExamQuestionVersion" v JOIN "ExamQuestion" q ON q.id=v."questionId" WHERE v.id=$1`, [versionId]);
  if (!r.length) fail('NOT_FOUND', 'Version not found.', 404);
  return r[0];
}

/**
 * Every review decision on ONE version, oldest first (read-only): who reviewed (the account's name when it is a real account), the outcome
 * (APPROVED or CHANGES_REQUESTED), the note (the reason for a change request), the checklist and any audited exception. Also the author,
 * because the author can never verify their own version.
 */
export async function reviewHistory(db: SqlClient, versionId: string) {
  const v = await db.query<any>(`SELECT v.id, v."authorId", au.name AS "authorName", v."verificationStatus", v."publicationStatus", v."outlineStatus", v."outlineRef" FROM "ExamQuestionVersion" v LEFT JOIN "User" au ON au.id=v."authorId" WHERE v.id=$1`, [versionId]);
  if (!v.length) fail('NOT_FOUND', 'Version not found.', 404);
  const reviews = await db.query<any>(`SELECT r.outcome, r.note, r.checklist, r."exceptionId", r."reviewerId", u.name AS "reviewerName", ${tsOut('r.at', 'at')}
    FROM "ExamQuestionVerification" r LEFT JOIN "User" u ON u.id=r."reviewerId" WHERE r."versionId"=$1 ORDER BY r.at, r.id`, [versionId]);
  return { versionId, authorId: v[0].authorId, authorName: v[0].authorName ?? null, verificationStatus: v[0].verificationStatus, publicationStatus: v[0].publicationStatus, outlineStatus: v[0].outlineStatus, outlineRef: v[0].outlineRef ?? null, reviews };
}

export async function listVersions(db: SqlClient, questionId: string) {
  return db.query(`SELECT id,"versionNo",difficulty,marks,"verificationStatus","publicationStatus","outlineStatus","solutionStatus","authorId","verifiedById", ${tsOut('"createdAt"')} FROM "ExamQuestionVersion" WHERE "questionId"=$1 ORDER BY "versionNo"`, [questionId]);
}
