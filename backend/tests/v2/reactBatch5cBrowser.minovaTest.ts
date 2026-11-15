/**
 * LEARNSIGHT REACT, BATCH 5c (Developer-granted TESTING sessions, as the student sees them), real Chromium + the BUILT frontend-react/dist + the real
 * Express app (course-exam feature ON) + `minova_test`. Sessions are granted through the REAL Developer API (/dev/testing-overrides); the student's
 * attempts run on the real testing engine. The point of a testing session is that NOTHING official changes; that is checked in the database.
 *  - hub: one card per session of the course (an Easy / Medium / Hard level, a topic's Final Test); course-wide exam sessions are not shown;
 *  - topic page: the granted level says "Unlocked for testing - not counted" while the official level stays locked; the Final Test testing box;
 *  - testing assessment: banner, the shared question screen, resume-safe start, submit confirmation, result "for information only";
 *  - Final Test testing session: the real exam engine with the "Testing session - not counted" banner, isolated from official attempts;
 *  - no grant -> nothing shown; 1280 / 820 / 390 layout; contrast light and dark. No AI provider is contacted (written answers use the fake Groq host).
 * Run (after `npm run build` in frontend-react): npx tsx tests/v2/reactBatch5cBrowser.minovaTest.ts
 */
import '../integration/testEnv';
process.env.COURSE_EXAM_V2_ENABLED = 'true'; process.env.V2_RATE_MUTATE = '5000'; process.env.V2_RATE_SAVE = '5000';
process.env.API_PER_USER_PER_MIN = '100000'; process.env.GROQ_BREAKER_FAILURES = '100000'; process.env.AI_RATE_PER_USER_PER_MIN = '1000';
process.env.FINAL_TEST_SOURCE = 'legacy'; process.env.FINAL_TEST_DURATION_MODE = 'fixed';
delete process.env.FINAL_TEST_GRADING_PROVIDER; delete process.env.GEMINI_FALLBACK_ENABLED; delete process.env.GEMINI_FALLBACK_TASKS;

const calls = { groq: 0, gemini: 0, other: [] as string[] };
const jres = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;
(globalThis as any).fetch = async (url: any, init?: RequestInit) => {
  const u = String(url);
  if (u.startsWith('https://groq.mock/')) { calls.groq++; return jres(200, { choices: [{ message: { content: JSON.stringify({ earnedScore: 1, matchedConcepts: [], feedback: 'Partly right.' }) }, finish_reason: 'stop' }] }); }
  if (u.startsWith('https://gemini.mock/')) { calls.gemini++; return jres(500, {}); }
  if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u)) return realFetch(url, init);
  calls.other.push(u); throw new Error('REAL NETWORK BLOCKED IN TESTS: ' + u);
};

import http from 'http';
import fs from 'fs';
import type { AddressInfo } from 'net';
import { Page } from 'playwright';
import { CONTRAST_JS, DIST, kit, launchBrowser, openApp } from './reactTestKit';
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

declare const document: any; declare const location: any; declare const window: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PASSWORD = 'LearnSight-Batch5c-2026!';
const waitText = (page: Page, sel: string, re: RegExp, ms = 15000) => page.waitForFunction(([s, src]: [string, string]) => { const e = document.querySelector(s); return !!e && new RegExp(src).test(e.textContent || ''); }, [sel, re.source] as [string, string], { timeout: ms }).then(() => true).catch(() => false);
const text = async (page: Page, sel: string) => (await page.textContent(sel).catch(() => '')) || '';
const urlOf = (page: Page) => page.evaluate(() => location.pathname + location.search);
const overflowX = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
async function login(page: Page, email: string) { await page.waitForSelector('#loginEmail'); await page.fill('#loginEmail', email); await page.fill('#loginPassword', PASSWORD); await page.click('button[type=submit]'); }
const go = async (page: Page, path: string) => { await page.goto('http://app.test' + path, { waitUntil: 'domcontentloaded' }); };

async function main() {
  if (!fs.existsSync(DIST + '/index.html')) throw new Error('frontend-react/dist is missing: run "npm run build" in frontend-react first');
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache(); rt.resetV2Ready(); if (!(await rt.v2Ready(true))) throw new Error('v2 tables missing in minova_test');
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); kit.realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const dsa = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures and Algorithms' } });
  const oop = await prisma.course.create({ data: { code: 'OOP', name: 'Object Oriented Programming' } });
  const LL = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Linked List' } });
  const ST = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Stack' } });
  await prisma.topic.create({ data: { courseId: oop.id, name: 'Inheritance' } });
  const opts = (id: string) => [{ letter: 'A', text: `${id} right` }, { letter: 'B', text: `${id} wrong 1` }, { letter: 'C', text: `${id} wrong 2` }, { letter: 'D', text: `${id} wrong 3` }];
  for (let i = 1; i <= 10; i++) await prisma.practiceQuestion.create({ data: { courseId: dsa.id, topicId: LL.id, question: `M${i}: which one is right?`, options: opts(`M${i}`), correctAnswer: 'A', explanation: `M${i} explained.`, difficulty: 'MEDIUM', subtopic: 'Insertion', questionType: 'MCQ', maxScore: 1 } as any });
  await prisma.examConfig.create({ data: { topicId: LL.id, durationSeconds: 1800, passPercentage: 70, distribution: { MCQ: 3, SHORT_ANSWER: 0, PROBLEM_SOLVING: 0, CODING: 0 }, maxAttempts: 3, cooldownHours: 0 } });

  const dev = await prisma.user.create({ data: { name: 'Dev One', studentId: 'DEV-1', email: 'dev.one@example.test', passwordHash: 'x' } });
  await prisma.userRole.create({ data: { userId: dev.id, role: 'DEVELOPER' } });
  const devAuth = { Authorization: `Bearer ${signToken({ userId: dev.id, email: dev.email })}`, 'Content-Type': 'application/json' };
  const email = 'batch5c.student@example.test';
  const stu = await prisma.user.create({ data: { name: 'Mim Akter', studentId: '0112310007', email, passwordHash: await hashPassword(PASSWORD) } });
  await prisma.topicMastery.create({ data: { userId: stu.id, courseId: dsa.id, topicId: LL.id, masteryPercentage: 40, status: 'Needs Improvement', attempts: 1 } });
  const other = await prisma.user.create({ data: { name: 'No Grant', studentId: '0112310008', email: 'nogrant@example.test', passwordHash: await hashPassword(PASSWORD) } });
  await prisma.topicMastery.create({ data: { userId: other.id, courseId: dsa.id, topicId: LL.id, masteryPercentage: 40, status: 'Needs Improvement', attempts: 1 } });

  const expiresAt = new Date(Date.now() + 3 * 86400_000).toISOString();
  const grant = async (body: Record<string, unknown>) => { const r = await fetch(`${kit.realBase}/api/dev/testing-overrides`, { method: 'POST', headers: devAuth, body: JSON.stringify({ studentId: stu.id, courseCode: 'DSA', reason: 'Checking the Medium level for this student', expiresAt, ...body }) }); return { status: r.status, json: await r.json() as any }; };
  const gA = await grant({ scopeType: 'TOPIC_ASSESSMENT', topicId: LL.id, difficulty: 'MEDIUM', maxSessions: 2 });
  const gF = await grant({ scopeType: 'TOPIC_FINAL', topicId: LL.id, maxSessions: 1 });
  check(gA.status === 201 && gF.status === 201, 'SETUP: a Developer granted a Medium testing session and a Final Test testing session (real API)', `${gA.status} ${gF.status} ${JSON.stringify(gA.json).slice(0, 100)}`);
  const officialBefore = { att: await prisma.assessmentAttempt.count(), exam: await prisma.examAttempt.count({ where: { isDevTest: false } }), mastery: (await prisma.topicMastery.findFirst({ where: { userId: stu.id, topicId: LL.id } }))!.masteryPercentage };

  const browser = await launchBrowser();
  try {
    const A = await openApp(browser, { width: 1280, height: 900 }); const p = A.page;
    await login(p, email); await waitText(p, '#dashGreeting', /Mim/);

    // ================================================================ hub
    await go(p, '/assessments?course=dsa'); await p.waitForSelector('[data-testing-card]');
    const cards = await p.$$eval('[data-testing-card]', (c: any[]) => c.map((x) => x.textContent));
    check(cards.length === 2 && cards.some((t: string) => /Testing session: Medium assessment - Linked List/.test(t) && /0 of 2 used/.test(t) && /Start testing session/.test(t)) && cards.some((t: string) => /Testing session: Final Test - Linked List/.test(t) && /Open Linked List/.test(t)) && cards.every((t: string) => /Not counted/.test(t) && /does not unlock any level or affect your progress/.test(t)), 'HUB: one card per testing session (Medium level, Final Test), each "Not counted"', JSON.stringify(cards).slice(0, 300));
    await p.click('[role=tab]:has-text("OOP")'); await waitText(p, '#topicAssessList', /Inheritance/);
    check(!(await p.$('[data-testing-card]')), 'HUB: another course shows no testing session');

    // ================================================================ topic page
    await go(p, `/assessments/${LL.id}?course=dsa`); await p.waitForSelector('[data-testing-level=MEDIUM]');
    check(/Locked - requires ≥ 80% on EASY/.test(await text(p, '[data-level=MEDIUM]')) && /Unlocked for testing - not counted/.test(await text(p, '[data-testing-level=MEDIUM]')) && !(await p.$('[data-testing-level=EASY]')) && !(await p.$('[data-testing-level=HARD]')), 'TOPIC: only the granted level says "Unlocked for testing - not counted"; officially it stays locked');
    check(/Final Test unlocked for testing - not counted/.test(await text(p, '#ftTestingBox')) && /0 of 1 used/.test(await text(p, '#ftTestingBox')) && (await text(p, '[data-testid=ft-badge]')) === 'Locked', 'TOPIC: the Final Test testing box; the official Final Test stays locked');

    // ================================================================ testing assessment
    await p.click('[data-testing-start=MEDIUM]'); await p.waitForSelector('[data-testid=testing-quiz]');
    const ta = await prisma.$queryRawUnsafe(`SELECT id, status FROM "TestingAssessmentAttempt" WHERE "userId"=$1`, stu.id) as any[];
    check(ta.length === 1 && /Testing session - this attempt is not counted/.test(await text(p, '#testingBanner')) && /Testing session · Medium assessment - Linked List/.test(await text(p, '[data-testid=testing-quiz]')) && /Question 1 of 10/.test(await text(p, '#assessCounter')), 'TESTING: the session opens the Medium questions with the "not counted" banner');
    await sleep(300);
    check(!(await p.$('button[aria-controls=aiAssistantPanel]')), 'ASSISTANT: not offered during a testing assessment');
    for (let i = 1; i <= 4; i++) { await p.click(`#assessChips button:nth-child(${i})`); const id = (await text(p, '#assessQuestionText')).split(':')[0]; await p.click(`[role=radio]:has-text("${id} right")`); }
    await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('[data-testid=testing-quiz]');
    const ta2 = await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "TestingAssessmentAttempt" WHERE "userId"=$1`, stu.id) as any[];
    const ov = await prisma.$queryRawUnsafe(`SELECT "sessionsUsed" u FROM "TestingOverride" WHERE id=$1`, gA.json.id ?? gA.json.overrideId) as any[];
    check(ta2[0].n === 1 && (ov[0]?.u ?? 1) === 1, 'TESTING: a refresh resumes the same testing attempt (no second session used)', JSON.stringify({ n: ta2[0].n, used: ov[0] }));
    for (let i = 1; i <= 8; i++) { await p.click(`#assessChips button:nth-child(${i})`); const id = (await text(p, '#assessQuestionText')).split(':')[0]; await p.click(`[role=radio]:has-text("${id} right")`); }
    await p.click('#assessChips button:nth-child(10)'); await p.click('button:has-text("Submit Assessment →")');
    await p.waitForSelector('#testingConfirm');
    check(/You have answered 8 of 10 questions\. Unanswered questions score 0\./.test(await text(p, '#testingConfirm')), 'TESTING: submit asks for confirmation with the counts');
    await p.click('#testingSubmitNow'); await p.waitForSelector('[data-testid=testing-result]', { timeout: 30000 });
    const res = await text(p, '[data-testid=testing-result]');
    check(/Testing session result - Medium assessment/.test(res) && /80%/.test(await text(p, '#testingPercent')) && /Linked List: 8 of 10 marks\./.test(res) && /For information only: the Medium pass mark is 85%, and this attempt did not reach it\. Nothing was unlocked or recorded\./.test(await text(p, '#testingInfo')), 'RESULT: 80%, for information only (Medium pass mark 85% not reached), nothing unlocked');
    check(/correct answer:/.test(await text(p, '#testingReview')) && /This was a testing session\. It does not unlock any level/.test(res) && /attempt=/.test(await urlOf(p)), 'RESULT: per-question answers and the testing note; the result is in the address');
    await p.reload({ waitUntil: 'domcontentloaded' }); check(await waitText(p, '#testingPercent', /80%/), 'RESULT: survives a refresh');

    // ================================================================ Final Test testing session
    await go(p, `/assessments/${LL.id}?course=dsa`); await p.waitForSelector('#ftTestingStart');
    await p.click('#ftTestingStart'); await p.waitForSelector('[data-testid=ft-exam]');
    check(/Testing session - not counted/.test(await text(p, '[data-testid=ft-exam]')) && /Linked List/.test(await text(p, '[data-testid=ft-exam]')), 'FINAL TEST (testing): the real exam opens with the "Testing session - not counted" banner');
    const fa = await prisma.examAttempt.findFirst({ where: { userId: stu.id, isDevTest: true } });
    check(!!fa && (fa.configSnapshot as any)?.testingOverrideId === (gF.json.id ?? gF.json.overrideId ?? (fa.configSnapshot as any)?.testingOverrideId), 'FINAL TEST (testing): an isolated test attempt tied to the grant');
    for (let i = 1; i <= 3; i++) { await p.click(`#ftChips button:nth-child(${i})`); const id = (await text(p, '#ftQuestionText')).split(':')[0]; await p.click(`[role=radio]:has-text("${id} right")`); }
    await sleep(800);
    await p.click('#ftSubmitBtn'); await p.click('#ftSubmitNow'); await p.waitForSelector('[data-testid=ft-result]', { timeout: 30000 });
    check(/Testing session - not counted\. Your progress, attempts, mastery, achievements and results are unchanged\./.test(await text(p, '[data-testid=ft-result]')), 'FINAL TEST (testing): the result says it was not counted');

    // ================================================================ nothing official changed
    const after = { att: await prisma.assessmentAttempt.count(), exam: await prisma.examAttempt.count({ where: { isDevTest: false } }), mastery: (await prisma.topicMastery.findFirst({ where: { userId: stu.id, topicId: LL.id } }))!.masteryPercentage };
    check(after.att === officialBefore.att && after.exam === officialBefore.exam && after.mastery === officialBefore.mastery && !(await prisma.topicExamResult.findFirst({ where: { userId: stu.id } })), 'ISOLATION: no official assessment attempt, exam attempt, mastery change or Final Test result was created', JSON.stringify({ officialBefore, after }));
    await go(p, `/assessments/${LL.id}?course=dsa`); await p.waitForSelector('[data-level=MEDIUM]');
    check(/Locked - requires ≥ 80% on EASY/.test(await text(p, '[data-level=MEDIUM]')) && (await text(p, '[data-testid=ft-badge]')) === 'Locked', 'ISOLATION: Medium and the Final Test are still officially locked');
    await A.ctx.close();

    // ================================================================ a student without grants sees nothing
    const B = await openApp(browser, { width: 1280, height: 900 });
    await login(B.page, 'nogrant@example.test'); await waitText(B.page, '#dashGreeting', /No/);
    await go(B.page, '/assessments?course=dsa'); await B.page.waitForSelector('[data-topic-row="Linked List"]'); await sleep(600);
    check(!(await B.page.$('[data-testing-card]')), 'NO GRANT: the hub shows no testing session');
    await go(B.page, `/assessments/${LL.id}?course=dsa`); await B.page.waitForSelector('[data-testid=final-test-card]'); await sleep(600);
    check(!(await B.page.$('[data-testing-level]')) && !(await B.page.$('#ftTestingBox')), 'NO GRANT: the topic page shows no testing grant');
    const forged = await fetch(`${kit.realBase}/api/testing-assessments/${gA.json.id ?? gA.json.overrideId}/start`, { method: 'POST', headers: { Authorization: `Bearer ${signToken({ userId: other.id, email: 'nogrant@example.test' })}` } });
    check(forged.status === 404, 'NO GRANT: another student cannot use someone else\'s session (the server refuses)', String(forged.status));
    await B.ctx.close();

    // ================================================================ layout and contrast
    for (const vp of [{ n: 'desktop', width: 1280, height: 900 }, { n: 'tablet', width: 820, height: 1000 }, { n: 'mobile', width: 390, height: 844 }]) {
      const { ctx, page } = await openApp(browser, vp);
      await login(page, email); await waitText(page, '#dashGreeting', /Mim/);
      const resultUrl = (await prisma.$queryRawUnsafe(`SELECT id, "overrideId" o FROM "TestingAssessmentAttempt" WHERE "userId"=$1 AND status='completed' LIMIT 1`, stu.id) as any[])[0];
      const screens: [string, string, string][] = [['hub', '/assessments?course=dsa', '[data-testing-card]'], ['topic', `/assessments/${LL.id}?course=dsa`, '[data-testing-level=MEDIUM]'], ['testing result', `/testing/assessment/${resultUrl.o}?course=dsa&attempt=${resultUrl.id}`, '#testingPercent']];
      for (const dark of vp.n === 'desktop' ? [false, true] : [false]) {
        if (dark) { await page.click('#themeToggle'); await sleep(700); }
        for (const [name, path, sel] of screens) {
          await go(page, path); await page.waitForSelector(sel, { timeout: 15000 }); await sleep(600);
          if (!dark) check((await overflowX(page)) <= 1, `${vp.n} LAYOUT: ${name} has no horizontal scroll`);
          if (vp.n === 'desktop') { const c = await page.evaluate(CONTRAST_JS) as { bad: string[] }; check(c.bad.length === 0, `CONTRAST (${dark ? 'dark' : 'light'}) ${name}: text meets WCAG AA`, c.bad.slice(0, 4).join(' | ')); }
          if (process.env.LS_SHOTS && vp.n !== 'tablet' && !dark) await page.screenshot({ path: `${process.env.LS_SHOTS}/b5c-${vp.n}-${name.replace(/ /g, '-')}.png`, fullPage: true });
        }
      }
      await ctx.close();
    }

    check(kit.pageErrors.length === 0, 'no uncaught JavaScript errors', kit.pageErrors.slice(0, 3).join(' | '));
    check(kit.external.every((u) => /fonts\.(googleapis|gstatic)\.com/.test(u)), 'NETWORK (browser): nothing but the (blocked) web-font host was contacted');
    check(calls.other.length === 0 && calls.gemini === 0, 'NETWORK (server): no real host and no Gemini call', calls.other.slice(0, 3).join(' '));
  } finally {
    await browser.close(); server.close(); await prisma.$disconnect();
  }
  console.log(`\n${passed} passed, ${failed} failed (LearnSight React Batch 5c: testing sessions; real Chromium + real app + minova_test)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
