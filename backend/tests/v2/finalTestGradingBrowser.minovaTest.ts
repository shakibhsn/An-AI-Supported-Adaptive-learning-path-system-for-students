/**
 * BROWSER verification of the Final Test semantic grading (real Chromium + the CURRENT frontend/index.html + the real Express app + minova_test).
 * Gemini and Groq are MOCK hosts inside a fetch stub; any other external URL throws. No real provider is contacted.
 *
 *  - a student starts the Final Test, answers 10 questions and submits: the page shows "Grading in progress" (confirmed marks only, NO percentage, NO pass / fail);
 *  - when the background grader finishes, the page updates BY ITSELF to the final result: marks, percentage, pass / fail, question-by-question feedback, next steps;
 *  - a reload keeps the result; a student's own answer text is shown as TEXT (no script runs);
 *  - answers that could not be graded reliably wait for a teacher: the student sees "Waiting for a teacher" (not zero, not a percentage), the Developer console
 *    lists them with the rubric and the AI suggestion, and confirming them completes the attempt;
 *  - layouts at 1280 / 820 / 390 px; no page errors; the topic card shows "result pending" and never a second Start button.
 * Run: npx tsx tests/v2/finalTestGradingBrowser.minovaTest.ts
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import '../integration/testEnv';
const VERIFY_FILE = path.join(os.tmpdir(), `gemini-verification-ftgb-${process.pid}.json`);
Object.assign(process.env, {
  COURSE_EXAM_V2_ENABLED: 'true', FINAL_TEST_SOURCE: 'bank', FINAL_TEST_DURATION_MODE: 'complexity', FINAL_TEST_BUFFER_PERCENT: '10', V2_RATE_MUTATE: '5000', V2_RATE_SAVE: '5000',
  FINAL_TEST_GRADING_PROVIDER: 'gemini', FINAL_TEST_GRADING_CONCURRENCY: '2', FINAL_TEST_GRADING_RETRY_BASE_MS: '5', FINAL_TEST_MIN_CONFIDENCE: '0.7',
  LLM_PROVIDER: 'xai', XAI_API_KEY: 'fake-groq-key-for-tests', XAI_BASE_URL: 'http://groq.mock.invalid/v1', XAI_MODEL: 'mock-groq', GROQ_RPM_LIMIT: '0',
  GEMINI_API_KEY: 'fake-gemini-key-for-tests', GEMINI_MODEL: 'mock-gemini', GEMINI_BASE_URL: 'http://gemini.mock.invalid/v1beta', GEMINI_VERIFICATION_FILE: VERIFY_FILE,
  GEMINI_BREAKER_FAILURES: '100000', GEMINI_RPM_LIMIT: '0', AI_RATE_PER_USER_PER_MIN: '1000',
});
delete process.env.TIMED_ASSESSMENT_ENABLED;
fs.writeFileSync(VERIFY_FILE, JSON.stringify({ ok: true, model: 'mock-gemini', verifiedAt: '2026-11-10T00:00:00Z' }));

const calls = { groq: 0, gemini: 0, other: [] as string[] };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const scripted = (ans: string, crit: { id: string; marks: number }[]) => {
  const quote = ans.slice(0, 24);
  const mk = (aw: number[], confidence = 0.95) => JSON.stringify({ criteria: crit.map((c, i) => ({ id: c.id, awarded: aw[i], evidence: aw[i] > 0 ? quote : '' })), correctConcepts: ['You explained the idea clearly'], missingConcepts: aw.some((a, i) => a < crit[i].marks) ? ['A missing idea'] : [], incorrectReasoning: [], feedback: 'Good explanation.', confidence, needsHumanReview: false, reviewReason: '' });
  if (/LOWCONF/.test(ans)) return mk(crit.map((c) => c.marks), 0.4);
  return mk(crit.map((c) => c.marks));
};
const realFetch = globalThis.fetch;
(globalThis as any).fetch = async (url: any, init?: RequestInit) => {
  const u = String(url);
  if (u.startsWith('http://groq.mock.invalid/')) { calls.groq++; return reply(500, { error: 'Groq must not grade the Final Test' }); }
  if (u.startsWith('http://gemini.mock.invalid/')) {
    calls.gemini++;
    const body = JSON.parse(String(init?.body ?? '{}')); const user = String(body.contents?.at(-1)?.parts?.[0]?.text ?? '');
    const crit = [...user.matchAll(/- id=(\w+); marks=([\d.]+);/g)].map((m) => ({ id: m[1], marks: Number(m[2]) }));
    const ans = /<student_answer>\n([\s\S]*?)\n<\/student_answer>/.exec(user)?.[1] ?? '';
    return reply(200, { candidates: [{ content: { parts: [{ text: scripted(ans, crit) }] }, finishReason: 'STOP' }] });
  }
  if (/^https?:\/\/(127\.0\.0\.1|localhost|api\.test|app\.test)[:/]?/.test(u)) return realFetch(url, init);
  calls.other.push(u); throw new Error('REAL NETWORK BLOCKED IN TESTS: ' + u);
};
import http from 'http';
import type { AddressInfo } from 'net';
import { chromium, Browser, Page } from 'playwright';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rt = require('../../src/services/v2/runtime') as typeof import('../../src/services/v2/runtime');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const C = require('../../src/services/examConfig.service') as typeof import('../../src/services/examConfig.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prismaSql } = require('../../src/services/v2/sql') as typeof import('../../src/services/v2/sql');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const qb = require('../../src/services/v2/questionBank.service') as typeof import('../../src/services/v2/questionBank.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const fx = require('./fixtures') as typeof import('./fixtures');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const G = require('../../src/services/finalTestGrading.service') as typeof import('../../src/services/finalTestGrading.service');

declare const window: any; declare const document: any; declare const courseIdCache: any; declare const ActivityTracker: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let realBase = '';
const pageErrors: string[] = [];
const mkUser = async (tag: string, role?: 'DEVELOPER') => {
  const user = await prisma.user.create({ data: { name: tag, studentId: 'FB-' + tag, email: `${tag.toLowerCase()}@example.test`, passwordHash: 'x' } });
  if (role) await prisma.userRole.create({ data: { userId: user.id, role } });
  return { id: user.id, token: signToken({ userId: user.id, email: user.email }) };
};
async function openPage(browser: Browser, token: string, viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport }); const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('dialog', async (d) => { await d.accept(); });
  await page.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; });
  await page.route('http://api.test/**', async (route) => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname + u.search;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const r = await fetch(realBase + p, { method: req.method(), headers: { 'Content-Type': 'application/json', ...(req.headers().authorization ? { Authorization: req.headers().authorization } : {}) }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : (req.postData() || undefined) });
    return route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() });
  });
  for (let a = 1; ; a++) { try { await page.goto('file:///' + path.join(__dirname, '../../../frontend/index.html').replace(/\\/g, '/'), { waitUntil: 'domcontentloaded' }); break; } catch (e) { if (a >= 3) throw e; } }
  await page.evaluate((t) => { (window as any).getAuthToken = () => t; ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined; }, token);
  return { page, ctx };
}
const text = (page: Page, sel: string) => page.evaluate((s) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim(), sel);
const exists = (page: Page, sel: string) => page.evaluate((s) => !!document.querySelector(s), sel);
const count = (page: Page, sel: string) => page.evaluate((s) => document.querySelectorAll(s).length, sel);
const overflowX = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
const waitFor = (page: Page, sel: string, ms = 15000) => page.waitForSelector(sel, { timeout: ms }).then(() => true).catch(() => false);

async function main() {
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache(); rt.resetV2Ready(); if (!(await rt.v2Ready(true))) throw new Error('v2 tables missing in minova_test');
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const sql = prismaSql(prisma as any);

  const course = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures' } });
  const topic = await prisma.topic.create({ data: { courseId: course.id, name: 'Queues' } });
  await prisma.topic.create({ data: { courseId: course.id, name: 'Priority Queues', prerequisiteTopicId: topic.id } });
  const mat = await prisma.learningMaterial.create({ data: { courseId: course.id, topicId: topic.id, title: 'Queues explained', type: 'VIDEO', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', difficulty: 'EASY', language: 'EN', provider: 'YouTube', sortOrder: 1 } as any });
  for (const [type, n] of [['PROBLEM_SOLVING', 5], ['SHORT_ANSWER', 5]] as const) for (let i = 0; i < n; i++) {
    const marks = type === 'PROBLEM_SOLVING' ? 5 : 2;
    const c = await qb.createQuestion(sql, fx.dev1, { courseId: course.id, topicId: topic.id, subtopic: ['Basics', 'Operations', 'Applications'][i % 3], questionType: type, stem: `Queues ${type} ${i}: explain and justify your reasoning carefully.`, difficulty: 'HARD', marks, expectedMinutes: type === 'PROBLEM_SOLVING' ? 10 : 3, rubric: fx.rubricForMarks(marks), workedSolution: { modelAnswer: 'Model answer text' } } as any);
    await qb.verifyVersion(sql, fx.dev2, c.versionId, { outcome: 'APPROVED', checklist: fx.allTrue }, fx.policyOff); await qb.setOutline(sql, fx.dev2, c.versionId, 'IN_OUTLINE', 'Week 3'); await qb.publishVersion(sql, fx.dev2, c.versionId);
  }
  const unlocked = async (tag: string) => {
    const u = await mkUser(tag);
    for (const [d, p] of [['EASY', 90], ['MEDIUM', 90], ['HARD', 60]] as const) await prisma.assessmentAttempt.create({ data: { userId: u.id, courseId: course.id, topicId: topic.id, difficulty: d, questionIds: [], servedQuestions: [], status: 'completed', score: p / 10, maxScore: 10, percentage: p, completedAt: new Date() } });
    return u;
  };
  const s1 = await unlocked('Stu1'), s2 = await unlocked('Stu2'); const dev = await mkUser('Dev1', 'DEVELOPER');
  const openTopic = async (pg: Page) => { await pg.evaluate(([cid, tid]) => { courseIdCache['dsa'] = cid; (window as any).openAssessmentHub('dsa', tid, 'Queues'); }, [course.id, topic.id]); return waitFor(pg, '#finalTestCard'); };
  /** Drives the real Final Test UI: start, type an answer into each question, submit. */
  const takeExam = async (pg: Page, answer: (i: number) => string) => {
    await pg.click('#examStartBtn'); await waitFor(pg, '#examIntroModal:not(.hidden)');
    await pg.evaluate(() => { const a = document.getElementById('examIntroAck') as any; if (a) { a.checked = true; a.dispatchEvent(new Event('change')); } }); await sleep(200);
    await pg.click('#examIntroStart'); await waitFor(pg, '#examAnswerArea textarea', 20000);
    for (let i = 0; i < 10; i++) {
      await pg.evaluate((txt) => { const t = document.querySelector('#examAnswerArea textarea') as any; t.value = txt; t.dispatchEvent(new Event('input')); }, answer(i));
      if (i < 9) { await pg.evaluate(() => (window as any).examGo(1)); await sleep(150); }
    }
    await sleep(2300);
    await pg.evaluate(() => (window as any).openExamSubmitConfirm()); await sleep(200);
    await pg.evaluate(() => (window as any).confirmExamSubmit());
  };

  const browser = await chromium.launch();
  try {
    // ============================================================ the student's journey, everything graded automatically
    const S1 = await openPage(browser, s1.token); const p = S1.page;
    check(await openTopic(p), 'TOPIC PAGE: the Final Test card is shown on the topic page');
    check(/10 questions/.test(await text(p, '#finalTestCard')) && (await exists(p, '#examStartBtn')), 'TOPIC PAGE: it offers the 10-question Final Test and a Start button (5 theory + 5 problem-solving published questions)');
    await takeExam(p, (i) => (i === 3 ? 'FULLMARK <img src=x onerror="window.__xss=1"> script text' : `FULLMARK my explanation for question ${i}`));
    check(await waitFor(p, '#examResultView .exam-pending'), 'AFTER SUBMIT: the page shows the "Grading in progress" screen');
    const pend = await text(p, '#examResultView');
    check(/Grading in progress/.test(pend) && /Confirmed so far/.test(pend) && /appear only when every answer is confirmed/.test(pend), 'PENDING SCREEN: explains that the percentage and pass result appear when every answer is confirmed');
    check(!/\d+(\.\d+)?\s*%\s*$/.test(await text(p, '#examResultView .exam-result')) && (await p.evaluate(() => document.querySelector('#examResultView .exam-result')!.getAttribute('data-outcome'))) === 'PENDING', 'PENDING SCREEN: no percentage and no pass or fail is shown');
    const row = await prisma.examAttempt.findFirstOrThrow({ where: { userId: s1.id } });
    check(row.status === 'grading' && row.percentage === null && row.passed === null, 'PENDING: the attempt is queued; nothing is stored as a result yet');
    const done = await G.drainFinalTestGrading();      // the background worker finishes the queue
    check(done === 10, 'GRADER: the background worker graded the 10 answers', String(done));
    check(await waitFor(p, '#examResultView [data-outcome="PASSED"]', 15000), 'AUTO UPDATE: without any click the page changes to the final result (it polls while grading)');
    const res = await text(p, '#examResultView');
    check(/35\/35/.test(res) && /100%/.test(res) && /Pass mark: 80%/.test(res), 'RESULT: shows the marks (35/35), the percentage (100%) and the pass mark (80%)');
    check((await count(p, '#examAnalysis .exam-analysis-item')) === 10 && /Question 1/.test(await text(p, '#examAnalysis')) && /What you got right/.test(await text(p, '#examAnalysis')) && /Good explanation\./.test(await text(p, '#examAnalysis')), 'ANALYSIS: ten question cards with the student\'s answer, the marks, what was right and the feedback');
    check((await p.evaluate(() => (window as any).__xss)) === undefined && /<img src=x/.test(await text(p, '#examAnalysis')), 'SECURITY: an answer containing HTML is shown as text and runs no script');
    check(await exists(p, '#examRecommendations') && /Priority Queues/.test(await text(p, '#examRecommendations')), 'NEXT STEPS: a pass recommends the real next topic (Priority Queues)');
    check(!/Model answer text|First criterion/.test(await p.content()), 'PRIVACY: the model answer and the rubric are nowhere in the page');
    // refresh
    const S1b = await openPage(browser, s1.token); const p2 = S1b.page;
    await openTopic(p2);
    check(/View last result/.test(await text(p2, '#finalTestCard')) && !(await exists(p2, '#examPendingBtn')), 'REFRESH: after a reload the topic card offers "View last result" (not a pending state)');
    await p2.click('#examLastResultBtn');
    check(await waitFor(p2, '#examResultView [data-outcome="PASSED"]') && /100%/.test(await text(p2, '#examResultView')) && (await count(p2, '#examAnalysis .exam-analysis-item')) === 10, 'REFRESH: the result, the percentage and the per-question feedback are still there');
    // layouts of the finished result
    for (const [w, h, n] of [[820, 1180, 'tablet'], [390, 844, 'mobile']] as const) {
      const L = await openPage(browser, s1.token, { width: w, height: h }); await openTopic(L.page);
      await L.page.click('#examLastResultBtn'); await waitFor(L.page, '#examAnalysis');
      check((await overflowX(L.page)) <= 1, `LAYOUT ${n} ${w}px: the result with ten feedback cards has no horizontal scroll`, String(await overflowX(L.page)));
      await L.ctx.close();
    }

    // ============================================================ answers that need a teacher
    const S2 = await openPage(browser, s2.token); const q = S2.page;
    await openTopic(q);
    await takeExam(q, (i) => (i < 3 ? `LOWCONF unsure answer ${i}` : `FULLMARK clear answer ${i}`));
    check(await waitFor(q, '#examResultView .exam-pending'), 'REVIEW PATH: the second student also sees the grading screen after submitting');
    await G.drainFinalTestGrading();
    const r2 = await prisma.examAttempt.findFirstOrThrow({ where: { userId: s2.id } });
    check(r2.status === 'pending_review' && r2.percentage === null && r2.passed === null, 'REVIEW PATH: three unreliable answers -> the attempt waits for a teacher; no percentage, no pass / fail');
    await q.click('#examRefreshBtn'); await sleep(800);
    check(await waitFor(q, '#examResultView .exam-pending') && /Waiting for a teacher/.test(await text(q, '#examResultView')), 'REVIEW PATH: the student sees "Waiting for a teacher"');
    const waitText = await text(q, '#examResultView');
    check(/Waiting for a teacher\s*3/.test(waitText) && !/NOT_PASSED|Not passed/i.test(waitText) && (await count(q, '#examAnalysis .exam-analysis-item[data-status="AWAITING_REVIEW"]')) === 3 && /not counted as zero/.test(await text(q, '#examAnalysis')), 'REVIEW PATH: three answers are marked as waiting, clearly NOT counted as zero, and no failure is declared');
    await q.evaluate(() => (window as any).renderAssessmentHub());
    await openTopic(q);
    check(/A teacher is confirming some marks/.test(await text(q, '#finalTestCard')) && !(await exists(q, '#examStartBtn')) && (await exists(q, '#examPendingBtn')), 'TOPIC CARD: shows "a teacher is confirming some marks" and never a second Start button');
    // the teacher
    const D = await openPage(browser, dev.token); const d = D.page;
    await d.evaluate((id) => { courseIdCache['dsa'] = id; (window as any).cxApplyRole({ role: 'DEVELOPER' }); (window as any).switchScreen('sDev'); }, course.id); await sleep(1500);
    await d.evaluate(() => (document.querySelector('#devNav [data-dev-sec="ftreview"]') as any).click());
    check(await waitFor(d, '.ft-review-item'), 'TEACHER: the Developer console has a "Final Test review" section listing the waiting answers');
    check((await count(d, '.ft-review-item')) === 3 && /Student answer \(untrusted text\)/.test(await text(d, '.ft-review-item')) && /AI suggestion \(not counted\)/.test(await text(d, '.ft-review-item')) && /Model answer text/.test(await text(d, '.ft-review-item')) && /Low confidence/.test(await text(d, '.ft-review-item')), 'TEACHER: each card shows the answer, the rubric, the model answer, the reason and the AI suggestion');
    for (let i = 0; i < 3; i++) { await d.click('.ft-review-item .ft-confirm'); await sleep(1200); }
    check((await count(d, '.ft-review-item')) === 0, 'TEACHER: confirming the three answers clears the list');
    const r2done = await prisma.examAttempt.findFirstOrThrow({ where: { userId: s2.id } });
    check(r2done.status === 'completed' && r2done.maxScore === 35 && r2done.percentage !== null && r2done.passed === (r2done.percentage! >= 80), 'TEACHER: the last confirmation completes the attempt: percentage and pass / fail are now computed', JSON.stringify([r2done.status, r2done.percentage, r2done.passed]));
    await q.evaluate((id) => (window as any).openExamResult(id), r2done.id);
    check(await waitFor(q, '#examResultView [data-outcome]:not([data-outcome="PENDING"])') && /Mark confirmed by a teacher|confirmed by a teacher/.test(await text(q, '#examAnalysis')), 'STUDENT: the final result appears and says which marks a teacher confirmed');

    check(pageErrors.length === 0, 'no uncaught page errors', pageErrors.join(' | ').slice(0, 400));
    check(calls.groq === 0 && calls.other.length === 0, 'NETWORK: Groq was never used and nothing but the mock Gemini host was contacted', JSON.stringify([calls.groq, calls.other]));
    check(mat.id.length > 0, 'fixture sanity');
  } finally { await browser.close(); server.close(); await prisma.$disconnect(); }
  console.log(`\n${passed} passed, ${failed} failed (Final Test semantic grading: real Chromium + real app + minova_test, mock Gemini)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.log('FAIL: crash ' + (e?.stack ?? e)); process.exit(1); });
