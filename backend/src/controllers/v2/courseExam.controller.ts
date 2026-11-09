import { NextFunction, Response } from 'express';
import { V2Request } from '../../middleware/v2.middleware';
import { ServiceError } from '../../services/v2/sql';
import { db, gradingConfig } from '../../services/v2/runtime';
import * as ce from '../../services/v2/courseExam.service';
import * as ts from '../../services/v2/testingExam.service';
import * as ta from '../../services/v2/testingAssessment.service';
import { startTestingFinal } from '../../services/testingFinal.service';
import { attemptProgress, dailyTokenState } from '../../services/v2/gradingWorker.service';
import { getRole, isPrivileged } from '../../services/userRole.service';

/** Wraps a handler: ServiceError -> { code, error } with its status; anything else reaches the shared error handler (no internals leak). */
export const h = (fn: (req: V2Request, res: Response) => Promise<unknown>) => (req: V2Request, res: Response, next: NextFunction) =>
  fn(req, res).catch((e) => (e instanceof ServiceError ? res.status(e.status).json({ code: e.code, error: e.message }) : next(e)));

const uid = (req: V2Request): string => { if (!req.user) throw new ServiceError('UNAUTHORIZED', 'Unauthorized', 401); return req.user.userId; };
const noStore = (res: Response) => res.setHeader('Cache-Control', 'no-store');

async function courseId(code: string): Promise<string> {
  const r = await db.query<{ id: string }>(`SELECT id FROM "Course" WHERE upper(code)=upper($1)`, [String(code).slice(0, 40)]);
  if (!r.length) throw new ServiceError('NOT_FOUND', 'Course not found.', 404);
  return r[0].id;
}
const answersFrom = (body: any): Record<string, string> => {
  const a = body?.answers;
  if (!a || typeof a !== 'object' || Array.isArray(a) || Object.keys(a).length > 100) throw new ServiceError('INVALID_BODY', 'answers must be an object of up to 100 entries.');
  return a;
};
const revFrom = (body: any): number => { if (!Number.isInteger(body?.rev) || body.rev < 0) throw new ServiceError('INVALID_BODY', 'rev must be a non-negative integer.'); return body.rev; };

// ------------------------------------------------------------------ official course exam
/** `canManage` is a DISPLAY HINT for the Developer tools (read from the database); every content call is authorised again by the server. */
export const state = h(async (req, res) => {
  noStore(res);
  const [s, role] = await Promise.all([ce.getState(db, uid(req), await courseId(req.params.courseCode)), getRole(uid(req))]);
  const practiceOpenAttemptId = isPrivileged(role)
    ? ((await db.query<{ id: string }>(`SELECT id FROM "CourseExamAttempt" WHERE "userId"=$1 AND "courseId"=$2 AND "isDevTest"=true AND status='in_progress' AND "deadlineAt" > now() AT TIME ZONE 'UTC' ORDER BY "startedAt" DESC LIMIT 1`, [uid(req), s.courseId]))[0]?.id ?? null)
    : undefined;
  res.json({ ...s, canManage: isPrivileged(role), managerRole: isPrivileged(role) ? role : null, ...(practiceOpenAttemptId !== undefined ? { practiceOpenAttemptId } : {}) });
});
export const start = h(async (req, res) => { const r = await ce.startAttempt(db, uid(req), await courseId(req.params.courseCode)); noStore(res); res.status(201).json({ attemptId: r.attemptId, ...(await ce.getAttemptView(db, uid(req), r.attemptId)) }); });
export const getAttempt = h(async (req, res) => { noStore(res); res.json(await ce.getAttemptView(db, uid(req), req.params.attemptId)); });
export const saveAnswers = h(async (req, res) => {
  const r = await ce.saveAnswers(db, uid(req), req.params.attemptId, answersFrom(req.body), revFrom(req.body), gradingConfig());
  if (r.ok) return res.json({ ok: true, rev: r.rev });
  if (r.reason === 'WARNING_PENDING') return res.status(409).json({ code: r.reason, error: 'Please answer the confirmation first.' });
  return res.status(r.reason === 'CONFLICT' ? 409 : 410).json({ code: r.reason, error: r.reason === 'CONFLICT' ? 'Your answers changed elsewhere. Reload the saved version.' : r.reason === 'DEADLINE_PASSED' ? 'Time is up; your saved answers were submitted.' : 'This attempt is no longer in progress.', ...(r.reason === 'CONFLICT' ? { rev: r.rev, savedAnswers: r.savedAnswers } : {}) });
});
const tabReply = (res: any, r: { submitted: boolean; tab: unknown }) => res.json({ ok: true, submitted: r.submitted, tab: r.tab, ...(r.submitted ? { status: 'grading' } : {}) });
export const visibility = h(async (req, res) => tabReply(res, await ce.recordVisibility(db, uid(req), req.params.attemptId, req.body?.state, req.body?.eventId, gradingConfig())));
export const tabWarning = h(async (req, res) => tabReply(res, await ce.answerWarning(db, uid(req), req.params.attemptId, req.body?.choice, gradingConfig())));
export const visibilityTesting = h(async (req, res) => tabReply(res, await ts.recordTestingVisibility(db, uid(req), req.params.attemptId, req.body?.state, req.body?.eventId, gradingConfig())));
export const tabWarningTesting = h(async (req, res) => tabReply(res, await ts.answerTestingWarning(db, uid(req), req.params.attemptId, req.body?.choice, gradingConfig())));
export const submit = h(async (req, res) => { const r = await ce.submitAttempt(db, uid(req), req.params.attemptId, gradingConfig()); res.status(202).json({ status: r.status, message: 'Submitted. Your written answers are being graded; this page will update.' }); });
export const status = h(async (req, res) => {
  const v = await ce.getAttemptView(db, uid(req), req.params.attemptId);
  const p = await attemptProgress(db, 'COURSE', req.params.attemptId);
  const cfg = gradingConfig(), perMin = Math.max(1, Math.min(cfg.rpmBudget, cfg.tpmBudget / cfg.estTokensPerCall));
  const ds = await dailyTokenState(db, cfg), limited = ds.exhausted && p.pending > 0;
  noStore(res);
  res.json({ status: v.status, total: p.total, graded: p.done, waitingForReview: p.needsReview, pending: p.pending, etaMinutes: limited ? null : v.status === 'grading' ? Math.ceil(p.pending / perMin) : 0, dailyLimitReached: limited, resumesAt: limited ? ds.resetsAt : null, provisional: v.status !== 'completed' });
});
export const result = h(async (req, res) => { noStore(res); res.json(await ce.getResult(db, uid(req), req.params.attemptId)); });
export const review = h(async (req, res) => { noStore(res); res.json({ questions: await ce.getReview(db, uid(req), req.params.attemptId) }); });

// ------------------------------------------------------------------ testing sessions (separate tables, separate URL namespace)
export const mySessions = h(async (req, res) => {
  noStore(res);
  const live = `(o.status='ACTIVE' AND o."expiresAt" > (now() at time zone 'utc') AND o."sessionsUsed" < o."maxSessions")`;
  const openFinal = `(SELECT id FROM "ExamAttempt" WHERE "userId"=o."studentId" AND "isDevTest"=true AND status='in_progress' AND "configSnapshot"->>'testingOverrideId'=o.id LIMIT 1)`;
  const openExam = `(SELECT id FROM "TestingExamAttempt" WHERE "overrideId"=o.id AND status='in_progress' LIMIT 1)`, openAsm = `(SELECT id FROM "TestingAssessmentAttempt" WHERE "overrideId"=o.id AND status='in_progress' LIMIT 1)`;
  // listed while it can start a new attempt OR while an attempt already started can still be resumed (revocation never cuts off a started attempt)
  res.json({ sessions: await db.query(`SELECT o.id AS "overrideId", c.code AS "courseCode", o."scopeType", o."topicId", t.name AS "topicName", o.difficulty, o."maxSessions", o."sessionsUsed", o.status, to_char(o."expiresAt",'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "expiresAt", 'TESTING_SESSION' AS label,
    ${live} AS "canStart", COALESCE(${openExam}, ${openAsm}, ${openFinal}) AS "openAttemptId", CASE WHEN ${openExam} IS NOT NULL THEN 'COURSE_EXAM' WHEN ${openAsm} IS NOT NULL THEN 'TOPIC_ASSESSMENT' WHEN ${openFinal} IS NOT NULL THEN 'TOPIC_FINAL' END AS "openAttemptKind"
    FROM "TestingOverride" o JOIN "Course" c ON c.id=o."courseId" LEFT JOIN "Topic" t ON t.id=o."topicId"
    WHERE o."studentId"=$1 AND (${live} OR ${openExam} IS NOT NULL OR ${openAsm} IS NOT NULL OR ${openFinal} IS NOT NULL) ORDER BY o."createdAt" DESC`, [uid(req)]) });
});
// ---- Topic Final Test testing sessions (scope TOPIC_FINAL): an isolated isDevTest attempt of the topic exam engine for the grant's own topic
export const startTestingFinalTest = h(async (req, res) => { const r = await startTestingFinal(db, uid(req), req.params.overrideId); res.status(r.resumed ? 200 : 201).json(r); });
// ---- Easy / Medium / Hard testing sessions (TestingAssessmentAttempt; never official data)
export const startTestingAssess = h(async (req, res) => { const r = await ta.startTestingAssessment(db, uid(req), req.params.overrideId); res.status(r.resumed ? 200 : 201).json(r); });
export const getTestingAssess = h(async (req, res) => { noStore(res); res.json(await ta.getTestingAssessment(db, uid(req), req.params.attemptId)); });
export const submitTestingAssess = h(async (req, res) => { res.json(await ta.submitTestingAssessment(db, uid(req), req.params.attemptId, req.body?.answers)); });
export const resultTestingAssess = h(async (req, res) => { noStore(res); res.json(await ta.testingResult(db, uid(req), req.params.attemptId)); });
export const startTesting = h(async (req, res) => { const r = await ts.startTestingAttempt(db, uid(req), req.params.overrideId); res.status(201).json({ attemptId: r.attemptId, ...(await ts.getTestingAttemptView(db, uid(req), r.attemptId)) }); });
export const getTesting = h(async (req, res) => { noStore(res); res.json(await ts.getTestingAttemptView(db, uid(req), req.params.attemptId)); });
export const saveTesting = h(async (req, res) => {
  const r = await ts.saveTestingAnswers(db, uid(req), req.params.attemptId, answersFrom(req.body), revFrom(req.body), gradingConfig());
  if (r.ok) return res.json({ ok: true, rev: r.rev });
  if (r.reason === 'WARNING_PENDING') return res.status(409).json({ code: r.reason, error: 'Please answer the confirmation first.' });
  return res.status(r.reason === 'CONFLICT' ? 409 : 410).json({ code: r.reason, error: 'The testing attempt could not be saved.' });
});
export const submitTesting = h(async (req, res) => { const r = await ts.submitTestingAttempt(db, uid(req), req.params.attemptId, gradingConfig()); res.status(202).json({ status: r.status, label: 'TESTING_SESSION' }); });
export const statusTesting = h(async (req, res) => {
  const v = await ts.getTestingAttemptView(db, uid(req), req.params.attemptId); const p = await attemptProgress(db, 'TESTING', req.params.attemptId);
  const ds = await dailyTokenState(db, gradingConfig()), limited = ds.exhausted && p.pending > 0;
  noStore(res); res.json({ label: 'TESTING_SESSION', status: v.status, total: p.total, graded: p.done, waitingForReview: p.needsReview, pending: p.pending, dailyLimitReached: limited, resumesAt: limited ? ds.resetsAt : null });
});
export const resultTesting = h(async (req, res) => {
  const a = (await db.query<any>(`SELECT "studentId",status,score,"maxScore",percentage FROM "TestingExamAttempt" WHERE id=$1`, [req.params.attemptId]))[0];
  if (!a || a.studentId !== uid(req)) throw new ServiceError('NOT_FOUND', 'Attempt not found.', 404);
  noStore(res);
  res.json(a.status === 'completed' ? { label: 'TESTING_SESSION', status: a.status, score: a.score, maxScore: a.maxScore, percentage: a.percentage, note: 'This was a testing session. It does not count toward your progress, mastery, achievements or results.' } : { label: 'TESTING_SESSION', status: a.status, graded: false });
});
