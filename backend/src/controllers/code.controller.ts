import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { examInfrastructureReady } from '../services/examConfig.service';
import { runCode, submitCode, getSavedCode } from '../services/codingService';
import { providerName } from '../services/codeExecution/registry';

type Failure = { ok: false; status: number; code: string; error: string };
const sendFail = (res: Response, f: Failure) => res.status(f.status).json({ code: f.code, error: f.error });
const body = (req: AuthenticatedRequest) => (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {});

async function ready(res: Response) {
  if (await examInfrastructureReady()) return true;
  res.status(503).json({ code: 'EXAM_UNAVAILABLE', error: 'The Full Topic Exam is not available yet.' });
  return false;
}

// POST /api/exam-attempts/:attemptId/code/run
export async function run(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!(await ready(res))) return;
  const r = await runCode(req.user.userId, req.params.attemptId, body(req));
  res.setHeader('Cache-Control', 'no-store');
  return r.ok ? res.json({ ...r, runner: providerName() }) : sendFail(res, r as Failure);
}

// POST /api/exam-attempts/:attemptId/code/submit
export async function submit(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!(await ready(res))) return;
  const r = await submitCode(req.user.userId, req.params.attemptId, body(req));
  res.setHeader('Cache-Control', 'no-store');
  return r.ok ? res.json({ ...r, runner: providerName() }) : sendFail(res, r as Failure);
}

// GET /api/exam-attempts/:attemptId/code/:questionId
export async function saved(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (!(await ready(res))) return;
  const r = await getSavedCode(req.user.userId, req.params.attemptId, req.params.questionId);
  res.setHeader('Cache-Control', 'no-store');
  return r.ok ? res.json(r) : sendFail(res, r as Failure);
}
