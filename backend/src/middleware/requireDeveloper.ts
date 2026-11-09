import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from './auth.middleware';
import { devToolsEnabled, getRole, isPrivileged } from '../services/userRole.service';
import { logEvent } from '../utils/logger';

/**
 * Developer-only gate. ALL must hold, otherwise 404 (the tools' existence is not advertised) and the refusal is logged:
 *  1 DEV_TOOLS_ENABLED=true   2 NODE_ENV is explicitly development or test   3 a valid login (requireAuth runs first)
 *  4 UserRole is DEVELOPER or ADMIN, read from the database on this request.
 */
export async function requireDeveloper(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const deny = (why: string) => {
    logEvent('warn', 'dev.denied', { why, path: req.path, userId: req.user?.userId ?? null });
    return res.status(404).json({ error: 'Not found.' });
  };
  if (!devToolsEnabled()) return deny('tools_disabled');
  if (!req.user) return deny('no_user');
  const role = await getRole(req.user.userId);
  if (!isPrivileged(role)) return deny('not_privileged');
  (req as AuthenticatedRequest & { devRole?: string }).devRole = role;
  logEvent('info', 'dev.call', { userId: req.user.userId, role, method: req.method, path: req.path });
  return next();
}
