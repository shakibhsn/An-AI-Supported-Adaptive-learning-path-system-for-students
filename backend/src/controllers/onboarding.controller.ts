import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { getRole, isPrivileged } from '../services/userRole.service';
import { completeOnboarding, devInspect, devReset, getState, previewPath, Fail } from '../services/onboarding.service';

const sendFail = (res: Response, f: Fail) => res.status(f.status).json({ code: f.code, error: f.error });

// GET /api/onboarding/state  - this student's onboarding state (own data only: the id comes from the verified session)
export async function state(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const s = await getState(req.user.userId);
  // Developer / Admin accounts have their own console; they are never sent through student onboarding
  const staff = isPrivileged(await getRole(req.user.userId));
  res.setHeader('Cache-Control', 'no-store');
  return res.json(staff ? { ...s, needsOnboarding: false } : s);
}

async function studentOnly(req: AuthenticatedRequest, res: Response): Promise<boolean> {
  if (!req.user) { res.status(401).json({ error: 'Unauthorized' }); return false; }
  if (isPrivileged(await getRole(req.user.userId))) { res.status(403).json({ code: 'NOT_A_STUDENT', error: 'Onboarding is for student accounts.' }); return false; }
  return true;
}

// POST /api/onboarding/path-preview  { courseId, mode, topicIds? }  - builds the initial path, writes NOTHING
export async function preview(req: AuthenticatedRequest, res: Response) {
  if (!(await studentOnly(req, res))) return;
  const out = await previewPath(req.user!.userId, req.body || {});
  if (!out.ok) return sendFail(res, out);
  res.setHeader('Cache-Control', 'no-store');
  return res.json(out.path);
}

// POST /api/onboarding/complete  { courseId, mode, topicIds? }  - saves the selection, enrolls, stores the initial path, marks onboarding complete (idempotent)
export async function complete(req: AuthenticatedRequest, res: Response) {
  if (!(await studentOnly(req, res))) return;
  const out = await completeOnboarding(req.user!.userId, req.body || {});
  if (!out.ok) return sendFail(res, out);
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ path: out.path, pathId: out.pathId, state: out.state });
}

// GET /api/dev/onboarding?email=  - Developer / Admin only (404 for everyone else): inspect a SYNTHETIC student's onboarding
export async function devInspectHandler(req: AuthenticatedRequest, res: Response) {
  const out = await devInspect(req.query.email);
  if (!out.ok) return sendFail(res, out);
  res.setHeader('Cache-Control', 'no-store');
  return res.json(out);
}

// POST /api/dev/onboarding/reset  { email }  - Developer / Admin only: reset ONLY the onboarding rows of a SYNTHETIC student
export async function devResetHandler(req: AuthenticatedRequest, res: Response) {
  const out = await devReset((req.body || {}).email);
  if (!out.ok) return sendFail(res, out);
  return res.json(out);
}
