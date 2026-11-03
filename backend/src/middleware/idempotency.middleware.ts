import { Response, NextFunction } from 'express';
import crypto from 'crypto';
import type { AuthenticatedRequest } from './auth.middleware';

/**
 * Double-submit protection for endpoints that write attempts and re-blend
 * mastery (diagnostic / practice / follow-up). Without it, a double-click or a
 * client retry creates a second attempt and blends the same score into
 * mastery twice.
 *
 * Within `windowMs`, an IDENTICAL payload from the SAME student to the SAME
 * endpoint is:
 *   - rejected with 409 while the first one is still being processed, and
 *   - answered with the first request's stored response once it finished
 *     successfully (so the second click shows the same result, writes nothing).
 * Failed requests (non-2xx) are not remembered, so a genuine retry works.
 *
 * Scope: in-memory, single backend instance (matches the in-memory rate
 * limiter and the pilot deployment). A multi-instance deployment would need a
 * shared store; this is documented, not hidden.
 */
interface Entry {
  state: 'pending' | 'done';
  at: number;
  status?: number;
  body?: unknown;
}

export function dedupeSubmissions(windowMs = 10000) {
  const seen = new Map<string, Entry>();

  function purge(now: number) {
    if (seen.size < 500) return;
    for (const [k, v] of seen) if (now - v.at > windowMs) seen.delete(k);
  }

  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) return next(); // requireAuth runs first; nothing to key on otherwise
    const now = Date.now();
    purge(now);

    const key = crypto
      .createHash('sha256')
      .update(`${req.user.userId}|${req.method}|${req.baseUrl}${req.path}|${JSON.stringify(req.body ?? null)}`)
      .digest('hex');

    const hit = seen.get(key);
    if (hit && now - hit.at < windowMs) {
      if (hit.state === 'pending') {
        return res.status(409).json({ error: 'This submission is already being processed. Please wait a moment.', requestId: req.id });
      }
      res.setHeader('X-Idempotent-Replay', 'true');
      return res.status(hit.status ?? 200).json(hit.body);
    }

    seen.set(key, { state: 'pending', at: now });
    const originalJson = res.json.bind(res);
    res.json = (body: unknown) => {
      if (res.statusCode >= 200 && res.statusCode < 300) seen.set(key, { state: 'done', at: Date.now(), status: res.statusCode, body });
      else seen.delete(key); // errors are not remembered: allow a real retry
      return originalJson(body);
    };
    res.on('close', () => { if (seen.get(key)?.state === 'pending') seen.delete(key); }); // aborted before responding
    next();
  };
}
