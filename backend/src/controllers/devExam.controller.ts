import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import * as dev from '../services/devExam.service';
import { examInfrastructureReady } from '../services/examConfig.service';
import type { Role } from '../services/userRole.service';

type Failure = { ok: false; status: number; code: string; error: string };
const sendFail = (res: Response, f: Failure) => res.status(f.status).json({ code: f.code, error: f.error });
const roleOf = (req: AuthenticatedRequest) => ((req as AuthenticatedRequest & { devRole?: Role }).devRole || 'STUDENT') as Role;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

async function ready(res: Response) {
  if (await examInfrastructureReady()) return true;
  res.status(503).json({ code: 'EXAM_UNAVAILABLE', error: 'The Full Topic Exam tables are not available in this database.' });
  return false;
}

export async function me(req: AuthenticatedRequest, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  return res.json(await dev.whoAmI(req.user!.userId));
}
export async function preview(req: AuthenticatedRequest, res: Response) {
  if (!(await ready(res))) return;
  const p = await dev.preview(req.user!.userId, req.params.topicId);
  return p ? res.json(p) : res.status(404).json({ error: 'Topic not found.' });
}
export async function override(req: AuthenticatedRequest, res: Response) {
  if (!(await ready(res))) return;
  const b = isObj(req.body) ? req.body : {};
  const r = await dev.setOverride(req.user!.userId, req.params.topicId, b.enabled === true, typeof b.minutes === 'number' ? b.minutes : undefined);
  return r.ok ? res.json(r) : sendFail(res, r);
}
export async function startTest(req: AuthenticatedRequest, res: Response) {
  if (!(await ready(res))) return;
  const b = isObj(req.body) ? req.body : {};
  const r = await dev.startTest(req.user!.userId, roleOf(req), req.params.topicId, { durationSeconds: b.durationSeconds, distribution: b.distribution });
  if (!r.ok) return sendFail(res, r as Failure);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(r.resumed ? 200 : 201).json({ resumed: r.resumed, ...r.view });
}
export async function autofill(req: AuthenticatedRequest, res: Response) {
  if (!(await ready(res))) return;
  const b = isObj(req.body) ? req.body : {};
  const r = await dev.autofill(req.user!.userId, req.params.attemptId, b.mode);
  return r.ok ? res.json(r) : sendFail(res, r as Failure);
}
export async function expireNow(req: AuthenticatedRequest, res: Response) {
  if (!(await ready(res))) return;
  const r = await dev.expireNow(req.user!.userId, req.params.attemptId);
  return r.ok ? res.json(r.view) : sendFail(res, r as Failure);
}
export async function reset(req: AuthenticatedRequest, res: Response) {
  if (!(await ready(res))) return;
  const b = isObj(req.body) ? req.body : {};
  const r = await dev.resetTestAttempts(req.user!.userId, req.params.topicId, b.confirm);
  return r.ok ? res.json(r) : sendFail(res, r as Failure);
}
