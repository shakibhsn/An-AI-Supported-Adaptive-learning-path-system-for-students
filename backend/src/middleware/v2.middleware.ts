import { NextFunction, Response } from 'express';
import { AuthenticatedRequest } from './auth.middleware';
import { getRole, isPrivileged, Role } from '../services/userRole.service';
import { v2Ready } from '../services/v2/runtime';
import { logEvent } from '../utils/logger';

export interface V2Request extends AuthenticatedRequest { role?: Role }

/** Until the 17 tables exist the course exam says so plainly (503), exactly like the per-topic exam does. Nothing else in the app is affected. */
export async function requireV2Ready(_req: V2Request, res: Response, next: NextFunction) {
  if (await v2Ready()) return next();
  return res.status(503).json({ code: 'EXAM_UNAVAILABLE', error: 'The course exam is not available yet. Nothing has been changed and your progress is safe. Please try again later.' });
}

/**
 * Content roles (question bank, grading review, exam configuration, testing overrides): DEVELOPER or ADMIN, read from the database on EVERY request
 * (never from the token). Everyone else gets 404, so the existence of these tools is not advertised. Unlike the per-topic dev tools this is
 * not tied to NODE_ENV: authoring and verifying questions is a production activity. The risky switches (verifier exception) have their own gates.
 */
export async function requireContentRole(req: V2Request, res: Response, next: NextFunction) {
  const deny = (why: string) => { logEvent('warn', 'v2.denied', { why, path: req.path, userId: req.user?.userId ?? null }); return res.status(404).json({ error: 'Not found.' }); };
  if (!req.user) return deny('no_user');
  const role = await getRole(req.user.userId);
  if (!isPrivileged(role)) return deny('not_privileged');
  req.role = role;
  logEvent('info', 'v2.content_call', { userId: req.user.userId, role, method: req.method, path: req.path });
  return next();
}

export function requireAdmin(req: V2Request, res: Response, next: NextFunction) {
  if (req.role !== 'ADMIN') return res.status(404).json({ error: 'Not found.' });
  return next();
}
