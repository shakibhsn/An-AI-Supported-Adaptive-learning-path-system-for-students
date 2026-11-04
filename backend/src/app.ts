import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import apiRoutes from './routes/index';
import { errorHandler } from './middleware/auth.middleware';
import { requestId } from './middleware/requestId.middleware';
import { verifyToken } from './utils/auth.utils';

export const app = express();

// Correlation id on every request (logs + student-visible error reference).
app.use(requestId);

// Only trust X-Forwarded-For when the operator says how many proxies sit in front
// (e.g. TRUST_PROXY=1). Left unset by default: trusting it blindly lets clients spoof their IP.
if (process.env.TRUST_PROXY) {
  const hops = Number(process.env.TRUST_PROXY);
  app.set('trust proxy', Number.isInteger(hops) ? hops : process.env.TRUST_PROXY);
}

// Security headers (Section 26). API-only, so the restrictive defaults are fine.
app.use(helmet());

// CORS locked to the known frontend origin(s) - comma-separated env var,
// defaults to the local dev server. "*" is no longer used.
const allowedOrigins = (process.env.FRONTEND_ORIGIN || 'http://localhost:3000')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
app.use(
  cors({
    origin(origin, cb) {
      // allow same-origin / curl / server-to-server (no Origin header)
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
      return cb(new Error('Not allowed by CORS'));
    },
  }),
);

app.use(express.json({ limit: '256kb' }));

// Rate limit AI endpoints specifically - they're the most expensive calls
// (real LLM API usage) and the most abuse-prone. Section 28 requirement.
// Keyed per authenticated STUDENT (not per IP): 30 students sharing one campus
// NAT would otherwise share a single bucket. Unauthenticated callers fall back
// to a per-IP bucket (they get a 401 from requireAuth anyway).
const AI_RATE_PER_USER_PER_MIN = Number(process.env.AI_RATE_PER_USER_PER_MIN) || 10;
function aiRateKey(req: express.Request): string {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    try { return `user:${verifyToken(header.slice(7)).userId}`; } catch { /* invalid token -> IP bucket */ }
  }
  return `ip:${req.ip}`;
}
const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: (req) => (aiRateKey(req).startsWith('user:') ? AI_RATE_PER_USER_PER_MIN : 20),
  keyGenerator: aiRateKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many AI requests. Please wait a moment and try again.' },
});
// Also covers /api/ai-compare? No - that dev route is a different path segment and is gated separately.
app.use('/api/ai', aiLimiter);

// Phase 7: dedicated brute-force protection on login/register - the
// generic 200/min global limiter below is far too permissive for
// credential-stuffing/signup-spam resistance on its own.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
});
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

// A gentler global limiter for everything else (auth brute-force, scraping).
// Timed-assessment autosave / visibility reports are frequent and small: they get their own PER-STUDENT limit and are
// exempt from the shared per-IP bucket (campus NAT: many students on one IP must not throttle each other's answers).
const TIMED_ATTEMPT_ROUTE = /^\/assessment-attempts\/[^/]+\/(answer|visibility|tab-warning)\/?$/;
const timedAssessmentLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.ASSESSMENT_SAVES_PER_USER_PER_MIN) || 240,
  keyGenerator: aiRateKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many saves. Please slow down.' },
});
app.use('/api', (req, res, next) => (TIMED_ATTEMPT_ROUTE.test(req.path) ? timedAssessmentLimiter(req, res, next) : next()));

const globalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 200,
  skip: (req) => TIMED_ATTEMPT_ROUTE.test(req.path),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.' },
});
app.use('/api', globalLimiter);

app.get('/health', (_req, res) => res.json({ status: 'healthy' }));
app.use('/api', apiRoutes);

app.use(errorHandler);
