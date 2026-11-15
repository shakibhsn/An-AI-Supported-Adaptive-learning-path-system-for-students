/**
 * DEVELOPER CONSOLE and COURSE-LEVEL EXAM LAYOUT: real Chromium + the CURRENT frontend/index.html + the real Express app + minova_test. The pages boot the
 * way a real visit does (token in storage, GET /auth/me decides the interface). Run: npx tsx tests/v2/developerConsoleAndExamLayout.test.ts
 */
import '../integration/testEnv';
process.env.COURSE_EXAM_V2_ENABLED = 'true';
process.env.V2_RATE_MUTATE = '5000'; process.env.V2_RATE_SAVE = '5000';   // production defaults are 60 / 120 per minute; the tests make far more calls than a student would
process.env.VERIFIER_EXCEPTION_ENABLED = 'true';
process.env.GRADING_RPM_BUDGET = '1000'; process.env.GRADING_TPM_BUDGET = '10000000'; process.env.GRADING_WORKER_CONCURRENCY = '4'; process.env.GROQ_MAX_CONCURRENT = '10';
delete process.env.TIMED_ASSESSMENT_ENABLED;
import http from 'http';
import path from 'path';
import type { AddressInfo } from 'net';
import { chromium, Browser, Page } from 'playwright';
import { FULL_ANSWER, rubricAwareProvider, rubricForMarks } from './fixtures';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rt = require('../../src/services/v2/runtime') as typeof import('../../src/services/v2/runtime');

declare const getComputedStyle: any; declare const location: any; declare const localStorage: any; declare const window: any; declare const document: any; declare const courseIdCache: any; declare const ActivityTracker: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const checklist = { stemCorrect: true, inOutline: true, solutionCorrect: true, rubricSumsToMarks: true, difficultyAppropriate: true, noDuplicate: true, timeReasonable: true, noAnswerLeak: true };
let realBase = '';
async function api(method: string, p: string, token: string, body?: unknown) {
  const res = await fetch(realBase + '/api' + p, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json: any = null; try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
}
const mkUser = async (tag: string, role?: 'DEVELOPER' | 'ADMIN') => {
  const user = await prisma.user.create({ data: { name: tag, studentId: 'U' + tag, email: `${tag.toLowerCase()}@example.test`, passwordHash: 'x' } });
  if (role) await prisma.userRole.create({ data: { userId: user.id, role } });
  return { id: user.id, token: signToken({ userId: user.id, email: user.email }) };
};
let navRetries = 0;
async function navigate(go: () => Promise<unknown>) { for (let a = 1; ; a++) { try { await go(); return; } catch (e) { if (a >= 3) throw e; navRetries++; } } }
const pageErrors: string[] = [];

type Override = { re: RegExp; status: number; body: unknown };
async function openPage(browser: Browser, token: string, width = 1280) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage(); const overrides: Override[] = [];
  const dialogs: string[] = []; let promptAnswer = 'a clear written reason';
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('dialog', async (d) => { dialogs.push(d.message()); if (d.type() === 'prompt') await d.accept(promptAnswer); else await d.accept(); });
  await page.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; (window as any).__COURSE_EXAM_CARD__ = true; });
  await page.route('http://api.test/**', async (route) => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname + u.search;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const ov = overrides.find((o) => o.re.test(p));
    if (ov) return route.fulfill({ status: ov.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(ov.body) });
    const r = await fetch(realBase + p, { method: req.method(), headers: { 'Content-Type': 'application/json', ...(req.headers().authorization ? { Authorization: req.headers().authorization } : {}) }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : (req.postData() || undefined) });
    return route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() });
  });
  await navigate(() => page.goto('file:///' + path.join(__dirname, '../../../frontend/index.html').replace(/\\/g, '/')));
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate((t) => {
    (window as any).getAuthToken = () => t;
    for (const k of ['dsa', 'oop']) (window as any).__ids = (window as any).__ids || {};
    ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined;
  }, token);
  return { page, ctx, overrides, dialogs, setPrompt: (s: string) => { promptAnswer = s; } };
}
async function showHub(page: Page, courseKey: string, courseId: string) {
  await page.evaluate(async ([k, id]) => { courseIdCache[k] = id; (window as any).switchScreen('s19'); await (window as any).renderAssessmentsHub(k); }, [courseKey, courseId]);
  await page.waitForFunction(() => { const b = document.getElementById('assessmentsHubBody'); return b && !/Loading/.test(b.textContent || '') ; });
  await sleep(400);   // lets the course-exam card finish its own requests
}
const text = (page: Page, sel: string) => page.evaluate((s) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim(), sel);
const exists = (page: Page, sel: string) => page.evaluate((s) => !!document.querySelector(s), sel);
const visible = (page: Page, id: string) => page.evaluate((i) => { const e = document.getElementById(i); return !!e && !e.classList.contains('hidden') && e.offsetParent !== null; }, id);
const waitFor = async (page: Page, sel: string, ms = 8000) => { await page.waitForSelector(sel, { timeout: ms }); };
const click = (page: Page, sel: string) => page.evaluate((s) => (document.querySelector(s) as any).click(), sel);
async function tickUntil(cond: () => Promise<boolean>, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { await rt.tickV2(); if (await cond()) return true; await sleep(500); } return false; }

async function main() {
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  rt.resetV2Ready(); if (!(await rt.v2Ready(true))) throw new Error('v2 tables missing in minova_test');
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const dev1 = await mkUser('Dev1', 'DEVELOPER'), dev2 = await mkUser('Dev2', 'DEVELOPER'), admin = await mkUser('Adm1', 'ADMIN');
  const s1 = await mkUser('Stu1'), s2 = await mkUser('Stu2'), s3 = await mkUser('Stu3');
  const dsa = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures' } }), oop = await prisma.course.create({ data: { code: 'OOP', name: 'Object Oriented Programming' } });
  const t1 = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Graph Traversal' } }), t2 = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Hash Tables' } });
  const o1 = await prisma.topic.create({ data: { courseId: oop.id, name: 'Encapsulation' } });

  // ---- seed a published question pool through the real API
  const mk = async (tok: string, topic: string, type: string, marks: number, i: number) => (await api('POST', '/dev/question-bank/questions', tok, { courseCode: 'DSA', topicId: topic, questionType: type, stem: `UI ${topic.slice(-4)} ${type} ${i}: explain the concept clearly.`, difficulty: 'MEDIUM', marks, expectedMinutes: type === 'PROBLEM_SOLVING' ? 3 : 1.5, rubric: rubricForMarks(marks) })).json.versionId as string;
  const pool: string[] = [];
  for (const [t, type, marks, n] of [[t1.id, 'PROBLEM_SOLVING', 5, 2], [t2.id, 'PROBLEM_SOLVING', 5, 2], [t1.id, 'SHORT_ANSWER', 2, 2], [t2.id, 'SHORT_ANSWER', 2, 2]] as const)
    for (let i = 0; i < n; i++) { const v = await mk(dev1.token, t, type, marks, i); pool.push(v); await api('POST', `/dev/question-bank/versions/${v}/verify`, dev2.token, { outcome: 'APPROVED', checklist }); await api('POST', `/dev/question-bank/versions/${v}/outline`, dev2.token, { status: 'IN_OUTLINE', ref: 'Week 4' }); await api('POST', `/dev/question-bank/versions/${v}/publish`, dev2.token); }
  await api('PUT', '/dev/course-exams/DSA/topics', dev1.token, { topicIds: [t1.id, t2.id] });
  await api('PUT', '/dev/course-exams/DSA/config', dev1.token, { enabled: true, durationSeconds: 1800, minPoolDepth: 2, structure: { sections: [{ type: 'PROBLEM_SOLVING', count: 2, marksEach: 5, expectedMinutes: 3 }, { type: 'SHORT_ANSWER', count: 2, marksEach: 2, expectedMinutes: 1.5 }] } });
  rt.setGradingProviderForTests(rubricAwareProvider());
  const unlock = async (userId: string) => { for (const t of [t1.id, t2.id]) for (const [d, p] of [['EASY', 90], ['MEDIUM', 90], ['HARD', 40]] as const) await prisma.assessmentAttempt.create({ data: { userId, courseId: dsa.id, topicId: t, difficulty: d, questionIds: [], status: 'completed', percentage: p } }); };

  const browser = await chromium.launch();
  const mkBooted = async (token: string, width = 1280) => {
    // like a real visit: the token is in storage BEFORE the page loads, so the page bootstraps itself (GET /auth/me decides the interface)
    const ctx = await browser.newContext({ viewport: { width, height: 900 } }); const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(String(e))); page.on('dialog', (d) => d.accept());
    await page.addInitScript((t) => { (window as any).__API_BASE__ = 'http://api.test/api'; (window as any).__COURSE_EXAM_CARD__ = true; localStorage.setItem('adaptive_learning_path_token', t); }, token);
    await page.route('http://api.test/**', async (route) => {
      const req = route.request(); const u = new URL(req.url()); const p = u.pathname + u.search;
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
      const r = await fetch(realBase + p, { method: req.method(), headers: { 'Content-Type': 'application/json', ...(req.headers().authorization ? { Authorization: req.headers().authorization } : {}) }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData() ?? undefined });
      return route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() });
    });
    await navigate(() => page.goto('file:///' + path.join(__dirname, '../../../frontend/index.html').replace(/\\/g, '/'))); await page.waitForLoadState('domcontentloaded');
    return { page, ctx };
  };
  const activeScreen = (page: Page) => page.evaluate(() => (document.querySelector('.screen-view.active') as any)?.id || '');
  const bodyHas = (page: Page, cls: string) => page.evaluate((c) => document.body.classList.contains(c), cls);
  const shown = (page: Page, sel: string) => page.evaluate((s) => { const e = document.querySelector(s) as any; return !!e && getComputedStyle(e).display !== 'none' && e.offsetParent !== null; }, sel);
  const sections = ['overview', 'readiness', 'bank', 'queue', 'config', 'grading', 'practice', 'testing', 'audit'];
  const navTo = async (page: Page, k: string) => { await page.evaluate((x) => (document.querySelector(`#devNav [data-dev-sec="${x}"]`) as any).click(), k); await sleep(900); };
  const offSnap = async () => JSON.stringify(((await prisma.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "AssessmentAttempt") a, (SELECT count(*)::int FROM "TopicMastery") m, (SELECT count(*)::int FROM "CourseExamResult") r, (SELECT count(*)::int FROM "UserRole") roles`)) as any[])[0]);

  try {
    const s4 = await mkUser('Stu4');
    const baseline = await offSnap();
    await unlock(s1.id);                                                    // s1: every topic done (eligible); s2/s3: nothing; s4: all but one Hard
    for (const t of [t1.id]) for (const [d, p] of [['EASY', 90], ['MEDIUM', 90], ['HARD', 40]] as const) await prisma.assessmentAttempt.create({ data: { userId: s4.id, courseId: dsa.id, topicId: t, difficulty: d, questionIds: [], status: 'completed', percentage: p } });
    for (const [d, p] of [['EASY', 90], ['MEDIUM', 90]] as const) await prisma.assessmentAttempt.create({ data: { userId: s4.id, courseId: dsa.id, topicId: t2.id, difficulty: d, questionIds: [], status: 'completed', percentage: p } });   // t2 Hard missing
    const base4 = await offSnap();

    // =============================================================== DEVELOPER: own interface
    const D = await mkBooted(dev1.token); const dp = D.page;
    await dp.waitForFunction(() => document.querySelector('.screen-view.active')?.id === 'sDev', null, { timeout: 15000 });
    check((await activeScreen(dp)) === 'sDev' && (await bodyHas(dp, 'dev-mode')), 'DEV: logging in with the Developer account lands on the Developer console, not the student dashboard');
    check(/Developer console/i.test(await text(dp, '#devModeBadge')) && await shown(dp, '#devModeBadge'), 'DEV: the header carries a Developer console badge');
    check(!(await shown(dp, '#studentNav')) && !(await shown(dp, '#globalBackBtn')) && !(await shown(dp, '#askAiChip')), 'DEV: the student navigation (Dashboard, Course Overview, Practice Hub, Materials, Assessments, ...) is not shown');
    check(!(await dp.evaluate(() => !!document.querySelector('#s02.active, #s19.active, #s09.active'))) && !/Welcome back|Student Overview/i.test(await text(dp, '#sDev')), 'DEV: no student dashboard, learning material or assessment-taking screen is the Developer\'s main view');
    check(/Question bank, exams, testing sessions and grading/.test(await text(dp, '#devConsole h1')), 'DEV: the console has its own title and purpose');
    const navNames = await dp.evaluate(() => Array.from(document.querySelectorAll('#devNav button')).map((b: any) => b.textContent.trim()));
    check(navNames.length === 10 && /Final Test review/.test(navNames.join()) && /Overview/.test(navNames[0]) && /Question bank/.test(navNames.join()) && /Verification queue/.test(navNames.join()) && /Testing sessions/.test(navNames.join()) && /Audit logs/.test(navNames.join()) && /Grading and AI/.test(navNames.join()) && /Courses, topics and exam/.test(navNames.join()), 'DEV: the console navigation lists overview, coverage, question bank, verification queue, courses/topics/exam, grading and AI, Final Test review, practice run, testing sessions and audit logs', navNames.join(' | '));
    await sleep(800);
    check((await dp.evaluate(() => document.querySelectorAll('#devOverviewCards > div').length)) === 4 && /Question bank/.test(await text(dp, '#devCardBank')) && /Course final exam/.test(await text(dp, '#devCardExam')) && /Grading and AI/.test(await text(dp, '#devCardGrading')) && /Testing sessions/.test(await text(dp, '#devCardTesting')), 'DEV: the Overview shows question bank, course exam, grading/AI and testing-session status');
    check(/Queued/.test(await text(dp, '#devCardGrading')) && /Budgets per minute/.test(await text(dp, '#devCardGrading')) && /Recent audit entries/.test(await text(dp, '#devRecent')), 'DEV: the Overview shows AI grading status and recent audit entries');

    if (process.env.SHOTS) await dp.screenshot({ path: process.env.SHOTS + '/dev_overview.png' });
    // every section loads without an error message
    const markers: Record<string, string> = { readiness: '#cxReadyState', bank: '#cxQTopic', queue: '#cxQTopic', config: '#cxCfgDur', grading: '#cxGradingStats', practice: '#cxPracticeStart', testing: '#cxGrantForm', audit: '#cxAuditOut' };
    for (const k of sections.slice(1)) {
      await navTo(dp, k);
      const okSec = await exists(dp, markers[k]) && !(await text(dp, '#cxDevMsg')).length && (await dp.evaluate(() => document.querySelector('#devNav [aria-current="page"]')?.getAttribute('data-dev-sec'))) === k;
      check(okSec, `DEV tab "${k}": opens inside the console, is marked current and shows its content without an error`, await text(dp, '#cxDevMsg'));
    }
    check(/Audit logs - DSA/.test(await text(dp, '#devSectionTitle')), 'DEV: the section title follows the selected section and course');
    // course switch is dynamic (no hardcoded course)
    const courseOpts = await dp.evaluate(() => Array.from((document.getElementById('devCourseSel') as any).options).map((o: any) => o.textContent));
    check(courseOpts.length >= 2 && courseOpts.includes('DSA') && courseOpts.includes('OOP'), 'DEV: the course selector is built from the existing courses (' + courseOpts.join(', ') + ')');
    await dp.selectOption('#devCourseSel', 'oop'); await sleep(900);
    check(/OOP/.test(await text(dp, '#devSectionTitle')), 'DEV: switching the course reloads the section for that course');
    await dp.selectOption('#devCourseSel', 'dsa'); await navTo(dp, 'overview');

    // practice run starts inside the console and returns to it
    await navTo(dp, 'practice'); await click(dp, '#cxPracticeStart'); await waitFor(dp, '#cxPracticeBanner');
    check(await shown(dp, '#courseExamView') && !(await shown(dp, '#devConsole')), 'DEV: a practice run opens inside the console area (the console navigation is hidden while the exam is on screen)');
    // leave the practice run through the in-page back path
    await dp.evaluate(() => (window as any).cxLeave()); await sleep(700);
    check(await shown(dp, '#devConsole') && !(await shown(dp, '#courseExamView')), 'DEV: leaving the practice run returns to the Developer console');

    // navigation guards
    await dp.evaluate(() => { location.hash = '#s19'; }); await sleep(500);
    check((await activeScreen(dp)) === 'sDev', 'DEV: typing a student screen address (#s19) does not leave the Developer console');
    await dp.evaluate(() => (window as any).switchScreen('s02')); await sleep(300);
    check((await activeScreen(dp)) === 'sDev', 'DEV: switchScreen to a student screen is redirected to the console');
    await dp.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }); await dp.waitForFunction(() => document.querySelector('.screen-view.active')?.id === 'sDev', null, { timeout: 15000 });
    check(await bodyHas(dp, 'dev-mode') && (await text(dp, '#devSectionTitle')).length > 0, 'DEV: after a page refresh the Developer interface is restored');
    await dp.goBack().catch(() => undefined); await sleep(600);
    check((await activeScreen(dp)) === 'sDev' || (await activeScreen(dp)) === 's01', 'DEV: browser Back never exposes a student screen to the Developer', await activeScreen(dp));
    // logout
    await dp.evaluate(() => (window as any).handleLogout()); await sleep(900);
    check((await activeScreen(dp)) === 's01' && !(await bodyHas(dp, 'dev-mode')) && !(await shown(dp, '#devModeBadge')), 'DEV: logout returns to the login screen and removes the Developer interface');
    check((await dp.evaluate(() => localStorage.getItem('adaptive_learning_path_token'))) === null, 'DEV: logout clears the stored session');
    await D.ctx.close();

    // =============================================================== STUDENT: no Developer interface, however they try
    const S = await mkBooted(s3.token); const sp = S.page;
    await sp.waitForFunction(() => /^s(02|15)$/.test(document.querySelector('.screen-view.active')?.id || ''), null, { timeout: 15000 });
    check(!(await bodyHas(sp, 'dev-mode')) && (await activeScreen(sp)) !== 'sDev' && await shown(sp, '#studentNav'), 'STUDENT: the student dashboard and student navigation are shown');
    check(!(await shown(sp, '#devModeBadge')) && (await sp.evaluate(() => document.getElementById('devConsole')!.children.length)) === 0, 'STUDENT: no Developer badge and the Developer console is empty');
    await sp.evaluate(() => { location.hash = '#sDev'; (window as any).switchScreen('sDev'); }); await sleep(500);
    check((await activeScreen(sp)) !== 'sDev', 'STUDENT: opening the Developer address (#sDev / switchScreen) is redirected away');
    await sp.evaluate(() => { (window as any).cxApplyRole({ role: 'DEVELOPER' }); (window as any).switchScreen('sDev'); }); await sleep(1200);
    check((await activeScreen(sp)) === 'sDev' && /does not have Developer access/.test(await text(sp, '#cxDevPane')), 'STUDENT: even if the page is tampered with in the browser, the server refuses (the console shows no Developer data)', await text(sp, '#cxDevPane'));
    const dRoutes = [await (await fetch(realBase + '/api/dev/audit', { headers: { Authorization: 'Bearer ' + s3.token } })).status, await (await fetch(realBase + '/api/dev/grading/stats', { headers: { Authorization: 'Bearer ' + s3.token } })).status, await (await fetch(realBase + '/api/dev/testing-overrides', { headers: { Authorization: 'Bearer ' + s3.token } })).status, await (await fetch(realBase + '/api/dev/question-bank/questions?course=DSA', { headers: { Authorization: 'Bearer ' + s3.token } })).status];
    check(dRoutes.every((c) => c === 404), 'STUDENT: a role-less account gets 404 from every Developer route', dRoutes.join(','));
    await S.ctx.close();

    // =============================================================== STUDENT: one Course Final Exam per course, at the bottom; topics have only Easy/Medium/Hard
    const hubOf = async (token: string, course: string, id: string) => { const b = await mkBooted(token); await b.page.waitForFunction(() => /^s(02|15)$/.test(document.querySelector('.screen-view.active')?.id || ''), null, { timeout: 15000 }); await b.page.evaluate(async ([k]) => { (window as any).switchScreen('s19'); await (window as any).renderAssessmentsHub(k); }, [course]); await b.page.waitForFunction(() => { const x = document.getElementById('assessmentsHubBody'); return x && !/Loading/.test(x.textContent || ''); }); await sleep(1000); return b; };
    const H = await hubOf(s2.token, 'dsa', dsa.id); const hp = H.page;
    const hubText = await text(hp, '#assessmentsHubBody');
    check((await hp.evaluate(() => document.querySelectorAll('#assessmentsHubBody #cxCard').length)) === 1 && (hubText.match(/DSA Course Final Exam/g) || []).length === 1, 'EXAM: exactly one "DSA Course Final Exam" section is shown');
    check(!/Full Topic Exam/i.test(hubText) && !/topic final exam/i.test(hubText), 'EXAM: no per-topic Final Exam appears in the course topic list');
    const order = await hp.evaluate(() => { const b = document.getElementById('assessmentsHubBody')!; return Array.from(b.children).map((c: any) => c.id || (c.querySelector('h3')?.textContent || '').trim()); });
    check(order.indexOf('courseExamCard') > order.findIndex((x: string) => /Topic Assessments/.test(x)), 'EXAM: the course-level section comes after the topic list', JSON.stringify(order));
    const topicRowsCount = await hp.evaluate(() => document.querySelectorAll('[data-open-assess-topic]').length);
    check(topicRowsCount === 2 && /Easy/.test(hubText) && /Medium/.test(hubText) && /Hard/.test(hubText), 'EXAM: each topic row shows only its Easy, Medium and Hard progress (' + topicRowsCount + ' topics)');
    check((await text(hp, '#cxBadge')) === 'Locked' && /Graph Traversal: Easy 80%\+, Medium 85%\+, Hard submitted/.test(await text(hp, '#cxPrereq')) && /Hash Tables: Easy 80%\+, Medium 85%\+, Hard submitted/.test(await text(hp, '#cxPrereq')), 'EXAM: with nothing done the course exam is clearly Locked and lists what each topic still needs');
    if (process.env.SHOTS) await hp.screenshot({ path: process.env.SHOTS + '/student_hub.png', fullPage: true });
    // open a topic: Easy / Medium / Hard only, no exam card
    await hp.evaluate(([id, name]) => (window as any).openAssessmentHub('dsa', id, name), [t1.id, 'Graph Traversal']); await sleep(1500);
    const topicText = await hp.evaluate(() => (document.querySelector('.screen-view.active') as any).innerText.replace(/\s+/g, ' '));   // visible text only (the retired exam sub-view stays hidden in the page)
    check(/Easy/.test(topicText) && /Medium/.test(topicText) && /Hard/.test(topicText), 'TOPIC: the topic page offers Easy, Medium and Hard assessments');
    await hp.waitForFunction(() => /Final Test/.test(document.getElementById('examCard')?.textContent || ''), null, { timeout: 15000 }).catch(() => undefined);
    check(!/Full Topic Exam/i.test(topicText) && /Final Test/.test(await hp.evaluate(() => document.getElementById('examCard')?.textContent || '')), 'TOPIC: the topic page shows its own Final Test card below Easy / Medium / Hard (no course-wide exam)');
    await H.ctx.close();
    // partially complete (one Hard missing): still locked, names the topic
    const P = await hubOf(s4.token, 'dsa', dsa.id);
    check((await text(P.page, '#cxBadge')) === 'Locked' && /Hash Tables: Hard submitted/.test(await text(P.page, '#cxPrereq')) && !/Graph Traversal:/.test(await text(P.page, '#cxPrereq')), 'EXAM: with one topic\'s Hard still missing the course exam stays Locked and names exactly that topic');
    await P.ctx.close();
    // everything done: unlocked
    const U = await hubOf(s1.token, 'dsa', dsa.id);
    check((await text(U.page, '#cxBadge')) === 'Available' && await exists(U.page, '#cxStartBtn') && !(await exists(U.page, '#cxPrereq')), 'EXAM: once Easy 80+, Medium 85+ and Hard are done on every topic the course exam is Available');
    check(!/Full Topic Exam/i.test(await text(U.page, '#assessmentsHubBody')), 'EXAM: an eligible student also sees no per-topic Final Exam');
    await U.ctx.close();
    // a course without a configured exam: no exam section at all (fails closed), no per-topic exam either
    const O = await hubOf(s1.token, 'oop', oop.id);
    check(!(await exists(O.page, '#cxCard')) && !/Final Exam/i.test(await text(O.page, '#assessmentsHubBody')), 'EXAM: a course whose exam is not configured shows no Final Exam of any kind');
    await O.ctx.close();

    check((await offSnap()) === base4, 'ISOLATION: viewing everything changed no official attempt, mastery, result or role');
    check(baseline !== undefined && pageErrors.filter((e) => !/tailwind/i.test(e)).length === 0, 'no uncaught page errors', pageErrors.slice(0, 3).join(' | '));
  } finally { await browser.close(); server.close(); await prisma.$disconnect(); }
  console.log(`\n${passed} passed, ${failed} failed (Developer console + one Course Final Exam per course; real Chromium + real app + minova_test; navigation retries: ${navRetries})`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.log('FAIL: crash ' + (e.stack || e)); process.exit(1); });
