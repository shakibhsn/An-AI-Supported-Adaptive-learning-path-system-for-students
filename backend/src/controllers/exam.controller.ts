import { Response } from 'express';
import { prisma } from '../prisma';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { examInfrastructureReady } from '../services/examConfig.service';
import {
  getExamState, startExam, getAttemptView, applyExamSaves, recordVisibility, answerWarning, submitExam, resultFor, getReview, regradeExam, isRegradeState, SaveItem,
} from '../services/exam.service';
import { nowMs } from '../utils/clock';
import { isAwaitingGrade } from '../services/finalTestResult.service';

const UNAVAILABLE = 'The Full Topic Exam is not available yet. Nothing has been changed and your progress is safe. Please try again later.';

/** Every exam route needs the exam tables; until they exist the rest of the app is unaffected and the exam says so. */
async function ready(res: Response): Promise<boolean> {
  if (await examInfrastructureReady()) return true;
  res.status(503).json({ code: 'EXAM_UNAVAILABLE', error: UNAVAILABLE });
  return false;
}
const sendFail = (res: Response, f: { status: number; code: string; error: string; extra?: Record<string, unknown> }) => res.status(f.status).json({ code: f.code, error: f.error, ...(f.extra || {}) });

// GET /api/topics/:topicId/exam/state
export async function state(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!(await ready(res))) return;
  const s = await getExamState(req.user.userId, req.params.topicId);
  if (!s) return res.status(404).json({ error: 'Topic not found' });
  res.setHeader('Cache-Control', 'no-store');
  return res.json(s);
}

// POST /api/topics/:topicId/exam/start
export async function start(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!(await ready(res))) return;
  const r = await startExam(req.user.userId, req.params.topicId);
  if (!r.ok) return sendFail(res, r);
  const view = await getAttemptView(req.user.userId, r.attemptId);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(r.resumed ? 200 : 201).json({ resumed: r.resumed, ...view });
}

// GET /api/exam-attempts/:attemptId
export async function getAttempt(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!(await ready(res))) return;
  const v = await getAttemptView(req.user.userId, req.params.attemptId);
  if (!v) return res.status(404).json({ error: 'Exam attempt not found.' });
  res.setHeader('Cache-Control', 'no-store');
  return res.json(v);
}

// PUT /api/exam-attempts/:attemptId/answer   { questionId, selectedAnswer? | answerText?, rev?, answeredAt? }  or  { answers: [...] }
export async function saveAnswer(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!(await ready(res))) return;
  const b = (req.body || {}) as { questionId?: unknown; selectedAnswer?: unknown; answerText?: unknown; rev?: unknown; answeredAt?: unknown; answers?: unknown };
  let items: SaveItem[];
  if (Array.isArray(b.answers)) {
    items = (b.answers as Record<string, unknown>[]).slice(0, 100).map((x) => ({ questionId: String(x?.questionId || ''), selectedAnswer: x?.selectedAnswer, answerText: x?.answerText, rev: typeof x?.rev === 'number' ? x.rev : undefined }));
    if (items.some((i) => !i.questionId)) return res.status(400).json({ error: 'Every answer needs a questionId.' });
  } else {
    if (typeof b.questionId !== 'string' || !b.questionId) return res.status(400).json({ error: 'questionId is required.' });
    items = [{ questionId: b.questionId, selectedAnswer: b.selectedAnswer, answerText: b.answerText, rev: typeof b.rev === 'number' ? b.rev : undefined }];
  }
  const answeredAtMs = typeof b.answeredAt === 'number' && Number.isFinite(b.answeredAt) ? b.answeredAt : null;
  const out = await applyExamSaves(req.user.userId, req.params.attemptId, items, { answeredAtMs });
  if (!out.ok) return sendFail(res, out);
  return res.json({ saved: !out.ignored, answeredCount: out.answeredCount, serverNow: new Date(nowMs()).toISOString() });
}

// POST /api/exam-attempts/:attemptId/visibility   { state: 'hidden'|'visible', eventId }
export async function visibility(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!(await ready(res))) return;
  const { state: st, eventId } = (req.body || {}) as { state?: unknown; eventId?: unknown };
  if (st !== 'hidden' && st !== 'visible') return res.status(400).json({ error: "state must be 'hidden' or 'visible'." });
  if (typeof eventId !== 'string' || eventId.length < 1 || eventId.length > 80) return res.status(400).json({ error: 'eventId (1-80 characters) is required.' });
  const out = await recordVisibility(req.user.userId, req.params.attemptId, st, eventId);
  if (!out.ok) return sendFail(res, out);
  return res.json({ submitted: out.submitted, tab: out.tab, ...(out.submitted ? { result: out.result } : {}) });
}

// POST /api/exam-attempts/:attemptId/tab-warning   { choice: 'CONTINUE'|'SUBMIT' }
export async function tabWarning(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!(await ready(res))) return;
  const out = await answerWarning(req.user.userId, req.params.attemptId, (req.body || {}).choice);
  if (!out.ok) return sendFail(res, out);
  return res.json({ submitted: out.submitted, tab: out.tab, ...(out.submitted ? { result: out.result } : {}) });
}

// POST /api/exam-attempts/:attemptId/submit   { answers?: [...] }
export async function submit(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!(await ready(res))) return;
  const raw = (req.body || {}).answers;
  const items: SaveItem[] = Array.isArray(raw) ? (raw as Record<string, unknown>[]).slice(0, 100).map((x) => ({ questionId: String(x?.questionId || ''), selectedAnswer: x?.selectedAnswer, answerText: x?.answerText })) : [];
  const out = await submitExam(req.user.userId, req.params.attemptId, items.filter((i) => i.questionId));
  if (!out.ok) return sendFail(res, out);
  return res.json(out.result);
}

// GET /api/exam-attempts/:attemptId/result
export async function result(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!(await ready(res))) return;
  const a = await prisma.examAttempt.findUnique({ where: { id: req.params.attemptId } });
  if (!a || a.userId !== req.user.userId) return res.status(404).json({ error: 'Exam attempt not found.' });
  if (a.status !== 'completed' && a.status !== 'expired' && !isAwaitingGrade(a) && !isRegradeState(a.status)) return res.status(409).json({ code: 'RESULT_NOT_AVAILABLE', error: 'The result is available after you submit the exam.' });
  res.setHeader('Cache-Control', 'no-store');
  return res.json(await resultFor(a));
}

// POST /api/exam-attempts/:attemptId/regrade
// "Re-check marking" for an attempt saved as pending_regrade because the AI could not mark some written answers. Owner only; idempotent; never starts a new attempt.
export async function regrade(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!(await ready(res))) return;
  const out = await regradeExam(req.user.userId, req.params.attemptId);
  if (!out.ok) return sendFail(res, out);
  res.setHeader('Cache-Control', 'no-store');
  return res.json(out.result);
}

// GET /api/exam-attempts/:attemptId/review
export async function review(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!(await ready(res))) return;
  const out = await getReview(req.user.userId, req.params.attemptId);
  if (!out.ok) return sendFail(res, out);
  res.setHeader('Cache-Control', 'no-store');
  return res.json(out.review);
}
