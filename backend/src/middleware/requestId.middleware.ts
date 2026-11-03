import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';

declare module 'express-serve-static-core' {
  interface Request {
    /** Correlation id for logs and for the student-visible error reference. */
    id?: string;
  }
}

/** Assigns every request an id (client-supplied X-Request-Id is accepted only if it looks safe). */
export function requestId(req: Request, res: Response, next: NextFunction) {
  const supplied = req.headers['x-request-id'];
  const safe = typeof supplied === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(supplied) ? supplied : undefined;
  req.id = safe ?? crypto.randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
}
