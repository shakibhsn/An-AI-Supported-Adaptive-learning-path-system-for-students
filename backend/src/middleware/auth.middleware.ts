import { Request, Response, NextFunction } from 'express';
import { verifyToken, JwtPayload } from '../utils/auth.utils';
import { logEvent } from '../utils/logger';

export interface AuthenticatedRequest extends Request {
  user?: JwtPayload;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: missing bearer token' });
  }

  const token = header.slice('Bearer '.length);
  try {
    req.user = verifyToken(token);
    next();
  } catch {
    return res.status(401).json({ error: 'Unauthorized: invalid or expired token' });
  }
}

export function errorHandler(err: Error, req: Request, res: Response, _next: NextFunction) {
  // Structured, secret-redacted log with the request id (full stack stays server-side).
  logEvent('error', 'http.unhandled', { requestId: req.id, method: req.method, path: req.path, errorName: err.name, errorMessage: err.message, stack: (err.stack || '').split('\n').slice(0, 4).join(' | ') });
  if (err.message === 'Not allowed by CORS') {
    return res.status(403).json({ error: 'Origin not allowed.' });
  }
  // Never leak stack traces or internal messages to clients in production
  // (Section 25/26). Full detail stays in the server log above.
  const body: { error: string; requestId?: string; detail?: string } = { error: 'Internal server error', requestId: req.id };
  if (process.env.NODE_ENV !== 'production') body.detail = err.message;
  res.status(500).json(body);
}
