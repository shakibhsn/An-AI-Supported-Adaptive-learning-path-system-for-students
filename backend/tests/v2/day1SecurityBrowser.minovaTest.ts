/**
 * DAY 1 / PHASE 2: SECURITY and AUTHENTICATION, real Chromium + the BUILT frontend-react/dist + the real Express app + `minova_test`. No AI provider is
 * contacted (the tutor reply is mocked, and is hostile on purpose).
 *  1. API: no token, garbage token, tampered signature, expired token -> 401; a student on the Developer / question-bank / grading / audit / testing
 *     APIs -> denied (never 200); a Developer on an Admin-only action -> denied; a forged role claim in a token changes nothing (the role is read from the database).
 *  2. XSS: course / topic / material / diagnostic / practice / book / user-name / tutor-reply fields carry script payloads. Nothing runs, text such as
 *     "<vector>" and "a < b" is shown literally, javascript: / data: links are never linked.
 *  3. Authentication in the browser: login, refresh keeps the session, logout, signed-out visitors never see the student navigation, a bad token returns
 *     to the login page with the "session expired" notice and without a redirect loop, a mid-session expiry does the same and leaves no protected text
 *     on screen, role routing (a student cannot open /dev, a Developer is sent to /dev).
 * Run (after `npm run build` in frontend-react): npx tsx tests/v2/day1SecurityBrowser.minovaTest.ts
 */
import '../integration/testEnv';
process.env.COURSE_EXAM_V2_ENABLED = 'true'; process.env.API_PER_USER_PER_MIN = '100000'; process.env.AI_RATE_PER_USER_PER_MIN = '1000';
process.env.AUTH_PER_IP_15MIN = '100000';

import http from 'http';
import fs from 'fs';
import jwt from 'jsonwebtoken';
import type { AddressInfo } from 'net';
import { Page } from 'playwright';
import { DIST, kit, launchBrowser, openApp } from './reactTestKit';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { hashPassword, signToken } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');

declare const document: any; declare const location: any; declare const window: any; declare const localStorage: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PASSWORD = 'LearnSight-Security-2026!';
const urlOf = (page: Page) => page.evaluate(() => location.pathname + location.search);
async function login(page: Page, email: string) { await page.waitForSelector('#loginEmail'); await page.fill('#loginEmail', email); await page.fill('#loginPassword', PASSWORD); await page.click('button[type=submit]'); }
const go = async (page: Page, path: string) => { await page.goto('http://app.test' + path, { waitUntil: 'domcontentloaded' }); };
const waitFor = (page: Page, fn: () => boolean, ms = 15000) => page.waitForFunction(fn, null, { timeout: ms }).then(() => true).catch(() => false);

// every payload tries to set window.__xss to its own number
const P = (n: number) => `<img src=x onerror="window.__xss=${n}">`;
const SCRIPT = (n: number) => `<script>window.__xss=${n}</script>`;

async function main() {
  if (!fs.existsSync(DIST + '/index.html')) throw new Error('frontend-react/dist is missing: run "npm run build" in frontend-react first');
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); kit.realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const api = async (token: string | null, method: string, p: string, body?: unknown) => {
    const r = await fetch(`${kit.realBase}/api${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return r.status;
  };

  // ------------------------------------------------------------------------------------------------ data with hostile content
  const course = await prisma.course.create({ data: { code: 'XSS', name: `Evil ${P(1)} Course <b>bold</b>`, description: `Desc ${SCRIPT(2)}` } });
  const t1 = await prisma.topic.create({ data: { courseId: course.id, name: `Vectors <vector> a < b ${P(3)}` } });
  const t2 = await prisma.topic.create({ data: { courseId: course.id, name: `Topic ${SCRIPT(4)}` } });
  for (const t of [t1, t2]) {
    await prisma.learningMaterial.create({ data: { courseId: course.id, topicId: t.id, title: `Mat ${P(5)}`, type: 'ARTICLE', url: 'javascript:window.__xss=6', provider: 'x', difficulty: 'EASY', sortOrder: 1 } as any });
    await prisma.learningMaterial.create({ data: { courseId: course.id, topicId: t.id, title: 'Data link', type: 'ARTICLE', url: 'data:text/html,<script>window.__xss=7</script>', provider: 'x', difficulty: 'EASY', sortOrder: 2 } as any });
    await prisma.learningMaterial.create({ data: { courseId: course.id, topicId: t.id, title: 'Fine link', type: 'ARTICLE', url: 'https://example.edu/fine', provider: 'x', difficulty: 'EASY', sortOrder: 3 } as any });
    for (let i = 1; i <= 3; i++) await prisma.diagnosticQuestion.create({ data: { courseId: course.id, topicId: t.id, question: `Q${i}: is a < b true for <vector> ${P(8)}`, optionA: `A: x < y && y > z ${SCRIPT(9)}`, optionB: `B: <vector> ${P(10)}`, optionC: 'C: plain', optionD: 'D: plain', correctAnswer: 'A' } as any });
    for (let i = 1; i <= 6; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: t.id, question: `P${i}: a < b ${P(11)}`, options: ['A', 'B', 'C', 'D'].map((l, k) => ({ letter: l, text: k === 0 ? `ok <vector> ${P(12)}` : `wrong ${k}` })), correctAnswer: 'A', explanation: `Because ${P(13)} a < b`, difficulty: 'MEDIUM' } as any });
  }
  const mk = async (name: string, email: string, sid: string, role?: 'DEVELOPER' | 'ADMIN') => {
    const u = await prisma.user.create({ data: { name, email, studentId: sid, passwordHash: await hashPassword(PASSWORD) } });
    if (role) await prisma.userRole.create({ data: { userId: u.id, role } });
    return { ...u, token: signToken({ userId: u.id, email }) };
  };
  const stu = await mk(`Mallory ${P(14)}`, 'mallory@example.test', '0112310001');
  const dev = await mk('Dev One', 'dev.one@example.test', 'DEV-1', 'DEVELOPER');
  await prisma.topicMastery.create({ data: { userId: stu.id, courseId: course.id, topicId: t1.id, masteryPercentage: 40, status: 'Needs Improvement', attempts: 1 } });
  const secret = process.env.JWT_SECRET as string;

  // ================================================================================================ 1. API authentication and authorization
  const PROTECTED = ['/courses', '/auth/me', '/progress', '/profile/summary', '/profile/activity?limit=5'];
  const STAFF_GET = ['/dev/question-bank/questions', '/dev/question-bank/coverage', '/dev/grading/queue', '/dev/audit', '/dev/students?q=a', '/dev/testing-overrides'];
  for (const p of PROTECTED) check((await api(null, 'GET', p)) === 401, `API: ${p} without a token is refused (401)`);
  const expired = jwt.sign({ userId: stu.id, email: stu.email }, secret, { expiresIn: -60 });
  const wrongKey = jwt.sign({ userId: stu.id, email: stu.email }, 'not-the-server-secret', { expiresIn: '1h' });
  const noneAlg = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ userId: stu.id, email: stu.email })).toString('base64url')}.`;
  const tampered = stu.token.slice(0, -4) + (stu.token.endsWith('AAAA') ? 'BBBB' : 'AAAA');
  for (const [name, tok] of [['garbage', 'not.a.token'], ['an expired token', expired], ['a token signed with another key', wrongKey], ['an unsigned ("alg none") token', noneAlg], ['a tampered signature', tampered], ['an empty bearer', '']] as const) {
    check((await api(tok, 'GET', '/auth/me')) === 401 && (await api(tok, 'GET', '/courses')) === 401, `API: ${name} is refused (401)`);
  }
  check((await api(stu.token, 'GET', '/auth/me')) === 200, 'API: a valid student token is accepted');
  const forged = jwt.sign({ userId: stu.id, email: stu.email, role: 'ADMIN', roles: ['ADMIN', 'DEVELOPER'], isAdmin: true }, secret, { expiresIn: '1h' });
  for (const p of STAFF_GET) check([401, 403, 404].includes(await api(stu.token, 'GET', p)), `API: a student is refused on GET ${p}`);
  for (const p of STAFF_GET) check([401, 403, 404].includes(await api(forged, 'GET', p)), `API: a token with a forged ADMIN claim is still refused on GET ${p} (the role is read from the database)`);
  for (const [m, p] of [['POST', '/dev/question-bank/versions/x/publish'], ['POST', '/dev/question-bank/versions/x/verify'], ['PUT', '/dev/course-exams/XSS/config'], ['POST', '/dev/grading/jobs/x/review'], ['POST', '/dev/question-bank/questions']] as const) {
    check([401, 403, 404].includes(await api(stu.token, m, p, {})), `API: a student is refused on ${m} ${p}`);
  }
  check((await api(dev.token, 'GET', '/dev/question-bank/coverage?course=XSS')) === 200, 'API: a Developer can use the content tools');
  check([401, 403, 404].includes(await api(dev.token, 'POST', '/dev/question-bank/versions/x/verify-exception', { reason: 'x' })), 'API: a Developer (not Admin) is refused the Admin-only verifier exception');
  check((await api(dev.token, 'GET', '/courses')) === 200, 'API: a Developer can still read the ordinary course list');

  // ================================================================================================ 2. XSS in the browser
  const browser = await launchBrowser();
  try {
    const { ctx, page } = await openApp(browser, { width: 1280, height: 900 });
    const dialogs: string[] = []; page.on('dialog', (d) => { dialogs.push(d.message()); void d.dismiss(); });
    const popups: string[] = []; ctx.on('page', (p) => popups.push(p.url()));
    const books = { books: [{ title: `Book ${P(15)}`, authors: [`<b>Auth</b> ${SCRIPT(16)}`], firstPublishYear: 2001, url: 'javascript:window.__xss=17', cover: 'javascript:window.__xss=18' }, { title: 'Good book', authors: ['A. Writer'], url: 'https://openlibrary.org/works/OL1W', cover: null }] };
    kit.books[t1.id] = books; kit.books[t2.id] = books;
    await go(page, '/login'); await login(page, stu.email);
    await waitFor(page, () => !!document.querySelector('#dashGreeting'));
    const xss = () => page.evaluate(() => (window as any).__xss ?? null);
    const noExec = async (where: string) => { check((await xss()) === null && dialogs.length === 0, `XSS: nothing ran on ${where}`, `window.__xss=${await xss()} dialogs=${dialogs.join('|')}`); };
    const noInjected = async (where: string) => check(await page.evaluate(() => !document.querySelector('[onerror], [onload], main script, main iframe:not([data-yt-fake])') && document.querySelectorAll('a[href^="javascript:" i], a[href^="data:" i]').length === 0), `XSS: ${where} contains no injected element, handler or script-scheme link`);

    await sleep(600); await noExec('the dashboard (course name, description, student name)'); await noInjected('the dashboard');
    check(/Evil/.test(await page.textContent('#dashCourseGrid') || '') && /<img src=x onerror/.test(await page.textContent('#dashCourseGrid') || ''), 'XSS: the dashboard shows the hostile course name as literal text');
    check(/<img src=x onerror/.test(await page.textContent('#dashIntro') || ''), 'XSS: the student\'s own hostile name is shown as literal text');
    await go(page, '/courses'); await waitFor(page, () => document.querySelectorAll('#myCoursesGrid [data-course-code]').length === 1); await noExec('My Courses'); await noInjected('My Courses');
    await go(page, '/courses/xss'); await waitFor(page, () => /Topics/.test(document.querySelector('main')?.textContent || '')); await sleep(500); await noExec('the Course page (topic names)'); await noInjected('the Course page');
    await go(page, '/gaps?course=xss'); await sleep(900); await noExec('Learning Gaps'); await noInjected('Learning Gaps');
    await go(page, '/progress?course=xss'); await sleep(900); await noExec('Progress'); await noInjected('Progress');
    await go(page, '/profile'); await sleep(900); await noExec('Profile'); await noInjected('Profile');
    await go(page, '/assessments?course=xss'); await sleep(900); await noExec('the Assessments hub'); await noInjected('the Assessments hub');

    // learning materials: titles are text, script-scheme urls are not linked, a normal url is
    await go(page, '/materials?course=xss'); await waitFor(page, () => document.querySelectorAll('[id^=mat-topic-]').length === 2); await sleep(900);
    await noExec('Learning Materials (titles, urls, books)'); await noInjected('Learning Materials');
    const mats = await page.evaluate(() => ({
      links: Array.from(document.querySelectorAll('main a[href]')).map((a: any) => a.getAttribute('href')),
      badLinked: Array.from(document.querySelectorAll('main a')).filter((a: any) => /^(javascript|data):/i.test(a.getAttribute('href') || '')).length,
      title: !!Array.from(document.querySelectorAll('main')).find((m: any) => m.textContent.includes('Mat <img src=x onerror')),
      outsideLinksSafe: Array.from(document.querySelectorAll('main a[target=_blank]')).every((a: any) => /noopener/.test(a.rel)),
    }));
    check(mats.badLinked === 0 && mats.links.includes('https://example.edu/fine') && mats.links.includes('https://openlibrary.org/works/OL1W'), 'XSS: javascript: and data: material / book links are not linked; normal https links still are', JSON.stringify(mats.links.slice(0, 8)));
    check(mats.title && mats.outsideLinksSafe, 'XSS: a hostile material title is literal text, and every outside link has rel=noopener');
    check(await page.evaluate(() => !!Array.from(document.querySelectorAll('main')).find((m: any) => /Vectors <vector> a < b/.test(m.textContent))), 'XSS: a topic name such as "Vectors <vector> a < b" is shown exactly as written');

    // diagnostic quiz and practice (question text, options, explanations)
    await go(page, '/diagnostic/xss?start=1'); await waitFor(page, () => !!document.querySelector('#diagQuestionText'));
    await noExec('the diagnostic quiz'); await noInjected('the diagnostic quiz');
    const dq = await page.textContent('[data-testid=diag-quiz]') || '';
    check(/a < b true for <vector>/.test(dq) && /x < y && y > z/.test(dq), 'XSS: question text and options keep "<vector>", "a < b" and "x < y && y > z" exactly as written');
    await go(page, `/practice/${t1.id}?course=xss`); await waitFor(page, () => !!document.querySelector('main [role=radiogroup], main [role=radio]')); await sleep(500);
    await page.click('main [role=radio]:first-of-type').catch(() => undefined); await sleep(600);
    await noExec('adaptive practice (question, options, explanation)'); await noInjected('adaptive practice');

    // the AI assistant: a hostile reply is text
    kit.chatReply = `Sure! ${P(19)} ${SCRIPT(20)} <a href="javascript:window.__xss=21">click</a> a < b <vector>`;
    await go(page, '/materials?course=xss'); await page.waitForSelector('.ls-ai-fab'); await page.click('.ls-ai-fab'); await page.waitForSelector('#aiCustomInput');
    await page.fill('#aiCustomInput', `hi ${P(22)}`); await page.click('#aiAssistantPanel button[type=submit]');
    await waitFor(page, () => /Sure!/.test(document.querySelector('#aiChatLog')?.textContent || ''));
    const log = await page.textContent('#aiChatLog') || '';
    check(/<img src=x onerror/.test(log) && /a < b <vector>/.test(log), 'XSS: the assistant shows a hostile reply and the student\'s own hostile message as literal text');
    await noExec('the AI assistant'); await noInjected('the AI assistant');
    check(popups.length === 0, 'XSS: no popup or new page was opened by any payload');
    check(kit.pageErrors.length === 0, 'XSS: no uncaught page error while rendering hostile content', kit.pageErrors.slice(0, 2).join(' | '));
    kit.chatReply = '';

    // ============================================================================================ 3. authentication in the browser
    // refresh keeps the session; logout clears it
    await go(page, '/profile'); await waitFor(page, () => !!document.querySelector('main h1'));
    check(await page.evaluate(() => !!localStorage.getItem('adaptive_learning_path_token')), 'AUTH: the session token is stored after login');
    await page.reload({ waitUntil: 'domcontentloaded' }); await waitFor(page, () => !!document.querySelector('main h1'));
    check((await urlOf(page)) === '/profile' && await page.evaluate(() => !!document.querySelector('#studentNav')), 'AUTH: a refresh keeps the signed-in session on the same screen');
    await page.click('header button[aria-label=Logout]'); await page.waitForSelector('#loginEmail');
    check(await page.evaluate(() => !localStorage.getItem('adaptive_learning_path_token')) && !(await page.$('#sessionExpiredNotice')), 'AUTH: Logout clears the token and shows no "session expired" notice');
    check(await page.evaluate(() => !document.querySelector('#studentNav, #mobileMenuBtn, #askAiChip, .ls-ai-fab')), 'AUTH: a signed-out visitor sees no student navigation, menu, Ask AI chip or assistant');
    for (const p of ['/courses', '/materials', '/progress', '/assessments', '/dev', '/final-test/abc']) {
      await go(page, p); await page.waitForSelector('#loginEmail', { timeout: 10000 }).catch(() => undefined);
      check((await urlOf(page)) === '/login' && await page.evaluate(() => !document.querySelector('#studentNav')), `AUTH: ${p} while signed out goes to the login page, with no navigation`);
    }

    // an invalid stored token: back to login, once, with the notice, no loop
    let navs = 0; const onNav = (f: any) => { if (f === page.mainFrame()) navs++; }; page.on('framenavigated', onNav);
    await page.evaluate(() => localStorage.setItem('adaptive_learning_path_token', 'garbage.token.value'));
    await go(page, '/courses'); await page.waitForSelector('#sessionExpiredNotice', { timeout: 10000 }).catch(() => undefined);
    await sleep(1500);
    check((await urlOf(page)) === '/login' && !!(await page.$('#sessionExpiredNotice')) && /expired/i.test(await page.textContent('#sessionExpiredNotice') || ''), 'AUTH: an invalid token returns to the login page with "Your session has expired"');
    check(await page.evaluate(() => !localStorage.getItem('adaptive_learning_path_token')), 'AUTH: the invalid token is removed from the browser');
    check(navs <= 4, `AUTH: no redirect loop (${navs} navigations)`);
    page.off('framenavigated', onNav);
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('#loginEmail');
    check(!(await page.$('#sessionExpiredNotice')), 'AUTH: the "session expired" notice is shown once, not again after a reload');

    // login, then the token expires in the middle of a session: the next call ends the session, nothing protected stays on screen
    await login(page, stu.email); await page.waitForSelector('#studentNav');   // after an expiry the student returns to the page they were on
    check((await urlOf(page)) === '/courses', 'AUTH: after an expiry, signing in returns the student to the screen they were on');
    await page.evaluate((t: string) => localStorage.setItem('adaptive_learning_path_token', t), expired);
    await page.click('#navProgress').catch(() => undefined); await page.waitForSelector('#sessionExpiredNotice', { timeout: 15000 }).catch(() => undefined);
    check((await urlOf(page)) === '/login' && !!(await page.$('#sessionExpiredNotice')), 'AUTH: a token that expires mid-session ends the session at the next request (login page + notice)');
    check(await page.evaluate(() => !/Mallory|Evil|Topics Completed|Learning Summary/.test(document.body.textContent || '')) && !(await page.$('#studentNav')), 'AUTH: no protected information or navigation remains on screen after the session ends');
    await login(page, stu.email); await page.waitForSelector('#studentNav');
    check(await page.evaluate(() => !!localStorage.getItem('adaptive_learning_path_token')), 'AUTH: signing in again after a mid-session expiry works');

    // roles in the UI (the server enforces them as well, checked above)
    await go(page, '/dev'); await sleep(1200);
    check((await urlOf(page)) === '/', 'ROLES: a student opening /dev is sent to the dashboard');
    check(await page.evaluate(() => !document.querySelector('#devConsole, #devNav')), 'ROLES: a student never sees the Developer console');
    await page.click('header button[aria-label=Logout]'); await page.waitForSelector('#loginEmail');
    await login(page, dev.email); await page.waitForFunction(() => location.pathname === '/dev', null, { timeout: 15000 }).catch(() => undefined);
    check((await urlOf(page)).startsWith('/dev'), 'ROLES: a Developer is taken to the Developer console');
    await go(page, '/courses'); await sleep(1200);
    check((await urlOf(page)).startsWith('/dev') && await page.evaluate(() => !document.querySelector('#studentNav, .ls-ai-fab')), 'ROLES: a Developer opening a student screen is sent back to the console (no student navigation, no assistant)');
    await ctx.close();
  } finally { await browser.close(); server.close(); }
  check(kit.external.every((u) => /fonts\.(googleapis|gstatic)\.com/.test(u)), 'NETWORK: nothing but the (blocked) web-font host was contacted', kit.external.slice(0, 3).join(' '));
  console.log(`\n${passed} passed, ${failed} failed (Day 1 Phase 2: security and authentication; real Chromium + real app + minova_test; no AI provider contacted)`);
  await prisma.$disconnect(); process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
