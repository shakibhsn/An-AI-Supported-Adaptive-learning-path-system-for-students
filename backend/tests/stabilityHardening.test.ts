/**
 * Regression tests for the load / security hardening (2026-11-08):
 *  - login and registration limits are per ACCOUNT (address + email): a class behind one campus address can all log in, one account is still capped,
 *    and an address-wide cap still stops credential stuffing;
 *  - the general API limit is per signed-in STUDENT, not per shared address;
 *  - bcrypt runs on worker threads with the same algorithm and hashes (a worker hash verifies on the main thread and vice versa);
 *  - the provider-wide Groq request budget: grading never takes the slots reserved for chat; when the budget is used up the call fails fast as
 *    "busy" WITHOUT contacting the provider, and grading falls back to the keyword score.
 * Real Express app + minova_test; the provider is a mocked fetch (no network, no real AI call). Run: npx tsx tests/stabilityHardening.test.ts
 */
import './integration/testEnv';
process.env.AUTH_PER_IP_15MIN = '60'; process.env.API_PER_USER_PER_MIN = '5'; process.env.GROQ_RPM_LIMIT = '4'; process.env.GROQ_GRADING_SHARE = '0.5';
import http from 'http';
import type { AddressInfo } from 'net';
import bcrypt from 'bcryptjs';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const auth = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const llm = require('../src/services/llm.service') as typeof import('../src/services/llm.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { RequestRateLimiter } = require('../src/services/aiReliability') as typeof import('../src/services/aiReliability');

let passed = 0, failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.info('PASS: ' + label); } else { failed++; console.info('FAIL: ' + label + ' ' + extra); } };
console.log = () => undefined; console.error = () => undefined;
let base = '';
const post = (p: string, body: unknown, headers: Record<string, string> = {}) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

(async () => {
  // ---- request-rate limiter (pure)
  let now = 0; const rl = new RequestRateLimiter(3, () => now);
  check(rl.tryTake(1) && rl.tryTake(1) && !rl.tryTake(1), 'RPM: with 1 of 3 slots reserved, a reserved-respecting caller gets 2');
  check(rl.tryTake(0) && !rl.tryTake(0), 'RPM: the reserved slot is still available to an interactive caller, then the minute is full');
  now = 60000; check(rl.tryTake(1), 'RPM: slots return after 60 seconds (sliding window)');
  check(new RequestRateLimiter(0).tryTake(0) && new RequestRateLimiter(0).tryTake(5), 'RPM: limit 0 means no limit');

  // ---- provider budget: grading falls back without contacting the provider once its share is used
  const realFetch = globalThis.fetch; let providerCalls = 0;
  (globalThis as any).fetch = async (url: any, init: any) => {
    if (String(url).startsWith('https://groq.mock')) { providerCalls++; return new Response(JSON.stringify({ choices: [{ message: { content: '{"earnedScore": 2, "matchedConcepts": ["a"], "feedback": "ok"}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200, headers: { 'content-type': 'application/json' } }); }
    return realFetch(url, init);
  };
  const ev = () => llm.evaluateShortAnswer({ question: 'q', studentAnswer: 'a', expectedConcepts: ['a'], maxScore: 2 });
  const r1 = await ev(), r2 = await ev(), r3 = await ev();
  check(r1.success && r1.source === 'llm' && r2.success, 'BUDGET: grading uses its share of the minute (limit 4, grading share 50% = 2 calls)');
  check(!r3.success && r3.source === 'fallback' && providerCalls === 2, 'BUDGET: the third grading call fails fast WITHOUT contacting the provider (keyword fallback applies)', `calls=${providerCalls}`);
  const chat = await llm.callLlm({ task: 'chat', system: 's', user: 'u', maxTokens: 50 }).then(() => 'ok', (e) => e.kind);
  check(chat === 'ok' && providerCalls === 3, 'BUDGET: chat can still use the slots reserved for interactive features');
  const chat2 = await llm.callLlm({ task: 'chat', system: 's', user: 'u', maxTokens: 50 }).then(() => 'ok', (e) => e.kind);
  const chat3 = await llm.callLlm({ task: 'chat', system: 's', user: 'u', maxTokens: 50 }).then(() => 'ok', (e) => e.kind);
  check(chat2 === 'ok' && chat3 === 'busy' && providerCalls === 4, 'BUDGET: once the whole minute is used every task gets "busy" immediately (no 429 storm, no retry wait)', `${chat2} ${chat3} ${providerCalls}`);
  (globalThis as any).fetch = realFetch;

  // ---- password hashing on worker threads (same algorithm and hashes)
  const h = await auth.hashPassword('Correct#Horse1');
  check(await bcrypt.compare('Correct#Horse1', h), 'BCRYPT: a hash made on a worker thread verifies with bcryptjs on the main thread');
  const h2 = await bcrypt.hash('Other#Pass2', 12);
  check((await auth.verifyPassword('Other#Pass2', h2)) && !(await auth.verifyPassword('wrong', h2)), 'BCRYPT: an existing main-thread hash verifies on the worker pool; a wrong password is rejected');
  check(/^\$2[aby]\$12\$/.test(h), 'BCRYPT: the cost factor stays 12');
  const t0 = Date.now(); let ticks = 0; const iv = setInterval(() => ticks++, 10);
  await Promise.all(Array.from({ length: 6 }, () => auth.verifyPassword('Other#Pass2', h2)));
  clearInterval(iv);
  check(ticks >= Math.floor((Date.now() - t0) / 10) * 0.5, 'BCRYPT: the request thread keeps running timers while 6 verifications run (not blocked)', `ticks=${ticks} ms=${Date.now() - t0}`);

  // ---- rate limits on the real app
  const db = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  check(db === 'minova_test', 'connected to minova_test');
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('_prisma_migrations','AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const many = await Promise.all(Array.from({ length: 25 }, (_, i) => post('/api/auth/login', { email: `student${i}@uiu.test`, password: 'nope' }).then((r) => r.status)));
  check(many.every((s) => s === 401), 'LOGIN LIMIT: 25 different students from ONE address are all processed (401 = wrong password, never 429)', many.join(','));
  const same: number[] = []; for (let i = 0; i < 21; i++) same.push((await post('/api/auth/login', { email: 'target@uiu.test', password: 'guess' + i })).status);
  check(same.slice(0, 20).every((s) => s === 401) && same[20] === 429, 'LOGIN LIMIT: one account is still capped at 20 attempts per 15 minutes', same.slice(-3).join(','));
  const tail: number[] = []; for (let i = 0; i < 15; i++) tail.push((await post('/api/auth/login', { email: 'other' + i + '@uiu.test', password: 'x' })).status);
  check(tail.slice(0, 14).every((s) => s === 401) && tail[14] === 429, 'LOGIN LIMIT: the address-wide cap (60 attempts here) still stops credential stuffing across many accounts', tail.join(','));
  // per-student API limit
  const u1 = await prisma.user.create({ data: { name: 'L1', studentId: 'L1', email: 'l1@uiu.test', passwordHash: 'x' } });
  const u2 = await prisma.user.create({ data: { name: 'L2', studentId: 'L2', email: 'l2@uiu.test', passwordHash: 'x' } });
  const t1 = auth.signToken({ userId: u1.id, email: u1.email }), t2 = auth.signToken({ userId: u2.id, email: u2.email });
  const get = (t: string) => fetch(base + '/api/courses', { headers: { Authorization: 'Bearer ' + t } }).then((r) => r.status);
  const a = []; for (let i = 0; i < 6; i++) a.push(await get(t1));
  const b = await get(t2);
  check(a.slice(0, 5).every((s) => s === 200) && a[5] === 429 && b === 200, 'API LIMIT: the limit is per signed-in student (student 1 is throttled, student 2 on the same address is not)', a.join(',') + ' / ' + b);
  server.close(); await prisma.$disconnect();
  console.info(`\n${passed} passed, ${failed} failed (stability and security hardening: rate limits, password workers, provider budget)`);
  setTimeout(() => process.exit(failed ? 1 : 0), 50);
})().catch((e) => { console.info('FAIL: unexpected error: ' + (e.stack ?? e)); process.exit(1); });
