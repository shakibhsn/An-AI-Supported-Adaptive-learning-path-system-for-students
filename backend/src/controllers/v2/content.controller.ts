import { Response } from 'express';
import { classifyComplexity, complexityThresholds } from '../../services/examConfig.service';
import { V2Request } from '../../middleware/v2.middleware';
import { ServiceError } from '../../services/v2/sql';
import { db, gradingConfig } from '../../services/v2/runtime';
import * as qb from '../../services/v2/questionBank.service';
import * as ce from '../../services/v2/courseExam.service';
import * as ts from '../../services/v2/testingExam.service';
import * as ta from '../../services/v2/testingAssessment.service';
import { budgetDay, dailyTokenState, listReviewQueue, queueStats, requeueJob, reviewJob } from '../../services/v2/gradingWorker.service';
import { validateRules } from '../../services/v2/courseExamConfig';
import { getRole } from '../../services/userRole.service';
import * as adm from '../../services/v2/testingAdmin.service';
import { h } from './courseExam.controller';

const actor = (req: V2Request): qb.Actor => { if (!req.user || !req.role || req.role === 'STUDENT') throw new ServiceError('FORBIDDEN', 'Forbidden', 403); return { id: req.user.userId, role: req.role }; };
const body = (req: V2Request): Record<string, any> => (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {});
async function courseId(code: string): Promise<string> {
  const r = await db.query<{ id: string }>(`SELECT id FROM "Course" WHERE upper(code)=upper($1)`, [String(code).slice(0, 40)]);
  if (!r.length) throw new ServiceError('NOT_FOUND', 'Course not found.', 404);
  return r[0].id;
}
const versionFields = (b: Record<string, any>): qb.VersionInput => ({ stem: b.stem, options: b.options, difficulty: b.difficulty, marks: b.marks, expectedMinutes: b.expectedMinutes, rubric: b.rubric, expectedConcepts: b.expectedConcepts, workedSolution: b.workedSolution, outlineStatus: b.outlineStatus, outlineRef: b.outlineRef });

// ---------------------------------------------------------------- question bank
export const createQuestion = h(async (req, res) => {
  const b = body(req); const cid = await courseId(b.courseCode);
  const r = await qb.createQuestion(db, actor(req), { ...versionFields(b), courseId: cid, topicId: String(b.topicId), subtopic: b.subtopic ?? null, questionType: b.questionType });
  res.status(201).json(r);
});
export const createVersion = h(async (req, res) => res.status(201).json(await qb.createVersion(db, actor(req), req.params.questionId, versionFields(body(req)))));
export const updateDraft = h(async (req, res) => { await qb.updateDraftVersion(db, actor(req), req.params.versionId, versionFields(body(req))); res.json({ ok: true }); });
export const verify = h(async (req, res) => { const b = body(req); res.json(await qb.verifyVersion(db, actor(req), req.params.versionId, { outcome: b.outcome, checklist: b.checklist, note: b.note })); });
/** ADMIN only. The Admin is the approver; the verifier of record is the version's author. Disabled in production and unless VERIFIER_EXCEPTION_ENABLED=true. */
export const verifyException = h(async (req, res) => {
  const admin = actor(req); const b = body(req);
  const v = await qb.getVersion(db, req.params.versionId);
  const authorRole = await getRole(v.authorId);
  if (authorRole === 'STUDENT') throw new ServiceError('FORBIDDEN', 'The author must be a Developer or Admin.', 403);
  res.json(await qb.verifyWithException(db, { id: v.authorId, role: authorRole }, admin, req.params.versionId, b.reason, b.checklist));
});
export const verifySolution = h(async (req, res) => { await qb.verifySolution(db, actor(req), req.params.versionId); res.json({ ok: true }); });
export const setOutline = h(async (req, res) => { const b = body(req); await qb.setOutline(db, actor(req), req.params.versionId, b.status, b.ref ?? null); res.json({ ok: true }); });
export const publish = h(async (req, res) => { await qb.publishVersion(db, actor(req), req.params.versionId); res.json({ ok: true }); });
export const unpublish = h(async (req, res) => { await qb.unpublishVersion(db, actor(req), req.params.versionId, body(req).reason); res.json({ ok: true }); });
export const archive = h(async (req, res) => { await qb.archiveQuestion(db, actor(req), req.params.questionId, body(req).reason); res.json({ ok: true }); });
export const listQuestions = h(async (req, res) => {
  const q = req.query as Record<string, string>;
  const withCx = (rows: any[]) => rows.map((r) => ({ ...r, complexity: classifyComplexity(r.expectedMinutes) }));
  res.json({ questions: withCx(await qb.listQuestions(db, { courseId: await courseId(q.course), topicId: q.topicId, questionType: q.type, verification: q.verification as any, publication: q.publication as any, limit: Number(q.limit) || 50, offset: Number(q.offset) || 0 })) });
});
export const getVersion = h(async (req, res) => { const v: any = await qb.getVersion(db, req.params.versionId); res.json({ ...v, complexity: classifyComplexity(v.expectedMinutes), complexityThresholds: complexityThresholds() }); });
export const versions = h(async (req, res) => res.json({ versions: await qb.listVersions(db, req.params.questionId) }));
// GET /api/dev/question-bank/versions/:versionId/reviews  (read-only review history: reviewer, outcome, reason, checklist, exception)
export const reviewHistory = h(async (req, res) => res.json(await qb.reviewHistory(db, req.params.versionId)));
export const coverage = h(async (req, res) => {
  const cid = await courseId(String(req.query.course));
  const rows = await qb.coverage(db, cid); const { rules } = await ce.getRules(db, cid);
  const need = (t: string) => Math.ceil((rules.structure.sections.find((s) => s.type === t)?.count ?? 0) * rules.minPoolDepth);
  const total = (t: string) => rows.filter((r) => r.questionType === t).reduce((s, r) => s + r.published, 0);
  res.json({ rows, gate: { problemSolvingPublished: total('PROBLEM_SOLVING'), problemSolvingNeeded: need('PROBLEM_SOLVING'), shortAnswerPublished: total('SHORT_ANSWER'), shortAnswerNeeded: need('SHORT_ANSWER'), contentReady: total('PROBLEM_SOLVING') >= need('PROBLEM_SOLVING') && total('SHORT_ANSWER') >= need('SHORT_ANSWER') } });
});

// ---------------------------------------------------------------- course exam configuration
export const getConfig = h(async (req, res) => {
  const cid = await courseId(req.params.courseCode); const r = await ce.getRules(db, cid);
  const topics = await db.query(`SELECT "topicId" FROM "CourseExamTopic" WHERE "courseId"=$1 ORDER BY "sortOrder"`, [cid]);
  res.json({ configured: r.exists, rules: r.rules, report: validateRules(r.rules), topics: topics.map((t: any) => t.topicId) });
});
export const putConfig = h(async (req, res) => { const out = await ce.saveRules(db, actor(req), await courseId(req.params.courseCode), body(req)); res.json({ ok: true, ...out }); });
/** Developer practice run (isDevTest): route is behind requireContentRole; the service checks the role again. Never counted, never an official attempt. */
export const practice = h(async (req, res) => {
  const a = actor(req);
  const r = await ce.startPractice(db, a.id, await courseId(req.params.courseCode), true);
  res.setHeader('Cache-Control', 'no-store');
  res.status(r.resumed ? 200 : 201).json({ attemptId: r.attemptId, resumed: r.resumed, ...(await ce.getAttemptView(db, a.id, r.attemptId)) });
});
export const putTopics =h(async (req, res) => { const t = body(req).topicIds; if (!Array.isArray(t)) throw new ServiceError('INVALID_BODY', 'topicIds must be a list.'); await ce.setCourseTopics(db, actor(req), await courseId(req.params.courseCode), t.map(String)); res.json({ ok: true }); });

// ---------------------------------------------------------------- grading queue + review
export const gradingStats = h(async (_req, res) => {
  const c = gradingConfig(); const ds = await dailyTokenState(db, c);
  const calls = Number((await db.query<{ n: number }>(`SELECT count(*)::int n FROM "GradingEvent" WHERE event='CALL' AND to_char(at,'YYYY-MM-DD')=$1`, [budgetDay(new Date())]))[0].n);
  res.json({ ...(await queueStats(db)), budgets: { rpm: c.rpmBudget, tpm: c.tpmBudget, dailyRequests: c.dailyRequestBudget, dailyTokens: c.dailyTokenBudget, workerConcurrency: c.workerConcurrency, enabled: c.enabled },
    today: { day: budgetDay(new Date()), calls, tokensUsed: ds.used, tokensRemaining: ds.remaining, tokenBudgetUsedUp: ds.exhausted, resetsAt: ds.resetsAt } });
});
export const gradingQueue = h(async (req, res) => res.json({ jobs: await listReviewQueue(db, Number((req.query as any).limit) || 50) }));
export const gradingReview = h(async (req, res) => { const b = body(req); await reviewJob(db, actor(req), req.params.jobId, b.awardedMarks, b.note); res.json({ ok: true }); });
export const gradingRequeue = h(async (req, res) => { await requeueJob(db, actor(req), req.params.jobId); res.json({ ok: true }); });

// ---------------------------------------------------------------- audit trail (read-only)
export const audit = h(async (req, res) => {
  const q = req.query as Record<string, string>;
  const p: unknown[] = []; const w: string[] = [];
  if (q.entityType) { p.push(String(q.entityType).slice(0, 60)); w.push(`"entityType"=$${p.length}`); }
  if (q.entityId) { p.push(String(q.entityId).slice(0, 80)); w.push(`"entityId"=$${p.length}`); }
  if (q.action) { p.push(String(q.action).slice(0, 60)); w.push(`action=$${p.length}`); }
  p.push(Math.min(200, Math.max(1, Number(q.limit) || 50)));
  res.json({ entries: await db.query(`SELECT id, to_char(at,'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, "actorId", "actorRole", action, "entityType", "entityId", reason FROM "AuditLog" ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY at DESC, id DESC LIMIT $${p.length}`, p) });
});

// ---------------------------------------------------------------- student directory, batch grants and monitor (Developer only; built on the existing testing grants)
const strs = (v: unknown, max = 200): string[] => (Array.isArray(v) ? v.map((x) => String(x).slice(0, 80)).slice(0, max) : []);
export const studentsSearch = h(async (req, res) => { const q = req.query as Record<string, string>; res.setHeader('Cache-Control', 'no-store'); res.json(await adm.searchStudents(db, actor(req), { q: q.q, limit: Number(q.limit), offset: Number(q.offset) })); });
export const batchGrant = h(async (req, res) => {
  const b = body(req); const cid = await courseId(b.courseCode);
  const expiresAt = b.expiresAt ? new Date(b.expiresAt) : b.durationHours ? new Date(Date.now() + Number(b.durationHours) * 3600_000) : new Date(NaN);
  if (!Array.isArray(b.students)) throw new ServiceError('INVALID_BODY', 'students must be a list.');
  const students = b.students.slice(0, adm.MAX_BATCH_STUDENTS + 1).map((s: any) => ({ userId: String(s?.userId ?? '').slice(0, 80), expectedEmail: s?.expectedEmail == null ? null : String(s.expectedEmail).slice(0, 200), expectedStudentId: s?.expectedStudentId === undefined ? undefined : (s.expectedStudentId === null ? null : String(s.expectedStudentId).slice(0, 80)) }));
  const items: adm.BatchItem[] = (Array.isArray(b.items) ? b.items : []).slice(0, 10).map((it: any) => it?.type === 'TOPIC_FINAL' ? { type: 'TOPIC_FINAL' as const, topicIds: strs(it?.topicIds) } : it?.type === 'COURSE_EXAM'
    ? { type: 'COURSE_EXAM' as const, unverifiedPolicy: it.unverifiedPolicy === 'LISTED_ONLY' ? 'LISTED_ONLY' as const : 'NONE' as const, questionVersionIds: strs(it.questionVersionIds, 50) }
    : { type: 'TOPIC_ASSESSMENT' as const, topicIds: strs(it?.topicIds), difficulties: strs(it?.difficulties, 3) as adm.Level[] });
  const r = await adm.batchGrant(db, actor(req), { students, courseId: cid, items, reason: String(b.reason ?? ''), expiresAt, maxSessions: b.maxSessions === undefined ? undefined : Number(b.maxSessions), allowAnother: b.allowAnother === true });
  res.json(r);
});
export const testingMonitor = h(async (req, res) => {
  const q = req.query as Record<string, string>; const cid = q.course ? await courseId(q.course) : undefined;
  res.setHeader('Cache-Control', 'no-store');
  res.json(await adm.monitorGrants(db, actor(req), { courseId: cid, studentUserId: q.studentId, studentQuery: q.student, state: q.state, difficulty: q.level, scopeType: q.scope, limit: Number(q.limit), offset: Number(q.offset) }));
});
export const studentTestingHistory = h(async (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json(await adm.studentTestingHistory(db, actor(req), req.params.userId)); });

// ---------------------------------------------------------------- testing overrides
export const grant = h(async (req, res) => {
  const b = body(req); const exp = new Date(b.expiresAt); if (Number.isNaN(exp.getTime())) throw new ServiceError('INVALID_EXPIRY', 'expiresAt must be a valid date.');
  let studentId = b.studentId ? String(b.studentId) : '';
  if (!studentId && b.studentEmail) {
    const u = await db.query<{ id: string }>(`SELECT id FROM "User" WHERE lower(email)=lower($1)`, [String(b.studentEmail).slice(0, 200)]);
    if (!u.length) throw new ServiceError('NOT_FOUND', 'No student with that email.', 404);
    studentId = u[0].id;
  }
  res.status(201).json(await ts.grantOverride(db, actor(req), { studentId, courseId: await courseId(b.courseCode), scopeType: b.scopeType, topicId: b.topicId ?? null, difficulty: b.difficulty ?? null, reason: b.reason, expiresAt: exp, maxSessions: b.maxSessions, unverifiedPolicy: b.unverifiedPolicy, questionVersionIds: b.questionVersionIds }));
});
export const overrideHistory = h(async (req, res) => res.json(await ta.overrideHistory(db, req.params.overrideId)));
export const revoke = h(async (req, res) => res.json(await ts.revokeOverride(db, actor(req), req.params.overrideId, body(req).reason)));
export const extend = h(async (req, res) => { const b = body(req); res.json(await ts.extendOverride(db, actor(req), req.params.overrideId, new Date(String(b.expiresAt ?? '')), b.reason)); });
export const listOverrides = h(async (req, res) => {
  const sid = (req.query as any).studentId;
  res.json({ overrides: await db.query(`SELECT o.id, o."studentId", c.code AS "courseCode", o."scopeType", o."topicId", tp.name AS "topicName", o.difficulty, o."maxSessions", o."sessionsUsed", o."unverifiedPolicy", o.status, o.reason, to_char(o."expiresAt",'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "expiresAt", (SELECT count(*)::int FROM "TestingOverrideQuestion" q WHERE q."overrideId"=o.id) AS "listedQuestions"
    FROM "TestingOverride" o JOIN "Course" c ON c.id=o."courseId" LEFT JOIN "Topic" tp ON tp.id=o."topicId" WHERE ($1::text IS NULL OR o."studentId"=$1) ORDER BY o."createdAt" DESC LIMIT 100`, [sid ? String(sid) : null]) });
});
void (null as unknown as Response);
