/**
 * END-TO-END: real Chromium + the real Express app + real `minova_test` PostgreSQL (no fake API). The browser's API calls are
 * forwarded unchanged to the real server. Drives the Developer Panel as a developer and proves a student never sees it, and that
 * a full developer session changes no student-facing table.
 * Run: npm run test:dev-exam:e2e
 */
import './integration/testEnv';
import http from 'http';
import path from 'path';
import type { AddressInfo } from 'net';
import { chromium } from 'playwright';
delete process.env.TIMED_ASSESSMENT_ENABLED;
process.env.DEV_TOOLS_ENABLED = 'true';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const C = require('../src/services/examConfig.service') as typeof import('../src/services/examConfig.service');

declare const window: any;
declare const document: any;
declare const courseIdCache: any;
declare const ActivityTracker: any;

let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// The page has blocking external resources (Tailwind script, web fonts). A transient stall there makes NAVIGATION itself time out
// before any assertion runs. Retrying only the navigation (never an assertion) keeps the test about the feature, not the CDN.
let navRetries = 0;
async function navigate(go: () => Promise<unknown>) {
  for (let attempt = 1; ; attempt++) {
    try { await go(); return; } catch (e) { if (attempt >= 3) throw e; navRetries++; }
  }
}
const subs = ['Insertion', 'Deletion', 'Searching', 'Traversal'];

async function fingerprint(except: string[]) {
  const tables = ((await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog') ORDER BY 1`)) as { tablename: string }[]).map((t) => t.tablename).filter((t) => !except.includes(t));
  const out: Record<string, string> = {};
  for (const t of tables) out[t] = ((await prisma.$queryRawUnsafe(`SELECT count(*)::text || ':' || coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '') AS f FROM "${t}" x`)) as { f: string }[])[0].f;
  return out;
}

async function main() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: connected to "${current_database}", not minova_test`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache();
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, r));
  const realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const course = await prisma.course.create({ data: { code: 'dsa', name: 'DSA' } });
  const topic = await prisma.topic.create({ data: { courseId: course.id, name: 'Linked Lists' } });
  for (let i = 0; i < 18; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `MCQ ${i}`, difficulty: 'EASY', questionType: 'MCQ', subtopic: subs[i % 4], options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `opt ${l}` })), correctAnswer: ['A', 'B', 'C', 'D'][i % 4], maxScore: 1 } });
  for (let i = 0; i < 6; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `SA ${i}`, difficulty: 'EASY', questionType: 'SHORT_ANSWER', subtopic: subs[i % 4], options: [], correctAnswer: '', expectedConcepts: ['alpha concept', 'beta concept'], maxScore: 2 } });
  for (let i = 0; i < 6; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `PS ${i}`, difficulty: 'EASY', questionType: 'PROBLEM_SOLVING', subtopic: subs[i % 4], options: [], correctAnswer: '', expectedConcepts: ['step one', 'step two'], maxScore: 4 } });
  const mk = async (tag: string, role?: string) => { const u = await prisma.user.create({ data: { name: tag, studentId: 'E2E-' + tag, email: `${tag}@example.test`, passwordHash: 'x' } }); if (role) await prisma.userRole.create({ data: { userId: u.id, role } }); return { u, token: signToken({ userId: u.id, email: u.email }) }; };
  const dev = await mk('dev', 'DEVELOPER');
  const student = await mk('stud');

  const browser = await chromium.launch();
  const apiCalls: string[] = [];
  async function session(token: string, viewport = { width: 1280, height: 900 }) {
    const page = await (await browser.newContext({ viewport })).newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('dialog', (d) => d.accept());
    await page.addInitScript((t) => { (window as any).__API_BASE__ = 'http://api.test/api'; (window as any).__LEGACY_STUDENT_UI__ = true; localStorage.setItem('adaptive_learning_path_token', t); }, token);
    await page.route('http://api.test/**', async (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
      const u = new URL(req.url());
      apiCalls.push(`${req.method()} ${u.pathname}`);
      const r = await fetch(realBase + u.pathname + u.search, { method: req.method(), headers: { 'content-type': 'application/json', authorization: req.headers()['authorization'] || '' }, body: req.postData() || undefined });
      route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() });
    });
    // the page loads CDN styles/fonts; the test only needs the DOM, so it must not depend on those finishing
    await navigate(() => page.goto('file:///' + path.join(__dirname, '../../frontend/index.html').replace(/\\/g, '/'), { waitUntil: 'domcontentloaded', timeout: 20000 }));
    await page.waitForLoadState('load', { timeout: 45000 }).catch(() => undefined); // let the page's own load handlers run when the network allows; never fail on a slow CDN
    await page.waitForLoadState('domcontentloaded');
    await page.evaluate((cid) => { for (const k of ['dsa', 'oop', 'spl', 'os', 'ca', 'dbms']) courseIdCache[k] = cid; ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined; }, course.id);
    return { page, errors };
  }
  const openHub = async (page: any) => { await page.evaluate((id: string) => (window as any).openAssessmentHub('dsa', id, 'Linked Lists'), topic.id); await sleep(700); };
  const click = (page: any, sel: string) => page.evaluate((s: string) => (document.querySelector(s) as any).click(), sel);
  const text = (page: any, sel: string) => page.evaluate((s: string) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim(), sel);
  // grading of written answers falls back after the mocked AI host fails (with retries), so wait for the result instead of a fixed sleep
  const waitVisible = async (page: any, id: string, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await page.evaluate((i: string) => { const e = document.getElementById(i); return !!e && !e.classList.contains('hidden'); }, id)) return true; await sleep(200); } return false; };
  const visible = (page: any, id: string) => page.evaluate((i: string) => { const e = document.getElementById(i); return !!e && !e.classList.contains('hidden'); }, id);

  // ===== STUDENT =====
  const S = await session(student.token);
  apiCalls.length = 0;
  await openHub(S.page);
  check((await S.page.evaluate(() => document.getElementById('examDevPanel')!.children.length)) === 0, 'student (real backend): no developer panel');
  check(!apiCalls.some((c) => c.includes('/dev/exam')), 'student: the page never calls /dev/exam');
  check((await S.page.evaluate((u: string) => fetch(u + '/api/dev/exam/me', { headers: { Authorization: 'Bearer ' + (localStorage.getItem('adaptive_learning_path_token') || '') } }).then((r) => r.status).catch(() => -1), realBase)) !== 200, 'student calling the developer API directly is refused');
  check(S.errors.length === 0, 'student: no page errors', S.errors.join('|'));

  // ===== DEVELOPER =====
  const before = await fingerprint(['ExamAttempt', 'DevExamOverride']);
  const D = await session(dev.token);
  await openHub(D.page);
  check(await D.page.evaluate(() => !!document.getElementById('examDevDetails')), 'developer (real backend): the panel appears');
  await click(D.page, '#examDevDetails summary'); await sleep(600);
  check(/locked/.test(await text(D.page, '#examDevPreview')) && /MCQ 18, short 6, problem 6/.test(await text(D.page, '#examDevPreview')), 'preview shows the real locked state and the real question counts');
  await D.page.evaluate(() => { (document.getElementById('examDevTimer') as any).value = '30'; (document.getElementById('examDevMcq') as any).value = '6'; (document.getElementById('examDevSa') as any).value = '2'; (document.getElementById('examDevPs') as any).value = '2'; });
  await click(D.page, '#examDevStart'); await sleep(700);
  check(!(await visible(D.page, 'examView')) && /locked/i.test(await text(D.page, '#examDevMsg')), 'starting while locked is refused by the real server, with a hint');
  await click(D.page, '#examDevUnlock'); await sleep(600);
  check(/active until/.test(await text(D.page, '#examDevPreview')), 'Unlock for testing: the real server created the override');
  check((await prisma.devExamOverride.count({ where: { userId: dev.u.id } })) === 1, '... one row in DevExamOverride');
  await click(D.page, '#examDevStart'); await sleep(900);
  check(await visible(D.page, 'examView') && await visible(D.page, 'examDevBanner') && await visible(D.page, 'examDevBar'), 'Start test attempt: the exam opens with the Developer banner and toolbar');
  check((await D.page.evaluate(() => document.querySelectorAll('#examChips > *').length)) === 10, 'the test attempt has the 10 requested questions');
  await click(D.page, '[data-dev-fill="p80"]'); await sleep(900);
  const saved = await prisma.examAttempt.findFirstOrThrow({ where: { userId: dev.u.id, isDevTest: true }, orderBy: { createdAt: 'desc' } });
  check(Object.keys(saved.savedAnswers as object).length > 0, 'Auto-fill: answers were saved on the real server', JSON.stringify(Object.keys(saved.savedAnswers as object).length));
  await click(D.page, '#examDevExpire');
  check(await waitVisible(D.page, 'examResultView'), 'Expire now: the result screen opens');
  check(/Developer test attempt - not counted/.test(await text(D.page, '#examResultView')), 'the result carries the Developer banner');
  const row = await prisma.examAttempt.findUniqueOrThrow({ where: { id: saved.id } });
  check(row.status === 'completed' && row.submitReason === 'AUTO_SUBMITTED_TIMEOUT' && row.isDevTest === true, 'the real engine auto-submitted it on timeout, flagged isDevTest');

  // second attempt, submitted by hand through the normal Submit button
  await openHub(D.page);
  await click(D.page, '#examDevDetails summary'); await sleep(200);
  if (!(await D.page.evaluate(() => (document.getElementById('examDevDetails') as any).open))) await click(D.page, '#examDevDetails summary');
  await D.page.evaluate(() => { (document.getElementById('examDevTimer') as any).value = '300'; (document.getElementById('examDevMcq') as any).value = '5'; (document.getElementById('examDevSa') as any).value = '0'; (document.getElementById('examDevPs') as any).value = '0'; });
  await click(D.page, '#examDevStart'); await sleep(900);
  await click(D.page, '[data-dev-fill="all"]'); await sleep(900);
  await click(D.page, '#examSubmitBtn'); await sleep(300);
  await click(D.page, '#examSubmitModal [onclick="confirmExamSubmit()"]');
  check(await waitVisible(D.page, 'examResultView') && /100/.test(await text(D.page, '#examResultView')), 'manual Submit after Auto-fill (all correct) shows a 100 % result');
  check(/Developer test attempt - not counted/.test(await text(D.page, '#examResultView')), 'the manual-submit result also carries the banner');

  // refresh keeps working
  await navigate(() => D.page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 }));
  await D.page.waitForLoadState('load', { timeout: 45000 }).catch(() => undefined);
  await D.page.evaluate((cid: string) => { for (const k of ['dsa', 'oop', 'spl', 'os', 'ca', 'dbms']) courseIdCache[k] = cid; ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined; }, course.id);
  await openHub(D.page);
  check(await D.page.evaluate(() => !!document.getElementById('examDevDetails')), 'after a browser refresh the panel is rebuilt from the server');
  const stud = await prisma.examAttempt.count({ where: { userId: dev.u.id, isDevTest: false } });
  check(stud === 0, "the developer's real exam record has no attempts (test attempts are separate)");

  // reset
  const devRows = await prisma.examAttempt.count({ where: { userId: dev.u.id, isDevTest: true } });
  await click(D.page, '#examDevDetails summary'); await sleep(200);
  if (!(await D.page.evaluate(() => (document.getElementById('examDevDetails') as any).open))) await click(D.page, '#examDevDetails summary');
  await click(D.page, '#examDevReset'); await sleep(900);
  check(new RegExp(`Removed ${devRows} test attempt`).test(await text(D.page, '#examDevMsg')) && (await prisma.examAttempt.count({ where: { isDevTest: true } })) === 0, `Reset removed exactly the ${devRows} test attempts`);
  await click(D.page, '#examDevRestore'); await sleep(600);
  check((await prisma.devExamOverride.count({ where: { userId: dev.u.id } })) === 0, 'Restore locked state removed the override');

  // ===== ISOLATION =====
  const after = await fingerprint(['ExamAttempt', 'DevExamOverride']);
  const changed = Object.keys(before).filter((t) => before[t] !== after[t]);
  check(changed.length === 0, `a full browser session of developer testing changed none of the other ${Object.keys(before).length} tables`, changed.join(','));
  for (const t of ['TopicMastery', 'TopicExamResult', 'LearningPath']) check(after[t].startsWith('0:'), `${t} is still empty`);
  check(D.errors.length === 0, 'developer: no page errors', D.errors.join('|'));

  // ===== PHONE LAYOUT, real data =====
  const P = await session(dev.token, { width: 375, height: 800 });
  await openHub(P.page);
  await click(P.page, '#examDevDetails summary'); await sleep(700);
  const dims = await P.page.evaluate(() => { const box = document.getElementById('examDevDetails')!; const iw = window.innerWidth; const out = [box, ...Array.from(box.querySelectorAll('*'))].filter((e: any) => e.getBoundingClientRect().right > iw + 1 || e.getBoundingClientRect().left < -1); return { iw, overflowing: out.slice(0, 3).map((e: any) => e.tagName + '#' + e.id) }; });
  check(dims.overflowing.length === 0, 'phone width (375 px): the open developer panel and everything inside it fit the screen, real data', JSON.stringify(dims));

  await browser.close();
  server.close();
  console.log(`\n${passed} passed, ${failed} failed (developer panel end to end: real Chromium + real backend + minova_test; navigation retries: ${navRetries})`);
  await prisma.$disconnect();
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
