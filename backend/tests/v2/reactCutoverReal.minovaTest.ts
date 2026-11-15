/**
 * LEARNSIGHT REACT, FINAL VERIFICATION (real HTTP, no request routing): the REAL Express app serves the BUILT React app itself (Option A switch: SERVE_FRONTEND=true +
 * FRONTEND_MODE=react), Chromium talks to it over a genuine socket, so keepalive requests sent during a page unload are really delivered (the earlier suites route
 * /api through Playwright, which drops them). Verifies:
 *  - the switch: React at "/" and on every client-side route, hashed assets, /api and /health NOT shadowed, the classic page at /classic with its logo, 404 for a
 *    missing asset; OFF by default (a separate server process without FRONTEND_MODE serves the classic page at "/", without SERVE_FRONTEND serves nothing);
 *  - StudyGuard over navigation, reload, leaving the page and closing it (spans are closed with their duration);
 *  - roles: student / developer / admin permissions on the Developer API, and the browser routing for each;
 *  - no AI provider and no outside host contacted.
 * Run (after `npm run build` in frontend-react): npx tsx tests/v2/reactCutoverReal.minovaTest.ts
 */
import '../integration/testEnv';
process.env.COURSE_EXAM_V2_ENABLED = 'true'; process.env.SERVE_FRONTEND = 'true'; process.env.FRONTEND_MODE = 'react';
process.env.API_PER_USER_PER_MIN = '100000'; process.env.V2_RATE_MUTATE = '5000'; process.env.V2_RATE_SAVE = '5000';
const calls = { other: [] as string[], ai: 0 };
const realFetch = globalThis.fetch;
(globalThis as any).fetch = async (url: any, init?: RequestInit) => {
  const u = String(url);
  if (/^https:\/\/(groq|gemini)\.mock\//.test(u)) { calls.ai++; return new Response('{}', { status: 500 }); }
  if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u)) return realFetch(url, init);
  if (u.startsWith('https://openlibrary.org/')) return new Response(JSON.stringify({ docs: [] }), { status: 200, headers: { 'content-type': 'application/json' } });   // recommended books: an outside catalogue, not an AI provider (mocked, as in the other suites)
  calls.other.push(u); throw new Error('REAL NETWORK BLOCKED IN TESTS: ' + u);
};
import http from 'http';
import fs from 'fs';
import path from 'path';
import { spawn, execSync } from 'child_process';
import type { AddressInfo } from 'net';
import { chromium, Page } from 'playwright';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { hashPassword, signToken } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rt = require('../../src/services/v2/runtime') as typeof import('../../src/services/v2/runtime');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const C = require('../../src/services/examConfig.service') as typeof import('../../src/services/examConfig.service');

declare const document: any; declare const location: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PASSWORD = 'LearnSight-Cutover-2026!';
const DIST = path.join(__dirname, '..', '..', '..', 'frontend-react', 'dist');
async function until(fn: () => Promise<boolean>, ms = 6000) { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(150); } return false; }
const killPort = (port: number) => { try { const out = execSync('netstat -ano', { encoding: 'utf8' }); for (const pid of new Set(out.split(/\r?\n/).filter((l) => l.includes(`:${port} `) && /LISTENING/.test(l)).map((l) => l.trim().split(/\s+/).pop()))) if (pid && /^\d+$/.test(pid)) execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ } };
async function bootChild(port: number, env: Record<string, string>) {
  const child = spawn('npx', ['tsx', path.join('src', 'server.ts')], { cwd: path.join(__dirname, '..', '..'), shell: true, env: { ...process.env, PORT: String(port), NODE_ENV: 'development', FRONTEND_MODE: '', SERVE_FRONTEND: '', XAI_API_KEY: 'e2e-fake-key', XAI_BASE_URL: 'https://groq.mock/v1', ...env } });
  child.stdout.on('data', () => undefined); child.stderr.on('data', () => undefined);
  let up = false; for (let i = 0; i < 60 && !up; i++) { try { up = (await realFetch(`http://127.0.0.1:${port}/health`)).status === 200; } catch { /* not yet */ } if (!up) await sleep(1000); }
  return { child, up };
}

async function main() {
  if (!fs.existsSync(DIST + '/index.html')) throw new Error('frontend-react/dist is missing: run "npm run build" in frontend-react first');
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache(); rt.resetV2Ready(); if (!(await rt.v2Ready(true))) throw new Error('v2 tables missing in minova_test');
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // ---------------------------------------------------------------- the switch (ON, in this process)
  const root = await realFetch(base + '/'); const html = await root.text();
  const asset = (html.match(/\/assets\/[^"']+\.js/) || [])[0] || '';
  check(root.status === 200 && /id="root"/.test(html) && !/s01/.test(html) && root.headers.get('cache-control') === 'no-store', 'SWITCH ON: "/" serves the React app (never cached)');
  for (const p of ['/assessments', '/final-test/abc123?course=dsa', '/dev', '/no/such/page']) { const r = await realFetch(base + p); check(r.status === 200 && /id="root"/.test(await r.text()), `SWITCH ON: client-side route ${p} falls back to the React index`); }
  const a = await realFetch(base + asset);
  check(a.status === 200 && /javascript/.test(a.headers.get('content-type') || '') && /immutable/.test(a.headers.get('cache-control') || '') && /max-age=31536000/.test(a.headers.get('cache-control') || ''), 'SWITCH ON: hashed assets are served with a one-year immutable cache');
  check((await realFetch(base + '/assets/nope-123.js')).status === 404, 'SWITCH ON: a missing asset is a 404, not the app');
  const api = await realFetch(base + '/api/courses'); check(api.status === 401 && /json/.test(api.headers.get('content-type') || ''), 'SWITCH ON: /api is not shadowed (401 JSON without a token)');
  const hl = await realFetch(base + '/health'); check(hl.status === 200 && (await hl.json() as any).status === 'healthy', 'SWITCH ON: /health is not shadowed');
  const cl = await realFetch(base + '/classic'); const ch = await cl.text();
  check(cl.status === 200 && /s01/.test(ch) && /LearnSight/.test(ch), 'SWITCH ON: the classic page stays available at /classic (rollback path)');
  check((await realFetch(base + '/assets/learnsight-logo.png')).status === 200, 'SWITCH ON: the classic logo is still served');
  const post = await realFetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ email: 'x@y.z', password: 'nope' }) });
  check(post.status === 401 && post.headers.get('access-control-allow-origin') === base, 'SWITCH ON: a same-origin POST from the page is accepted by CORS (reaches the login check)');
  const evil = await realFetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: JSON.stringify({ email: 'x@y.z', password: 'nope' }) });
  check(evil.status >= 400 && !evil.headers.get('access-control-allow-origin'), 'SWITCH ON: a foreign website origin is still refused');

  // ---------------------------------------------------------------- the switch is OFF by default (separate processes)
  const P_CLASSIC = 4181, P_NONE = 4182, P_MISSING = 4183;
  const c1 = await bootChild(P_CLASSIC, { SERVE_FRONTEND: 'true' });
  if (c1.up) { const t = await (await realFetch(`http://127.0.0.1:${P_CLASSIC}/`)).text(); check(/s01/.test(t) && !/id="root"/.test(t), 'SWITCH OFF (default): SERVE_FRONTEND alone still serves the classic page at "/", exactly as before'); const r = await realFetch(`http://127.0.0.1:${P_CLASSIC}/assessments`); check(r.status === 404, 'SWITCH OFF: client-side React routes are not served (404)'); const c = await realFetch(`http://127.0.0.1:${P_CLASSIC}/classic`); check(c.status === 404, 'SWITCH OFF: /classic does not exist'); } else check(false, 'SWITCH OFF: server process came up');
  killPort(P_CLASSIC); c1.child.kill();
  const c2 = await bootChild(P_NONE, {});
  if (c2.up) { check((await realFetch(`http://127.0.0.1:${P_NONE}/`)).status === 404, 'SWITCH OFF: without SERVE_FRONTEND nothing is served at "/" (API only), as before'); } else check(false, 'API-only server process came up');
  killPort(P_NONE); c2.child.kill();
  const c3 = await bootChild(P_MISSING, { SERVE_FRONTEND: 'true', FRONTEND_MODE: 'react', FRONTEND_REACT_DIR: path.join(__dirname, 'no-such-build') });
  if (c3.up) { const t = await (await realFetch(`http://127.0.0.1:${P_MISSING}/`)).text(); check(/s01/.test(t), 'SAFE FALLBACK: FRONTEND_MODE=react with no build falls back to the classic page'); } else check(false, 'fallback server process came up');
  killPort(P_MISSING); c3.child.kill();

  // ---------------------------------------------------------------- data
  const dsa = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures and Algorithms' } });
  const LL = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Linked List' } });
  await prisma.learningMaterial.create({ data: { courseId: dsa.id, topicId: LL.id, title: 'Linked List notes', type: 'ARTICLE', url: 'https://example.edu/ll', difficulty: 'EASY', sortOrder: 1 } as any });
  for (let i = 1; i <= 3; i++) await prisma.diagnosticQuestion.create({ data: { courseId: dsa.id, topicId: LL.id, question: `D${i}: which one is right?`, optionA: `D${i} right`, optionB: 'b', optionC: 'c', optionD: 'd', correctAnswer: 'A' } });
  for (let i = 1; i <= 5; i++) await prisma.practiceQuestion.create({ data: { courseId: dsa.id, topicId: LL.id, question: `P${i}: which one is right?`, options: [{ letter: 'A', text: `P${i} right` }, { letter: 'B', text: 'b' }, { letter: 'C', text: 'c' }, { letter: 'D', text: 'd' }], correctAnswer: 'A', explanation: 'x', difficulty: 'MEDIUM' } as any });
  const mk = async (name: string, email: string, sid: string, role?: 'DEVELOPER' | 'ADMIN') => { const u = await prisma.user.create({ data: { name, email, studentId: sid, passwordHash: await hashPassword(PASSWORD) } }); if (role) await prisma.userRole.create({ data: { userId: u.id, role } }); return { ...u, token: signToken({ userId: u.id, email }) }; };
  const stu = await mk('Sara Khan', 'sara@example.test', '0112310020'); const dev = await mk('Dev Two', 'dev2@example.test', 'DEV-2', 'DEVELOPER'); const adm = await mk('Admin Two', 'admin2@example.test', 'ADM-2', 'ADMIN');
  await prisma.topicMastery.create({ data: { userId: stu.id, courseId: dsa.id, topicId: LL.id, masteryPercentage: 40, status: 'Needs Improvement', attempts: 1 } });

  // ---------------------------------------------------------------- roles on the server
  const get = async (token: string, p: string) => (await realFetch(base + '/api' + p, { headers: { Authorization: `Bearer ${token}` } })).status;
  const post2 = async (token: string, p: string, body: unknown) => (await realFetch(base + '/api' + p, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).status;
  const sCov = await get(stu.token, '/dev/question-bank/coverage?course=DSA'), dCov = await get(dev.token, '/dev/question-bank/coverage?course=DSA'), aCov = await get(adm.token, '/dev/question-bank/coverage?course=DSA');
  check([403, 404].includes(sCov) && dCov === 200 && aCov === 200, 'ROLES (server): the question-bank API refuses a student and serves a Developer and an Admin', `${sCov} ${dCov} ${aCov}`);
  const sRev = await get(stu.token, '/dev/final-test/reviews'), dRev = await get(dev.token, '/dev/final-test/reviews');
  check([403, 404].includes(sRev) && dRev === 200, 'ROLES (server): Teacher Review is closed to students and open to a Developer', `${sRev} ${dRev}`);
  const sGrant = await post2(stu.token, '/dev/testing-overrides', { studentId: stu.id, courseCode: 'DSA', scopeType: 'TOPIC_FINAL', topicId: LL.id, reason: 'student trying to grant', expiresAt: new Date(Date.now() + 86400000).toISOString() });
  check([403, 404].includes(sGrant), 'ROLES (server): a student cannot create a testing grant', String(sGrant));
  const dExc = await post2(dev.token, '/dev/question-bank/versions/none/verify-exception', { reason: 'x'.repeat(30), checklist: {} });
  check([403, 404].includes(dExc), 'ROLES (server): the admin-only verifier exception is refused to a plain Developer', String(dExc));
  const sAud = await get(stu.token, '/dev/audit?limit=5'), aAud = await get(adm.token, '/dev/audit?limit=5');
  check([403, 404].includes(sAud) && aAud === 200, 'ROLES (server): the audit trail is closed to students and open to an Admin', `${sAud} ${aAud}`);

  // ---------------------------------------------------------------- the browser, over real HTTP
  const browser = await chromium.launch();
  const errors: string[] = []; const external: string[] = [];
  try {
    const open = async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(String(e)));
      await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => { external.push(r.request().url()); return r.abort(); });
      await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
      return { ctx, page };
    };
    const login = async (page: Page, email: string) => { await page.waitForSelector('#loginEmail'); await page.fill('#loginEmail', email); await page.fill('#loginPassword', PASSWORD); await page.click('button[type=submit]'); await page.waitForFunction(() => location.pathname !== '/login', null, { timeout: 15000 }); };
    const spans = (type: string) => prisma.learningActivity.findMany({ where: { userId: stu.id, activityType: type as any }, orderBy: { startedAt: 'asc' } });

    // every image really loads when the REAL backend serves the React build (found 2026-11-13: files in Vite's public/ folder were answered with
    // index.html by the SPA fallback, so the logos were broken in React mode; they are now bundled under /assets/)
    {
      const imgs = async (page: Page) => page.evaluate(() => Array.from(document.images).map((i: any) => ({ src: i.currentSrc || i.src, ok: i.complete && i.naturalWidth > 0 })));
      const { ctx, page } = await open();
      await page.waitForSelector('#loginEmail'); await page.waitForLoadState('load');
      const onLogin = await imgs(page);
      check(onLogin.length >= 1 && onLogin.every((i) => i.ok), `IMAGES (real server, React mode): every image on the login page loads (${onLogin.length})`, JSON.stringify(onLogin.filter((i) => !i.ok)));
      await login(page, stu.email); await page.waitForSelector('nav[aria-label=Main]', { timeout: 15000 }); await page.waitForLoadState('load');
      const inApp = await imgs(page);
      check(inApp.length >= 1 && inApp.every((i) => i.ok), `IMAGES (real server, React mode): every image in the signed-in shell loads, the logo included (${inApp.length})`, JSON.stringify(inApp.filter((i) => !i.ok)));
      await ctx.close();
    }

    // roles in the browser
    for (const [who, u, path_, sel] of [['developer', dev, '/dev', '[data-testid=dev-console]'], ['admin', adm, '/dev', '[data-testid=dev-console]']] as const) {
      const { ctx, page } = await open(); await login(page, u.email);
      check(await page.waitForSelector(sel, { timeout: 15000 }).then(() => true).catch(() => false) && (await page.evaluate(() => location.pathname)) === path_ && (await page.textContent('[data-testid=dev-console]'))!.includes(who === 'admin' ? 'Admin console' : 'Developer console'), `ROLES (browser): a ${who} lands on the ${who === 'admin' ? 'Admin' : 'Developer'} console over real HTTP`);
      await ctx.close();
    }

    // StudyGuard
    const S = await open(); const p = S.page; await login(p, stu.email); await p.waitForSelector('#dashGreeting');
    // 1. practice, then in-app navigation
    await p.goto(`${base}/practice/${LL.id}?course=dsa`, { waitUntil: 'domcontentloaded' }); await p.waitForSelector('[data-testid=practice-quiz]');
    check(await until(async () => (await spans('PRACTICE')).filter((s) => !s.endedAt).length === 1), 'STUDYGUARD: opening practice starts a PRACTICE span');
    await p.waitForTimeout(2500);
    await p.click('a:has-text("Back to Learning Materials")'); await p.waitForSelector('[data-mat-id]');
    const pr = await spans('PRACTICE');
    check(await until(async () => !!(await spans('PRACTICE'))[0]?.endedAt) && ((await spans('PRACTICE'))[0].durationSeconds ?? 0) >= 2, 'STUDYGUARD: navigating away inside the app closes the span with its real duration', JSON.stringify(pr.map((x) => [x.endedAt, x.durationSeconds])));
    // 2. diagnostic quiz, then a RELOAD (the unload flush must reach the server)
    await p.goto(`${base}/diagnostic/dsa?start=1`, { waitUntil: 'domcontentloaded' }); await p.waitForSelector('[data-testid=diag-quiz]');
    check(await until(async () => (await spans('QUIZ')).filter((s) => !s.endedAt).length === 1), 'STUDYGUARD: opening the diagnostic starts a QUIZ span');
    await p.waitForTimeout(2200);
    const firstQuiz = (await spans('QUIZ'))[0];
    await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('[data-testid=diag-quiz]');
    check(await until(async () => !!(await prisma.learningActivity.findUnique({ where: { id: firstQuiz.id } }))?.endedAt, 8000), 'STUDYGUARD: a RELOAD closes the span (the keepalive flush on unload reaches the server)');
    const afterReload = await prisma.learningActivity.findUnique({ where: { id: firstQuiz.id } });
    check((afterReload?.durationSeconds ?? 0) >= 2, 'STUDYGUARD: the reloaded span kept its real active time', String(afterReload?.durationSeconds));
    check(await until(async () => (await spans('QUIZ')).filter((s) => !s.endedAt).length === 1), 'STUDYGUARD: the reloaded quiz starts exactly one new span (no duplicate)');
    // 3. leaving the site, then closing the tab
    await p.waitForTimeout(1500);
    await p.goto('about:blank');
    check(await until(async () => (await spans('QUIZ')).every((s) => !!s.endedAt), 8000), 'STUDYGUARD: leaving the page closes the open span');
    await p.goto(`${base}/diagnostic/dsa?start=1`, { waitUntil: 'domcontentloaded' }); await p.waitForSelector('[data-testid=diag-quiz]');
    await until(async () => (await spans('QUIZ')).filter((s) => !s.endedAt).length === 1);
    await p.close({ runBeforeUnload: true });
    check(await until(async () => (await spans('QUIZ')).every((s) => !!s.endedAt), 8000), 'STUDYGUARD: closing the tab closes the open span');
    const all = [...(await spans('QUIZ')), ...(await spans('PRACTICE'))];
    check(all.every((s) => !!s.endedAt && s.durationSeconds !== null), `STUDYGUARD: no span is left open (${all.length} spans, all closed with a duration)`);
    await S.ctx.close();

    check(errors.length === 0, 'no uncaught JavaScript errors', errors.slice(0, 3).join(' | '));
    check(external.every((u) => /fonts\.(googleapis|gstatic)\.com/.test(u)), 'NETWORK (browser): only the (blocked) web-font host was requested', external.filter((u) => !/fonts\./.test(u)).slice(0, 3).join(' '));
    check(calls.other.length === 0 && calls.ai === 0, 'NETWORK (server): no AI provider and no outside host was contacted', calls.other.slice(0, 3).join(' '));
  } finally { await browser.close(); server.close(); await prisma.$disconnect(); }
  console.log(`\n${passed} passed, ${failed} failed (LearnSight React cutover verification: Option A switch, StudyGuard over real HTTP, roles; real Chromium + real app + minova_test)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
