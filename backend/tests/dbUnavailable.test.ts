/**
 * Behaviour when the database is unreachable: the app (pointed at a closed local port) answers API calls with 503 TEMPORARILY_UNAVAILABLE (never a
 * stack trace or internal message), /health/db reports 503, and /health still answers. Also: internal error messages are not exposed outside tests.
 * Run: npx tsx tests/dbUnavailable.test.ts
 */
import './integration/testEnv';
process.env.DATABASE_URL = 'postgresql://nobody:nothing@127.0.0.1:1/unreachable?connect_timeout=2';
import http from 'http';
import type { AddressInfo } from 'net';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { errorHandler } = require('../src/middleware/auth.middleware') as typeof import('../src/middleware/auth.middleware');
let passed = 0, failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.info('PASS: ' + label); } else { failed++; console.info('FAIL: ' + label + ' ' + extra); } };
console.log = () => undefined; console.error = () => undefined;
(async () => {
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const tok = signToken({ userId: 'u-x', email: 'x@uiu.test' });
  const r = await fetch(base + '/api/courses', { headers: { Authorization: 'Bearer ' + tok } }); const j: any = await r.json();
  check(r.status === 503 && j.code === 'TEMPORARILY_UNAVAILABLE' && !JSON.stringify(j).includes('127.0.0.1') && !/stack|prisma/i.test(JSON.stringify(j)), 'DB DOWN: an API call returns 503 TEMPORARILY_UNAVAILABLE with no internal details', r.status + ' ' + JSON.stringify(j).slice(0, 200));
  const l = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'a@uiu.test', password: 'x' }) });
  check(l.status === 503, 'DB DOWN: login also returns 503 (retryable), not 500', String(l.status));
  const h = await fetch(base + '/health/db'); const hj: any = await h.json();
  check(h.status === 503 && hj.database === 'unreachable', 'DB DOWN: /health/db reports 503 unreachable');
  check((await fetch(base + '/health')).status === 200, 'DB DOWN: /health (process liveness) still answers');
  const prev = process.env.NODE_ENV; process.env.NODE_ENV = 'development';
  let body: any = null; const res: any = { status: () => res, json: (b: any) => { body = b; return res; } };
  errorHandler(new Error('relation "User" does not exist at char 42'), { id: 'r1', method: 'GET', path: '/x' } as any, res, () => undefined);
  check(body && body.error === 'Internal server error' && body.detail === undefined, 'ERRORS: in development mode (as used for pilots) the internal message is NOT sent to the browser');
  process.env.EXPOSE_ERROR_DETAIL = 'true'; errorHandler(new Error('boom'), { id: 'r2', method: 'GET', path: '/x' } as any, res, () => undefined);
  check(body.detail === 'boom', 'ERRORS: detail appears only when EXPOSE_ERROR_DETAIL=true is set explicitly');
  process.env.NODE_ENV = prev; delete process.env.EXPOSE_ERROR_DETAIL;
  server.close();
  console.info(`\n${passed} passed, ${failed} failed (database unavailable / error exposure)`);
  setTimeout(() => process.exit(failed ? 1 : 0), 50);
})().catch((e) => { console.info('FAIL: unexpected error: ' + (e.stack ?? e)); process.exit(1); });
