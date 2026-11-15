import { Request, Response, NextFunction } from 'express';
import { verifyToken, JwtPayload } from '../utils/auth.utils';
import { logEvent } from '../utils/logger';
import { isTokenRevoked } from '../services/tokenRevocation.service';

export interface AuthenticatedRequest extends Request {
  user?: JwtPayload;
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: missing bearer token' });
  }

  const token = header.slice('Bearer '.length);
  let payload: JwtPayload;
  try {
    payload = verifyToken(token);
  } catch {
    return res.status(401).json({ error: 'Unauthorized: invalid or expired token' });
  }
  try {
    // A logged-out session (its token version is older than the user's current one) is refused. No effect until the revocation table exists.
    if (await isTokenRevoked(payload.userId, payload.tv)) return res.status(401).json({ error: 'Unauthorized: this session was signed out. Please log in again.' });
  } catch (e) {
    return next(e);   // the database could not be asked: do not guess (the error handler answers 503 for a database outage)
  }
  req.user = payload;
  next();
}

export function errorHandler(err: Error, req: Request, res: Response, _next: NextFunction) {
  // Structured, secret-redacted log with the request id (full stack stays server-side).
  logEvent('error', 'http.unhandled', { requestId: req.id, method: req.method, path: req.path, errorName: err.name, errorMessage: err.message, stack: (err.stack || '').split('\n').slice(0, 4).join(' | ') });
  if (err.message === 'Not allowed by CORS') {
    return res.status(403).json({ error: 'Origin not allowed.' });
  }
  // Database unreachable / connection pool exhausted: a temporary condition, reported as 503 so the page's existing retry logic treats it as
  // "try again" (answers already saved on the server are not affected). Prisma codes: P1001/P1002 cannot reach / timed out, P1008 operation
  // timed out, P1017 connection closed, P2024 pool timeout.
  const code = (err as { code?: unknown }).code;
  if (err.name === 'PrismaClientInitializationError' || (typeof code === 'string' && ['P1001', 'P1002', 'P1008', 'P1017', 'P2024'].includes(code))) {
    return res.status(503).json({ error: 'The service is temporarily unavailable. Please try again in a moment.', code: 'TEMPORARILY_UNAVAILABLE', requestId: req.id });
  }
  // Never leak stack traces or internal messages to clients (Section 25/26): the server is also run in development mode for supervised pilots
  // (ngrok), so the internal message is included ONLY in automated tests or when EXPOSE_ERROR_DETAIL=true is set explicitly. Full detail stays in the log.
  const body: { error: string; requestId?: string; detail?: string } = { error: 'Internal server error', requestId: req.id };
  if (process.env.NODE_ENV === 'test' || process.env.EXPOSE_ERROR_DETAIL === 'true') body.detail = err.message;
  res.status(500).json(body);
}
