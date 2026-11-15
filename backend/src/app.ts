import express from 'express';
import fs from 'fs';
import path from 'path';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import apiRoutes from './routes/index';
import { errorHandler } from './middleware/auth.middleware';
import { requestId } from './middleware/requestId.middleware';
import { verifyToken } from './utils/auth.utils';
import { staticGzip } from './utils/staticGzip';
import { reactShellCsp } from './utils/csp';
import { prisma } from './prisma';

export const app = express();

// Correlation id on every request (logs + student-visible error reference).
app.use(requestId);

// Only trust X-Forwarded-For when the operator says how many proxies sit in front
// (e.g. TRUST_PROXY=1). Left unset by default: trusting it blindly lets clients spoof their IP.
if (process.env.TRUST_PROXY) {
  const hops = Number(process.env.TRUST_PROXY);
  app.set('trust proxy', Number.isInteger(hops) ? hops : process.env.TRUST_PROXY);
}

// Optional single-origin mode (SERVE_FRONTEND=true): the API also serves the one-page frontend at "/", so ONE tunnel (for example ngrok -> this port) carries
// both the page and its /api calls, with no cross-origin traffic. Only index.html is served (no directory, no other files). Off by default.
// React frontend (Phase 2), OFF BY DEFAULT: only when BOTH SERVE_FRONTEND=true and FRONTEND_MODE=react (and the build exists). The built app (frontend-react/dist, or
// FRONTEND_REACT_DIR) is served at "/" with a fallback to its index.html for every non-API GET (client-side routes) and hashed /assets with a long cache. The classic page
// stays reachable at /classic (same origin, same login token) so switching back is one environment variable. If the build is missing, the classic page is served as before.
const reactDist = path.resolve(process.env.FRONTEND_REACT_DIR || path.join(process.cwd(), '..', 'frontend-react', 'dist'));
const reactMode = process.env.SERVE_FRONTEND === 'true' && process.env.FRONTEND_MODE === 'react' && fs.existsSync(path.join(reactDist, 'index.html'));
if (reactMode) {
  const classicDir = process.env.FRONTEND_DIR ? path.resolve(process.env.FRONTEND_DIR) : path.resolve(process.cwd(), '..', 'frontend');
  const pageHeaders = (res: express.Response) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('X-Frame-Options', 'DENY'); };   // DENY: the login page and the app are never framed (clickjacking)
  // The React shell gets a Content-Security-Policy. The classic page (inline script, Tailwind CDN) deliberately does NOT: it would break it.
  const reactPageHeaders = (res: express.Response) => { pageHeaders(res); const csp = reactShellCsp(); if (csp) res.setHeader(process.env.CSP_REPORT_ONLY === 'true' ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy', csp); };
  app.get('/classic', (_req, res) => { pageHeaders(res); res.sendFile(path.join(classicDir, 'index.html')); });
  for (const img of ['learnsight-logo.png', 'learnsight-mark.png']) app.get('/assets/' + img, (_req, res) => { res.setHeader('Cache-Control', 'public, max-age=86400'); res.sendFile(path.join(classicDir, 'assets', img)); });
  app.use('/assets', staticGzip(path.join(reactDist, 'assets')));   // gzip of the hashed JS/CSS (zlib, cached); anything else falls through
  app.use('/assets', express.static(path.join(reactDist, 'assets'), { index: false, immutable: true, maxAge: '1y' }));
  app.get('/assets/*', (_req, res) => { res.status(404).json({ error: 'Not found' }); });   // a missing asset is a 404, never the app shell
  app.get(/^\/(?!api(\/|$)|health(\/|$)|assets(\/|$)|classic$).*/,(_req, res) => { reactPageHeaders(res); res.sendFile(path.join(reactDist, 'index.html')); });
}
if (process.env.SERVE_FRONTEND === 'true' && !reactMode) {
  const frontendDir = process.env.FRONTEND_DIR ? path.resolve(process.env.FRONTEND_DIR) : path.resolve(process.cwd(), '..', 'frontend');
  const frontendFile = path.join(frontendDir, 'index.html');
  app.get(['/', '/index.html'], (_req, res) => {
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');   // the page needs inline script and the Tailwind CDN, so the API's strict CSP is not applied to this one file
    res.sendFile(frontendFile);
  });
  app.get('/assets/learnsight-logo.png', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(path.join(frontendDir, 'assets', 'learnsight-logo.png'));
  });
  app.get('/assets/learnsight-mark.png', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(path.join(frontendDir, 'assets', 'learnsight-mark.png'));
  });
}

// Security headers (Section 26). API-only, so the restrictive defaults are fine.
app.use(helmet());

// CORS locked to the known frontend origin(s) - comma-separated env var,
// defaults to the local dev server. "*" is no longer used.
const allowedOrigins = (process.env.FRONTEND_ORIGIN || 'http://localhost:3000')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
// In single-origin mode a request whose Origin is this very server (same host the browser used to load the page, forwarded by the tunnel) is same-origin,
// not a cross-site request, so it is accepted without listing the (changing) public address. Everything else still has to be in FRONTEND_ORIGIN.
const sameOriginAllowed = (origin: string, req: express.Request): boolean => {
  if (process.env.SERVE_FRONTEND !== 'true') return false;
  try { const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase(); return !!host && new URL(origin).host.toLowerCase() === host; } catch { return false; }
};
app.use((req, res, next) => cors({
  origin(origin, cb) {
    // allow same-origin / curl / server-to-server (no Origin header)
    if (!origin || allowedOrigins.includes(origin) || sameOriginAllowed(origin, req)) return cb(null, true);
    return cb(new Error('Not allowed by CORS'));
  },
})(req, res, next));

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
// Keyed per ACCOUNT (address + the email being tried), not per address alone: a class of 30 students behind ONE campus NAT / ngrok address must all be
// able to log in at the start of a session. Brute force against one account is still capped at 20 per 15 minutes, and one address can try at most
// AUTH_PER_IP_15MIN (default 300) times in total, which still stops credential stuffing across many accounts.
const authAccountKey = (req: express.Request) => `${req.ip}|${String((req.body && req.body.email) || '').trim().toLowerCase().slice(0, 254)}`;
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: authAccountKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
});
const authIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_PER_IP_15MIN) || 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts from this network. Please wait a few minutes and try again.' },
});
app.use('/api/auth/login', authIpLimiter, authLimiter);
app.use('/api/auth/register', authIpLimiter, authLimiter);

// A gentler global limiter for everything else (auth brute-force, scraping).
// Timed-assessment autosave / visibility reports are frequent and small: they get their own PER-STUDENT limit and are
// exempt from the shared per-IP bucket (campus NAT: many students on one IP must not throttle each other's answers).
// Course Final Exam and testing-session attempts (final-exam-attempts / testing-attempts; answers, visibility, tab-warning) follow the same rule.
const TIMED_ATTEMPT_ROUTE = /^\/(assessment|exam|final-exam|testing)-attempts\/[^/]+\/(answers?|visibility|tab-warning)\/?$/;
const timedAssessmentLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.ASSESSMENT_SAVES_PER_USER_PER_MIN) || 240,
  keyGenerator: aiRateKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many saves. Please slow down.' },
});
app.use('/api', (req, res, next) => (TIMED_ATTEMPT_ROUTE.test(req.path) ? timedAssessmentLimiter(req, res, next) : next()));

const CODE_ROUTE = /^\/exam-attempts\/[^/]+\/code\/(run|submit)\/?$/;
const codeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.CODE_RUNS_PER_USER_PER_MIN) || 20,
  keyGenerator: aiRateKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many code runs. Please slow down.' },
});
app.use('/api', (req, res, next) => (CODE_ROUTE.test(req.path) ? codeLimiter(req, res, next) : next()));

// Per signed-in STUDENT (shared campus address must not throttle the class); per address only for anonymous requests.
const globalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: (req) => (aiRateKey(req).startsWith('user:') ? Number(process.env.API_PER_USER_PER_MIN) || 300 : 200),
  keyGenerator: aiRateKey,
  skip: (req) => TIMED_ATTEMPT_ROUTE.test(req.path) || CODE_ROUTE.test(req.path),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.' },
});
app.use('/api', globalLimiter);

app.get('/health', (_req, res) => res.json({ status: 'healthy' }));
// Readiness including the database (for monitoring / the pilot checklist): 200 when a trivial query answers within 3 s, otherwise 503. No details leak.
app.get('/health/db', async (_req, res) => {
  try {
    await Promise.race([prisma.$queryRawUnsafe('SELECT 1'), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))]);
    res.json({ status: 'healthy', database: 'reachable' });
  } catch { res.status(503).json({ status: 'unhealthy', database: 'unreachable' }); }
});
app.use('/api', apiRoutes);

app.use(errorHandler);
