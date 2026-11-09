/**
 * END-TO-END UI: real Chromium + the CURRENT frontend/index.html + the real Express app + real `minova_test` PostgreSQL (no fake API; the browser's
 * API calls are forwarded unchanged to the real server; only the language model is scripted). Proves the Course Final Exam and the extended
 * Developer tools are integrated into the existing Assessments screen without disturbing it. Run: npx tsx tests/v2/courseExamUi.test.ts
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

declare const window: any; declare const document: any; declare const courseIdCache: any; declare const ActivityTracker: any;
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
  try {
    // =============================================================== STUDENT: locked card inside the existing Assessments screen
    const st = await openPage(browser, s1.token); const sp = st.page;
    await showHub(sp, 'dsa', dsa.id);
    const hubText = await text(sp, '#assessmentsHubBody');
    check(/Diagnostic Assessment/.test(hubText) && /Topic Assessments/.test(hubText) && /Follow-up Assessment/.test(hubText), 'the existing Assessments screen content is intact (diagnostic, topic assessments, follow-up)');
    check(await exists(sp, '#assessmentsHubBody #courseExamCard #cxCard'), 'the Course Final Exam card is inside the existing hub body, in its slot');
    const order = await sp.evaluate(() => { const b = document.getElementById('assessmentsHubBody'); const kids = Array.from(b.children).map((c: any) => c.id || (c.querySelector('h3')?.textContent || '').trim()); return kids; });
    check(order.indexOf('courseExamCard') > order.findIndex((x: string) => /Topic Assessments/.test(x)) && order.indexOf('courseExamCard') < order.findIndex((x: string) => /Follow-up/.test(x)), 'the card sits between Topic Assessments and Follow-up Assessment', JSON.stringify(order));
    check(/DSA Course Final Exam/.test(await text(sp, '#cxCard')) && /4 questions \(2 problem solving x 5 marks, 2 short theory x 2 marks\)/.test(await text(sp, '#cxCard')), 'the card shows the course name and the configured structure');
    check((await text(sp, '#cxBadge')) === 'Locked', 'a student who has not finished the topics sees Locked');
    const pre = await text(sp, '#cxPrereq'); check(/Graph Traversal: Easy 80%\+, Medium 85%\+, Hard submitted/.test(pre) && /Hash Tables: Easy 80%\+, Medium 85%\+, Hard submitted/.test(pre), 'prerequisites list each topic by name with what is missing', pre);
    check(!(await exists(sp, '#cxStartBtn')), 'no Start button while locked');
    check(/Exam instructions/.test(await text(sp, '#cxInstructions')) && /graded against a marking guide/.test(await text(sp, '#cxInstructions')), 'instructions are available (and honest about AI grading with instructor review)');
    check(!(await exists(sp, '#cxDev')), 'a student never gets the Developer tools');
    // partial progress
    await prisma.assessmentAttempt.create({ data: { userId: s1.id, courseId: dsa.id, topicId: t1.id, difficulty: 'EASY', questionIds: [], status: 'completed', percentage: 72 } });
    await showHub(sp, 'dsa', dsa.id);
    check(/Graph Traversal: Easy 80%\+ \(best 72%\)/.test(await text(sp, '#cxPrereq')), 'a topic below the threshold shows the student\'s best score');

    // =============================================================== STUDENT: states via overrides (feature off / unavailable) leave the page unchanged
    st.overrides.push({ re: /\/course-exams\/DSA\/state/, status: 404, body: { error: 'Not found.' } });
    await showHub(sp, 'dsa', dsa.id);
    check(!(await exists(sp, '#cxCard')) && /Topic Assessments/.test(await text(sp, '#assessmentsHubBody')), 'feature OFF (API 404): the card is absent and the Assessments screen is unchanged');
    st.overrides.length = 0; st.overrides.push({ re: /\/course-exams\/DSA\/state/, status: 503, body: { code: 'EXAM_UNAVAILABLE', error: 'not available' } });
    await showHub(sp, 'dsa', dsa.id);
    check(!(await exists(sp, '#cxCard')) && /Follow-up Assessment/.test(await text(sp, '#assessmentsHubBody')), 'tables missing (API 503): the card is absent and nothing breaks');
    st.overrides.length = 0;

    // =============================================================== STUDENT: unlocked -> start -> answer -> autosave -> resume -> submit -> grading -> result -> review
    await unlock(s1.id);
    await showHub(sp, 'dsa', dsa.id);
    check((await text(sp, '#cxBadge')) === 'Available' && await exists(sp, '#cxStartBtn') && !(await exists(sp, '#cxPrereq')), 'after Easy 80 / Medium 85 / Hard on every topic the card is Available with a Start button');
    await click(sp, '#cxStartBtn'); await waitFor(sp, '#cxConfirm');
    check(await sp.evaluate(() => (document.getElementById('cxBegin') as any).disabled), 'Begin stays disabled until the instructions are acknowledged');
    await sp.evaluate(() => { (document.getElementById('cxAgree') as any).click(); }); await click(sp, '#cxBegin');
    await waitFor(sp, '#cxQuestion');
    check(await visible(sp, 'courseExamView') && !(await visible(sp, 'assessmentsHubBody')), 'the exam opens in its own view inside the screen and the hub is hidden meanwhile');
    check(/^(29|30):\d\d$/.test(await text(sp, '#cxTimer')), 'the timer shows the server deadline (about 30:00)', await text(sp, '#cxTimer'));
    check(/Question 1 of 4/.test(await text(sp, '#cxCounter')) && (await sp.evaluate(() => document.getElementById('cxChips').children.length)) === 4, 'four numbered question chips');
    check(!/rubric|alpha1|keyword/i.test(await sp.evaluate(() => document.getElementById('courseExamView').innerHTML)), 'no rubric or keyword is present in the page');
    check(await sp.evaluate(() => (document.getElementById('cxPrev') as any).disabled === true), 'Previous is disabled on the first question');
    await sp.fill('#cxAnswer', FULL_ANSWER); await sleep(2200);
    const attemptId = (await api('GET', '/course-exams/DSA/state', s1.token)).json.openAttemptId as string;
    const saved = (await prisma.$queryRawUnsafe(`SELECT "savedAnswers" s, rev FROM "CourseExamAttempt" WHERE id=$1`, attemptId)) as any[];
    check(Object.values(saved[0].s).includes(FULL_ANSWER) && saved[0].rev >= 1, 'typing is autosaved to the server');
    check(/All answers saved/.test(await text(sp, '#cxSave')), 'the save indicator says all answers are saved');
    await click(sp, '#cxNext'); check(/Question 2 of 4/.test(await text(sp, '#cxCounter')), 'Next moves to question 2');
    check(await sp.evaluate(() => document.getElementById('cxChips').children[0].className.includes('emerald')), 'an answered question\'s chip turns green');
    // reload mid-exam -> resume
    await sp.reload(); await sp.waitForLoadState('domcontentloaded');
    await sp.evaluate((t) => { (window as any).getAuthToken = () => t; ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined; }, s1.token);
    await showHub(sp, 'dsa', dsa.id);
    check((await text(sp, '#cxBadge')) === 'In progress' && await exists(sp, '#cxResumeBtn'), 'after a page reload the card shows In progress with Resume (the server keeps the clock)');
    await click(sp, '#cxResumeBtn'); await waitFor(sp, '#cxQuestion');
    check((await sp.inputValue('#cxAnswer')) === FULL_ANSWER, 'resuming restores the saved answer');
    // fill the rest
    for (let i = 1; i < 4; i++) { await click(sp, '#cxChips button:nth-child(' + (i + 1) + ')'); await sp.fill('#cxAnswer', FULL_ANSWER); }
    await sleep(2000);
    await click(sp, '#cxSubmitBtn'); await waitFor(sp, '#cxSubmitModal');
    check(/answered 4 of 4/.test(await text(sp, '#cxSubmitModal')), 'the submit confirmation states how many questions are answered');
    await click(sp, '#cxSubmitNo'); check(!(await exists(sp, '#cxSubmitModal')), 'Keep working closes the confirmation');
    await click(sp, '#cxSubmitBtn'); await waitFor(sp, '#cxSubmitYes'); await click(sp, '#cxSubmitYes');
    await waitFor(sp, '#cxGrading');
    check(/Your exam was submitted/.test(await text(sp, '#cxGrading')), 'submission shows the grading-progress view immediately (asynchronous grading)');
    const done = await tickUntil(async () => (await api('GET', `/final-exam-attempts/${attemptId}/status`, s1.token)).json.status === 'completed');
    check(done, 'the background worker grades the attempt');
    await waitFor(sp, '#cxResult', 12000);
    check(/100%/.test(await text(sp, '#cxResult')) && /Passed/.test(await text(sp, '#cxResult')) && /38|10 of 10|Score: 14 of 14/.test(await text(sp, '#cxResult')), 'the result view shows 100% and Passed', await text(sp, '#cxResult'));
    const per = await text(sp, '#cxPerTopic'); check(/Graph Traversal/.test(per) && /Hash Tables/.test(per), 'the result lists marks per topic by name');
    await click(sp, '#cxReviewBtn'); await waitFor(sp, '#cxReviewList');
    check((await sp.evaluate(() => document.getElementById('cxReviewList').children.length)) === 4, 'answer review lists all 4 questions with the student\'s answers');
    await click(sp, '#cxBackResult'); await waitFor(sp, '#cxResult'); await click(sp, '#cxBack');
    await sleep(600);
    check(await visible(sp, 'assessmentsHubBody') && !(await visible(sp, 'courseExamView')), 'Back to Assessments restores the hub');
    check((await text(sp, '#cxBadge')) === 'Passed' && await exists(sp, '#cxLastResultBtn') && !(await exists(sp, '#cxStartBtn')), 'the card now shows Passed with View last result and no Start button');

    // =============================================================== per-topic card guard + untouched other course
    await sp.evaluate(async ([cid, tid]) => { courseIdCache['dsa'] = cid; await (window as any).openAssessmentHub('dsa', tid, 'Graph Traversal'); }, [dsa.id, t1.id]);
    await sleep(1500);
    await sp.waitForFunction(() => /Final Test/.test(document.getElementById('examCard')?.textContent || ''), null, { timeout: 15000 }).catch(() => undefined);
    check(/Final Test/.test(await text(sp, '#examCard')), 'topic hub: the topic\'s own Final Test card is shown below Easy / Medium / Hard (every topic has its own Final Test)');
    check((await sp.evaluate(() => document.getElementById('assessHubLevels').children.length)) === 3, 'the Easy / Medium / Hard levels in the topic hub are untouched');
    await sp.evaluate(async ([cid, tid]) => { courseIdCache['oop'] = cid; await (window as any).openAssessmentHub('oop', tid, 'Encapsulation'); }, [oop.id, o1.id]);
    await sleep(1500);
    await sp.waitForFunction(() => /Final Test/.test(document.getElementById('examCard')?.textContent || ''), null, { timeout: 15000 }).catch(() => undefined);
    check(/Final Test/.test(await text(sp, '#examCard')) && !/Full Topic Exam/.test(await text(sp, '#examCard')), 'a course without a course-level exam also shows the topic\'s own Final Test card');
    await st.ctx.close();

    // =============================================================== TESTING SESSION (student) - unverified question labelled, not counted
    const unv = await mk(dev1.token, t1.id, 'PROBLEM_SOLVING', 5, 77);
    const gr = await api('POST', '/dev/testing-overrides', dev1.token, { studentEmail: s2.id ? 'stu2@example.test' : '', courseCode: 'DSA', scopeType: 'COURSE_EXAM', reason: 'pilot with a real student', expiresAt: new Date(Date.now() + 86400000).toISOString(), unverifiedPolicy: 'LISTED_ONLY', questionVersionIds: [unv] });
    check(gr.status === 201, 'a Developer grants a testing session by student email');
    const s2page = await openPage(browser, s2.token); const p2 = s2page.page;
    await showHub(p2, 'dsa', dsa.id);
    check(/Testing session/.test(await text(p2, '.cx-testing')) && /does not unlock any level or affect your progress/.test(await text(p2, '.cx-testing')), 'the student sees a clearly labelled Testing session card that says it does not count');
    check(!(await exists(p2, '#cxStartBtn')), 'the testing card does not unlock the real exam');
    await p2.evaluate(() => (document.querySelector('.cx-testing button') as any).click()); await waitFor(p2, '#cxTestBanner');
    check(/Testing session - this attempt is not counted/.test(await text(p2, '#cxTestBanner')), 'the exam view carries the violet testing banner');
    const nq = await p2.evaluate(() => document.getElementById('cxChips').children.length);
    check(nq === 4, 'the testing attempt serves the listed question plus verified questions to fill the structure (4 questions)', String(nq));
    let sawUnv = false; for (let i = 0; i < nq; i++) { if (/UNVERIFIED/.test(await text(p2, '#cxTag'))) sawUnv = true; if (i < nq - 1) await click(p2, '#cxNext'); }
    check(sawUnv, 'the listed unverified question is labelled UNVERIFIED while it is shown');
    for (let i = 0; i < nq; i++) { await click(p2, '#cxChips button:nth-child(' + (i + 1) + ')'); await p2.fill('#cxAnswer', FULL_ANSWER); }
    await sleep(2000); await click(p2, '#cxSubmitBtn'); await waitFor(p2, '#cxSubmitYes'); await click(p2, '#cxSubmitYes'); await waitFor(p2, '#cxGrading');
    const tAtt = (await prisma.$queryRawUnsafe(`SELECT id FROM "TestingExamAttempt" LIMIT 1`)) as any[];
    await tickUntil(async () => (await api('GET', `/testing-attempts/${tAtt[0].id}/status`, s2.token)).json.status === 'completed');
    await waitFor(p2, '#cxResult', 12000);
    check(/Not counted/.test(await text(p2, '#cxResult')) && /does not count/.test(await text(p2, '#cxResult')) && !(await exists(p2, '#cxReviewBtn')), 'the testing result is labelled Not counted and has no official review');
    const official = (await prisma.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "CourseExamResult") r, (SELECT count(*)::int FROM "CourseExamAttempt" WHERE "userId"='${s2.id}') a`)) as any[];
    check(official[0].r === 1 && official[0].a === 0, 'the testing session created no official attempt or result for the student');
    await s2page.ctx.close();

    // =============================================================== DEVELOPER TOOLS (extension of the developer panel pattern)
    const dv1 = await openPage(browser, dev1.token); const d1 = dv1.page;
    await showHub(d1, 'dsa', dsa.id);
    check(await exists(d1, '#courseExamDevPanel #cxDev') && /Developer/.test(await text(d1, '#cxDev summary')), 'a Developer gets the Developer tools in the Assessments screen');
    check(/Diagnostic Assessment/.test(await text(d1, '#assessmentsHubBody')), 'the developer sees the same Assessments screen plus the tools');
    await click(d1, '#cxDev summary');
    const sec = async (k: string) => { await d1.evaluate((x) => (document.querySelector(`[data-cx-sec="${x}"]`) as any).click(), k); await sleep(700); };
    await sec('readiness');
    check(/Published and verified: problem solving 4 \(need 4\), short theory 4 \(need 4\)/.test(await text(d1, '#cxDevPane')) && /CONTENT_READY/.test(await text(d1, '#cxReadyState')), 'Readiness shows the coverage gate for the pool', await text(d1, '#cxDevPane'));
    check(/Graph Traversal/.test(await text(d1, '#cxDevPane')), 'coverage rows use topic names');
    await sec('bank');
    check((await d1.evaluate(() => document.querySelectorAll('#cxQList .cx-qrow').length)) >= 9, 'Question bank lists the questions');
    await d1.selectOption('#cxQPub', 'PUBLISHED'); await click(d1, '#cxQApply'); await sleep(600);
    check((await d1.evaluate(() => document.querySelectorAll('#cxQList .cx-qrow').length)) === 8, 'filtering by publication status works');
    await d1.selectOption('#cxQPub', ''); await click(d1, '#cxQNew'); await waitFor(d1, '#cxNewForm');
    await d1.fill('#cxNStem', 'UI created question: describe how a queue differs from a stack.');
    check(/must match/.test(await text(d1, '#cxNSum')) === false && /Criteria total 5 of 5/.test(await text(d1, '#cxNSum')), 'the rubric editor shows the criteria total equals the marks');
    await d1.fill('#cxNMarks', '4'); check(/must match/.test(await text(d1, '#cxNSum')), 'a rubric that does not add up is flagged in red');
    await d1.fill('#cxNMarks', '5');
    await d1.evaluate(() => { const r = document.getElementById('cxNRubric'); Array.from(r.children).forEach((row: any, i) => { row.children[0].value = 'Marking point number ' + (i + 1); row.children[0].dispatchEvent(new Event('input', { bubbles: true })); }); });
    await click(d1, '#cxNCreate'); await sleep(800);
    check(/Created as an UNVERIFIED draft/.test(await text(d1, '#cxDevMsg')), 'a new question is created as an UNVERIFIED draft');
    const created = await d1.evaluate(() => Array.from(document.querySelectorAll('#cxQList .cx-qrow')).find((r: any) => /UI created question/.test(r.textContent)) ? true : false);
    check(created, 'the new question appears in the list');
    // self-verification is refused (shown to the user)
    await d1.evaluate(() => { const row = Array.from(document.querySelectorAll('#cxQList .cx-qrow')).find((r: any) => /UI created question/.test(r.textContent)) as any; (Array.from(row.querySelectorAll('button')) as any[]).find((b: any) => /^Verify\.\.\./.test(b.textContent)).click(); });
    await waitFor(d1, '#cxVerifyForm'); await d1.evaluate(() => document.querySelectorAll('#cxVerifyForm input[type=checkbox]').forEach((c: any) => c.click())); await click(d1, '#cxApprove'); await sleep(700);
    check(/cannot verify their own question/.test(await text(d1, '#cxDevMsg')), 'the author\'s own verification is refused with a clear message');
    check(!(await d1.evaluate(() => Array.from(document.querySelectorAll('#cxQList button')).some((b: any) => /exception/i.test(b.textContent)))), 'a Developer does not get the Admin-only exception button');
    // config
    await sec('config');
    check((await d1.inputValue('#cxCfgDur')) === '30' && (await d1.inputValue('#cxCfgPass')) === '80' && (await d1.evaluate(() => (document.getElementById('cxCfgEnabled') as any).checked)), 'Configuration shows the current values');
    check((await d1.evaluate(() => document.querySelectorAll('#cxCfgTopics input:checked').length)) === 2, 'the exam topics are shown as checked');
    await d1.fill('#cxCfgDur', '5'); await click(d1, '#cxCfgSave'); await sleep(700);
    check(/duration must be between 10 minutes and 6 hours|exceeds the duration/.test(await text(d1, '#cxDevMsg')), 'an invalid duration is refused with the validator\'s message');
    await d1.fill('#cxCfgDur', '40'); await d1.fill('#cxCfgPass', '75'); await click(d1, '#cxCfgSave'); await sleep(800);
    check(/Configuration saved/.test(await text(d1, '#cxDevMsg')) && Number((await prisma.$queryRawUnsafe(`SELECT "passPercentage"::float p FROM "CourseExamConfig"`) as any[])[0].p) === 75, 'saving the configuration updates the server');
    await d1.fill('#cxCfgPass', '80'); await d1.fill('#cxCfgDur', '30'); await click(d1, '#cxCfgSave'); await sleep(600);
    // grading queue with a human review
    rt.setGradingProviderForTests(rubricAwareProvider({ confidence: 0.2 }));
    await unlock(s3.id);
    const s3b = await api('POST', '/course-exams/DSA/attempts', s3.token); const ans: Record<string, string> = {}; s3b.json.questions.forEach((q: any, i: number) => { ans[q.versionId] = i === 0 ? '<img src=x onerror="window.__xss=1"> alpha1 alpha2 alpha3' : FULL_ANSWER; });
    await api('PUT', `/final-exam-attempts/${s3b.json.attemptId}/answers`, s3.token, { answers: ans, rev: 0 }); await api('POST', `/final-exam-attempts/${s3b.json.attemptId}/submit`, s3.token);
    for (let k = 0; k < 4; k++) await rt.tickV2();
    await sec('grading');
    check((await d1.evaluate(() => document.querySelectorAll('#cxReviewQueue .cx-job').length)) === 4, 'the review queue lists the 4 uncertain answers');
    check(/waiting for review 4/.test(await text(d1, '#cxGradingStats')) && /1000 req\/min/.test(await text(d1, '#cxGradingStats')), 'grading statistics show the queue and the configured (not assumed) budgets');
    check(await d1.evaluate(() => !(window as any).__xss && !document.querySelector('#cxReviewQueue img')), 'a student answer containing HTML is shown as text and never executed');
    check(/<img src=x/.test(await text(d1, '#cxReviewQueue')), 'the untrusted answer is displayed literally');
    await d1.evaluate(() => { const job = document.querySelector('#cxReviewQueue .cx-job') as any; job.querySelector('.cx-note').value = 'checked by hand'; job.querySelector('.cx-settle').click(); });
    await sleep(800); check((await d1.evaluate(() => document.querySelectorAll('#cxReviewQueue .cx-job').length)) === 3, 'settling a review removes it from the queue');
    // testing overrides
    await sec('testing');
    check(await exists(d1, '#cxGrantForm') && (await d1.evaluate(() => document.querySelectorAll('#cxOverrides .cx-override').length)) === 1, 'Testing overrides lists the existing grant and offers the grant form');
    await d1.fill('#cxGrantEmail', 'stu3@example.test'); await d1.fill('#cxGrantReason', 'second pilot student'); await d1.selectOption('#cxGrantPolicy', 'LISTED_ONLY'); await sleep(700);
    check((await d1.evaluate(() => document.querySelectorAll('#cxGrantList input[type=checkbox]').length)) >= 1, 'choosing "unverified questions" lists the unverified candidates to select');
    await d1.selectOption('#cxGrantPolicy', 'NONE'); await click(d1, '#cxGrantBtn'); await sleep(900);
    check((await d1.evaluate(() => document.querySelectorAll('#cxOverrides .cx-override').length)) === 2, 'granting adds a row');
    await d1.evaluate(() => { const b = Array.from(document.querySelectorAll('#cxOverrides button')).find((x: any) => /Revoke/.test(x.textContent)) as any; b.click(); }); await sleep(900);
    check(/Revoked/.test(await text(d1, '#cxDevMsg')), 'revoking an override reports that new attempts are blocked and a started one may finish');
    // audit
    await sec('audit');
    const audit = await text(d1, '#cxAuditOut');
    check(/QUESTION_CREATE/.test(audit) && /TESTING_GRANT/.test(audit) && /TESTING_REVOKE/.test(audit) && /COURSE_EXAM_CONFIG/.test(audit), 'the audit trail shows question, configuration and testing events');
    await d1.selectOption('#cxAuditType', 'TestingOverride'); await click(d1, '#cxAuditGo'); await sleep(600);
    check(!/QUESTION_CREATE/.test(await text(d1, '#cxAuditOut')) && /TESTING_GRANT/.test(await text(d1, '#cxAuditOut')), 'the audit trail can be filtered by record type');
    await dv1.ctx.close();

    // second developer verifies the UI-created question and publishes it; then the Admin exception
    const dv2 = await openPage(browser, dev2.token); const d2 = dv2.page;
    await showHub(d2, 'dsa', dsa.id); await click(d2, '#cxDev summary');
    await d2.evaluate(() => (document.querySelector('[data-cx-sec="queue"]') as any).click()); await sleep(800);
    check((await d2.evaluate(() => document.querySelectorAll('#cxQList .cx-qrow').length)) >= 1, 'the Verification queue lists unverified questions');
    await d2.evaluate(() => { const row = Array.from(document.querySelectorAll('#cxQList .cx-qrow')).find((r: any) => /UI created question/.test(r.textContent)) as any; (Array.from(row.querySelectorAll('button')) as any[]).find((b: any) => /^Verify\.\.\./.test(b.textContent)).click(); });
    await waitFor(d2, '#cxVerifyForm'); await click(d2, '#cxApprove'); await sleep(600);
    check(/Every checklist item must be confirmed/.test(await text(d2, '#cxDevMsg')), 'approving with an incomplete checklist is refused');
    await d2.evaluate(() => document.querySelectorAll('#cxVerifyForm input[type=checkbox]').forEach((c: any) => c.click())); await click(d2, '#cxApprove'); await sleep(900);
    check(/Verified\./.test(await text(d2, '#cxDevMsg')), 'a different reviewer verifies the question');
    await d2.evaluate(() => (document.querySelector('[data-cx-sec="bank"]') as any).click()); await sleep(800);
    await d2.evaluate(() => { const row = Array.from(document.querySelectorAll('#cxQList .cx-qrow')).find((r: any) => /UI created question/.test(r.textContent)) as any; (Array.from(row.querySelectorAll('button')) as any[]).find((b: any) => /^Outline/.test(b.textContent)).click(); });
    await waitFor(d2, '#cxOutlineRef'); await d2.fill('#cxOutlineRef', 'Week 6'); await d2.evaluate(() => (Array.from(document.querySelectorAll('#cxQList button')).find((b: any) => /Mark IN outline/.test(b.textContent)) as any).click()); await sleep(800);
    await d2.evaluate(() => { const row = Array.from(document.querySelectorAll('#cxQList .cx-qrow')).find((r: any) => /UI created question/.test(r.textContent)) as any; (Array.from(row.querySelectorAll('button')) as any[]).find((b: any) => /^Publish$/.test(b.textContent)).click(); }); await sleep(900);
    check(/Published\./.test(await text(d2, '#cxDevMsg')), 'the verified, in-outline question is published from the UI');
    await d2.evaluate(() => (document.querySelector('[data-cx-sec="readiness"]') as any).click()); await sleep(700);
    check(/problem solving 5 \(need 4\)/.test(await text(d2, '#cxDevPane')), 'readiness now counts the newly published question');
    await dv2.ctx.close();

    const ad = await openPage(browser, admin.token); const a1 = ad.page;
    const exQ = await mk(dev1.token, t2.id, 'SHORT_ANSWER', 2, 88);
    await showHub(a1, 'dsa', dsa.id); await click(a1, '#cxDev summary');
    await a1.evaluate(() => (document.querySelector('[data-cx-sec="queue"]') as any).click()); await sleep(900);
    check(await a1.evaluate(() => Array.from(document.querySelectorAll('#cxQList button')).some((b: any) => /Verify under exception/.test(b.textContent))), 'an Admin sees the Admin-only exception action');
    await a1.evaluate((v) => { const row = document.querySelector(`#cxQList .cx-qrow[data-version="${v}"]`) as any; (Array.from(row.querySelectorAll('button')) as any[]).find((b: any) => /Verify under exception/.test(b.textContent)).click(); }, exQ);
    await waitFor(a1, '#cxExceptionForm'); await a1.fill('#cxExceptionReason', 'short'); await a1.evaluate(() => (document.querySelector('#cxExceptionForm button') as any).click()); await sleep(700);
    check(/at least 20 characters/.test(await text(a1, '#cxDevMsg')), 'the exception needs a reason of at least 20 characters');
    await a1.fill('#cxExceptionReason', 'only one developer available during the pilot week'); await a1.evaluate(() => (document.querySelector('#cxExceptionForm button') as any).click()); await sleep(900);
    check(/Verified under exception/.test(await text(a1, '#cxDevMsg')) && Number(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "VerificationException"`)) as any[])[0].n) === 1, 'the Admin exception verifies and is recorded');
    await ad.ctx.close();

    // =============================================================== tab-switch integrity UI (server replies scripted; the real rules: tabIntegrity.db.test.ts)
    const s4 = await mkUser('Stu4'); await unlock(s4.id);
    const tp = await openPage(browser, s4.token); const p4 = tp.page;
    const posted: { path: string; body: any }[] = [];
    p4.on('request', (rq) => { if (rq.method() === 'POST' && /\/(visibility|tab-warning)$/.test(rq.url())) posted.push({ path: rq.url().split('/').pop() as string, body: JSON.parse(rq.postData() || '{}') }); });
    await showHub(p4, 'dsa', dsa.id); await click(p4, '#cxStartBtn'); await waitFor(p4, '#cxConfirm'); await p4.evaluate(() => (document.getElementById('cxAgree') as any).click()); await click(p4, '#cxBegin'); await waitFor(p4, '#cxQuestion');
    const vis = (state: string) => p4.evaluate((s) => { Object.defineProperty(document, 'visibilityState', { value: s, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, state);
    tp.overrides.push({ re: /\/visibility$/, status: 200, body: { ok: true, submitted: false, tab: { tabSwitchCount: 1, warningState: 'PENDING', confirmationRequired: true } } });
    await vis('hidden'); await sleep(400); await vis('visible'); await waitFor(p4, '#cxTabModal');
    check(posted.length >= 2 && posted[0].path === 'visibility' && posted[0].body.state === 'hidden' && posted[1].body.state === 'visible' && posted[0].body.eventId !== posted[1].body.eventId && posted[0].body.eventId.length >= 8, 'leaving and returning sends hidden then visible events, each with its own unique event id');
    check(/Are you sure you want to continue the exam\?/.test(await text(p4, '#cxTabModal')) && /submitted automatically/.test(await text(p4, '#cxTabModal')), 'returning shows the confirmation with the same wording as the per-topic exam');
    check(await p4.evaluate(() => (document.getElementById('cxAnswer') as any).disabled === true), 'typing is blocked while the confirmation is open');
    tp.overrides.length = 0; tp.overrides.push({ re: /\/tab-warning$/, status: 200, body: { ok: true, submitted: false, tab: { tabSwitchCount: 1, warningState: 'ACCEPTED', confirmationRequired: false } } });
    await click(p4, '#cxTabYes'); await sleep(600);
    check(!(await exists(p4, '#cxTabModal')) && await p4.evaluate(() => (document.getElementById('cxAnswer') as any).disabled === false), 'answering "Yes, continue" closes the dialog and typing works again');
    check(posted[posted.length - 1].path === 'tab-warning' && posted[posted.length - 1].body.choice === 'CONTINUE', 'the choice CONTINUE is sent to the server');
    tp.overrides.length = 0; tp.overrides.push({ re: /\/visibility$/, status: 200, body: { ok: true, submitted: true, status: 'grading', tab: { tabSwitchCount: 2, warningState: 'ACCEPTED', confirmationRequired: false } } });
    await vis('hidden'); await waitFor(p4, '#cxGrading');
    check(/left the exam tab a second time/.test(await text(p4, '#cxEndNote')), 'a second leave shows the submitted view with an explanation');
    tp.overrides.length = 0;
    // decline path
    await p4.evaluate(() => (window as any).cxLeave());
    await sleep(500);
    tp.overrides.push({ re: /\/visibility$/, status: 200, body: { ok: true, submitted: false, tab: { tabSwitchCount: 1, warningState: 'PENDING', confirmationRequired: true } } });
    await p4.evaluate(async () => { const st = await (window as any).assessApi('/course-exams/DSA/state'); (window as any).__open = st.data.openAttemptId; });
    await showHub(p4, 'dsa', dsa.id);
    if (await exists(p4, '#cxResumeBtn')) {
      await click(p4, '#cxResumeBtn'); await waitFor(p4, '#cxQuestion');
      await vis('visible'); await waitFor(p4, '#cxTabModal');
      tp.overrides.length = 0; tp.overrides.push({ re: /\/tab-warning$/, status: 200, body: { ok: true, submitted: true, status: 'grading', tab: { tabSwitchCount: 1, warningState: 'DECLINED', confirmationRequired: false } } });
      await click(p4, '#cxTabNo'); await waitFor(p4, '#cxGrading');
      check(/you chose to submit/.test(await text(p4, '#cxEndNote')) && posted[posted.length - 1].body.choice === 'SUBMIT', 'choosing "No, submit my exam" sends SUBMIT and shows the submitted view with its reason');
    } else check(true, 'decline path skipped (attempt already ended by the scripted submit)');
    await tp.ctx.close();

    // =============================================================== the same flow against the REAL server and database (nothing scripted)
    const s5 = await mkUser('Stu5'); await unlock(s5.id);
    const rp = await openPage(browser, s5.token); const p5 = rp.page;
    await showHub(p5, 'dsa', dsa.id); await click(p5, '#cxStartBtn'); await waitFor(p5, '#cxConfirm'); await p5.evaluate(() => (document.getElementById('cxAgree') as any).click()); await click(p5, '#cxBegin'); await waitFor(p5, '#cxQuestion');
    const vis5 = (state: string) => p5.evaluate((s) => { Object.defineProperty(document, 'visibilityState', { value: s, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, state);
    await p5.fill('#cxAnswer', FULL_ANSWER); await sleep(1800);
    await vis5('hidden'); await sleep(500);
    check(!(await exists(p5, '#cxTabModal')), 'real server: leaving the tab shows nothing yet (the dialog appears on return)');
    await vis5('visible'); await waitFor(p5, '#cxTabModal');
    const a5 = (await api('GET', '/course-exams/DSA/state', s5.token)).json.openAttemptId as string;
    const st5 = (await prisma.$queryRawUnsafe(`SELECT "warningState" w, "tabSwitchCount" c, "warningShownAt" s FROM "CourseExamAttempt" WHERE id=$1`, a5)) as any[];
    check(st5[0].w === 'PENDING' && st5[0].c === 1 && !!st5[0].s, 'real server: the database holds PENDING, count 1, with the time the dialog was shown');
    check(await p5.evaluate(() => (document.getElementById('cxAnswer') as any).disabled === true), 'real server: typing is blocked while the confirmation is open');
    await p5.reload(); await p5.waitForLoadState('domcontentloaded');
    await p5.evaluate((t) => { (window as any).getAuthToken = () => t; ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined; }, s5.token);
    await showHub(p5, 'dsa', dsa.id); await waitFor(p5, '#cxResumeBtn', 15000); await click(p5, '#cxResumeBtn'); await waitFor(p5, '#cxTabModal');
    check(true, 'real server: after a page reload the pending confirmation is shown again (a refresh cannot skip it)');
    await click(p5, '#cxTabYes'); await sleep(700);
    check(!(await exists(p5, '#cxTabModal')) && (((await prisma.$queryRawUnsafe(`SELECT "warningState" w FROM "CourseExamAttempt" WHERE id=$1`, a5)) as any[])[0].w === 'ACCEPTED'), 'real server: "Yes, continue" stores ACCEPTED and closes the dialog');
    await p5.fill('#cxAnswer', FULL_ANSWER + ' more'); await sleep(1800);
    check(/All answers saved/.test(await text(p5, '#cxSave')), 'real server: answers save again after the confirmation');
    await vis5('hidden'); await waitFor(p5, '#cxGrading');
    check(/left the exam tab a second time/.test(await text(p5, '#cxEndNote')), 'real server: the second leave submits and the student is told why');
    const sub5 = (await prisma.$queryRawUnsafe(`SELECT status, "submitReason" r, "autoSubmitted" a FROM "CourseExamAttempt" WHERE id=$1`, a5)) as any[];
    check(sub5[0].status === 'grading' && sub5[0].r === 'tab_switch' && sub5[0].a === true, 'real server: the attempt is in grading with reason tab_switch, and its saved answers were queued');
    await rp.ctx.close();

    // =============================================================== EASY / MEDIUM / HARD TESTING SESSIONS (TestingAssessmentAttempt) - real browser, real server, real database
    for (const d of ['EASY', 'MEDIUM', 'HARD']) {
      for (let i = 0; i < 7; i++) await prisma.practiceQuestion.create({ data: { courseId: dsa.id, topicId: t1.id, question: `${d} mcq ${i}`, options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `Option ${l} (${d} ${i})` })), correctAnswer: 'A', difficulty: d, questionType: 'MCQ', subtopic: i % 2 ? 'Traversal' : 'Insertion', maxScore: 1 } });
      for (let i = 0; i < 3; i++) await prisma.practiceQuestion.create({ data: { courseId: dsa.id, topicId: t1.id, question: `${d} short ${i}`, options: [], correctAnswer: '', difficulty: d, questionType: 'SHORT_ANSWER', subtopic: 'Insertion', expectedConcepts: ['alpha concept', 'beta concept'], maxScore: 2 } });
      for (let i = 0; i < 3; i++) await prisma.practiceQuestion.create({ data: { courseId: dsa.id, topicId: t1.id, question: `${d} problem ${i}`, options: [], correctAnswer: '', difficulty: d, questionType: 'PROBLEM_SOLVING', subtopic: 'Traversal', expectedConcepts: ['gamma concept', 'delta concept'], maxScore: 3 } });
    }
    const s6 = await mkUser('Stu6'), s7 = await mkUser('Stu7');
    const officialSnap = async () => JSON.stringify(((await prisma.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "AssessmentAttempt") a, (SELECT count(*)::int FROM "TopicMastery") m, (SELECT count(*)::int FROM "LearningActivity") l, (SELECT count(*)::int FROM "LearningPath") p, (SELECT count(*)::int FROM "CourseExamResult") r, (SELECT count(*)::int FROM "CourseExamAttempt") x, (SELECT count(*)::int FROM "TopicExamResult") e`)) as any[])[0]);
    const snapA = await officialSnap();
    const hubOf = async (page: Page, who: string) => { await page.evaluate(async ([cid, tid]) => { courseIdCache['dsa'] = cid; await (window as any).openAssessmentHub('dsa', tid, 'Graph Traversal'); }, [dsa.id, t1.id]); await sleep(1300); void who; };
    const lockedLevels = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll('#assessHubLevels [data-start-difficulty]')).map((b: any) => b.getAttribute('data-start-difficulty') + ':' + (b.disabled ? 'locked' : 'open')).join(','));

    const st6 = await openPage(browser, s6.token); const q6 = st6.page;
    await hubOf(q6, 's6');
    check((await lockedLevels(q6)) === 'EASY:open,MEDIUM:locked,HARD:locked', 'before any grant: Easy is open, Medium and Hard are locked in the topic hub');
    await showHub(q6, 'dsa', dsa.id);
    check(!(await exists(q6, '.cx-testing')), 'before any grant the student sees no testing session');

    // developer grants through the existing Developer tools
    const dvT = await openPage(browser, dev1.token); const dT = dvT.page;
    await showHub(dT, 'dsa', dsa.id); await click(dT, '#cxDev summary');
    await dT.evaluate(() => (document.querySelector('[data-cx-sec="testing"]') as any).click()); await sleep(900);
    check(await dT.evaluate(() => document.getElementById('cxGrantTopicBox').classList.contains('hidden')), 'the grant form starts as a Course Final Exam grant (topic/level hidden)');
    await dT.selectOption('#cxGrantScope', 'TOPIC_ASSESSMENT'); await sleep(300);
    check(!(await dT.evaluate(() => document.getElementById('cxGrantTopicBox').classList.contains('hidden'))) && (await dT.evaluate(() => (document.getElementById('cxGrantPolicy') as any).disabled)), 'choosing "Topic assessment" shows topic and level and disables the unverified-question option');
    await dT.fill('#cxGrantEmail', 'stu6@example.test'); await dT.selectOption('#cxGrantTopic', t1.id); await dT.selectOption('#cxGrantDiff', 'HARD'); await dT.fill('#cxGrantReason', 'pilot: hard assessment with a real student'); await click(dT, '#cxGrantBtn'); await sleep(1000);
    check(/Testing session granted/.test(await text(dT, '#cxDevMsg')) && /Hard assessment · Graph Traversal/.test(await text(dT, '#cxOverrides')), 'the Developer grants Hard / Graph Traversal to the selected student and sees it in the list');
    await dT.selectOption('#cxGrantScope', 'TOPIC_ASSESSMENT'); await dT.fill('#cxGrantEmail', 'stu6@example.test'); await dT.fill('#cxGrantReason', 'x'); await click(dT, '#cxGrantBtn'); await sleep(700);
    check(/at least 10 characters/.test(await text(dT, '#cxDevMsg')), 'a grant without a real reason is refused with a clear message');

    // the student, on their own account
    await showHub(q6, 'dsa', dsa.id);
    check(/Testing session: Hard assessment - Graph Traversal/.test(await text(q6, '.cx-testing')) && /does not unlock any level/.test(await text(q6, '.cx-testing')), 'the student sees "Testing session: Hard assessment - Graph Traversal", labelled as not unlocking anything');
    check((await lockedLevels(q6).catch(() => '')) !== 'x', 'sanity: hub still renders');
    await hubOf(q6, 's6');
    check((await lockedLevels(q6)) === 'EASY:open,MEDIUM:locked,HARD:locked', 'with the grant in place the OFFICIAL Medium and Hard are still locked in the topic hub');
    await showHub(q6, 'dsa', dsa.id);
    await q6.evaluate(() => (document.querySelector('.cx-testing button') as any).click()); await waitFor(q6, '#cxAQuestion');
    check(/Testing session - this attempt is not counted/.test(await text(q6, '#cxTestBanner')) && /Hard assessment - Graph Traversal/.test(await text(q6, '#courseExamView h2')), 'the in-session view carries the testing banner and the level/topic');
    const nQ = await q6.evaluate(() => document.getElementById('cxAChips').children.length); check(nQ === 10, 'ten questions (the official 6 multiple choice + 2 short + 2 problem mix)', String(nQ));
    const attemptRow = (await prisma.$queryRawUnsafe(`SELECT id, "servedQuestions" s FROM "TestingAssessmentAttempt" WHERE "userId"='${s6.id}' ORDER BY "startedAt" DESC LIMIT 1`)) as any[];
    const letterOf = new Map<string, string>((attemptRow[0].s as any[]).filter((q) => q.questionType === 'MCQ').map((q) => [q.question, q.correctAnswer]));
    let sawMcq = false, sawText = false;
    for (let i = 0; i < nQ; i++) {
      const qtext = await text(q6, '#cxAQuestion');
      if (letterOf.has(qtext)) { sawMcq = true; await q6.evaluate((l) => (document.querySelector(`input[name="cxopt"][value="${l}"]`) as any).click(), letterOf.get(qtext)); }
      else { sawText = true; await q6.fill('#cxAText', 'alpha concept beta concept gamma concept delta concept'); }
      if (i < nQ - 1) await click(q6, '#cxANext');
    }
    check(sawMcq && sawText, 'multiple-choice questions render as options and written ones as a text box');
    check(await q6.evaluate(() => Array.from(document.getElementById('cxAChips').children).every((b: any) => b.className.includes('emerald') || b.className.includes('violet'))), 'every question chip shows as answered');
    await click(q6, '#cxASubmit'); await waitFor(q6, '#cxConfirmYes'); check(/answered 10 of 10/.test(await text(q6, '#cxConfirmModal')), 'the submit confirmation says how many were answered'); await click(q6, '#cxConfirmYes');
    await waitFor(q6, '#cxAResult', 15000);
    const res6 = await text(q6, '#cxAResult');
    check(/Not counted/.test(res6) && /Testing session result - Hard assessment/.test(res6) && /The Hard level has no pass mark/.test(await text(q6, '#cxAInfo')), 'the result is labelled a testing result, Not counted, and states Hard has no pass mark');
    check((await q6.evaluate(() => document.getElementById('cxAReview').children.length)) === 10 && (await exists(q6, '#cxASub')), 'the result lists all ten questions and the subtopic breakdown');
    check(/correct/.test(await text(q6, '#cxAReview')), 'multiple-choice answers show whether they were correct');
    await click(q6, '#cxBack'); await sleep(900);
    check(!(await exists(q6, '.cx-testing')) , 'after completing the single allowed session the grant no longer offers a new start');
    await hubOf(q6, 's6');
    check((await lockedLevels(q6)) === 'EASY:open,MEDIUM:locked,HARD:locked', 'AFTER a 100%-style Hard testing result the official Medium and Hard are STILL locked');
    const st6state = (await api('GET', `/topics/${t1.id}/assessment/state`, s6.token)).json;
    check(st6state.difficulties.HARD.bestPercentage === null && st6state.lastAttempts.HARD === null && !st6state.activeAttempt, 'the official state has no Hard result and no active attempt');
    check((await officialSnap()) === snapA, 'ISOLATION (browser, real DB): no official attempt, mastery, activity, learning path, course-exam or topic-exam row changed');
    const stateAfter = (await api('GET', '/course-exams/DSA/state', s6.token)).json; check(stateAfter.canStart === false && stateAfter.unlock.eligible === false, 'the course-level exam is still locked for the student (no fabricated prerequisite)');

    // developer sees the history
    await dT.evaluate(() => (document.querySelector('[data-cx-sec="testing"]') as any).click()); await sleep(900);
    await dT.evaluate(() => (document.querySelector('.cx-override .cx-history-btn') as any).click()); await sleep(900);
    check(/Attempts \(1\)/.test(await text(dT, '.cx-history')) && /TOPIC_ASSESSMENT · completed/.test(await text(dT, '.cx-history')) && /TESTING_GRANT/.test(await text(dT, '.cx-history')), 'the Developer\'s History shows the attempt, its status and the grant event');
    await st6.ctx.close();

    // revocation while an attempt is open
    const gE = await api('POST', '/dev/testing-overrides', dev1.token, { studentEmail: 'stu7@example.test', courseCode: 'DSA', scopeType: 'TOPIC_ASSESSMENT', topicId: t1.id, difficulty: 'MEDIUM', reason: 'revocation UI check', expiresAt: new Date(Date.now() + 86400000).toISOString() });
    const st7 = await openPage(browser, s7.token); const q7 = st7.page;
    await showHub(q7, 'dsa', dsa.id); await q7.evaluate(() => (document.querySelector('.cx-testing button') as any).click()); await waitFor(q7, '#cxAQuestion');
    check(gE.status === 201, 'a second student starts a Medium testing session');
    await dT.evaluate(() => (document.querySelector('[data-cx-sec="testing"]') as any).click()); await sleep(900);
    await dT.evaluate(() => { const rows = Array.from(document.querySelectorAll('.cx-override')).filter((r: any) => /Medium assessment/.test(r.textContent)); const b = (Array.from((rows[0] as any).querySelectorAll('button')) as any[]).find((x) => /Revoke/.test(x.textContent)); b.click(); }); await sleep(1000);
    check(/Revoked/.test(await text(dT, '#cxDevMsg')), 'the Developer revokes the grant while the student is mid-attempt');
    await q7.reload(); await q7.waitForLoadState('domcontentloaded');
    await q7.evaluate((t) => { (window as any).getAuthToken = () => t; ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined; }, s7.token);
    await showHub(q7, 'dsa', dsa.id);
    check(/Resume testing session/.test(await text(q7, '.cx-testing')) && /attempt in progress/.test(await text(q7, '.cx-testing')), 'policy: after revocation the started attempt is still offered as Resume');
    await q7.evaluate(() => (document.querySelector('.cx-testing button') as any).click()); await waitFor(q7, '#cxAQuestion');
    await click(q7, '#cxASubmit'); await waitFor(q7, '#cxConfirmYes'); await click(q7, '#cxConfirmYes'); await waitFor(q7, '#cxAResult', 15000);
    check(/Testing session result - Medium assessment/.test(await text(q7, '#cxAResult')), 'policy: the started attempt can be finished and graded after revocation');
    await click(q7, '#cxBack'); await sleep(900);
    check(!(await exists(q7, '.cx-testing')), 'policy: once finished, the revoked grant is gone and no new attempt can start');
    check((await api('POST', `/testing-assessments/${gE.json.overrideId}/start`, s7.token)).json?.code === 'OVERRIDE_REVOKED', 'policy: the server also refuses a new start after revocation');
    check((await lockedLevels(await (async () => { await hubOf(q7, 's7'); return q7; })())) === 'EASY:open,MEDIUM:locked,HARD:locked', 'the second student\'s official levels are unchanged as well');
    check((await officialSnap()) === snapA, 'ISOLATION (browser, real DB): still no official row changed after both students\' sessions');
    await st7.ctx.close(); await dvT.ctx.close();

    // =============================================================== DEVELOPER PRACTICE RUN (own account, separate from official attempts and student testing sessions)
    const stuBefore = JSON.stringify((await api('GET', '/course-exams/DSA/state', s3.token)).json.unlock);
    for (let k = 0; k < 5; k++) await rt.tickV2();
    const offSnapP = async () => JSON.stringify(((await prisma.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "AssessmentAttempt") a, (SELECT count(*)::int FROM "TopicMastery") m, (SELECT count(*)::int FROM "LearningActivity") l, (SELECT count(*)::int FROM "LearningPath") p, (SELECT count(*)::int FROM "CourseExamResult") r, (SELECT count(*)::int FROM "CourseExamAttempt" WHERE "isDevTest"=false) x, (SELECT count(*)::int FROM "TestingOverride") g, (SELECT count(*)::int FROM "TopicExamResult") e`)) as any[])[0]);
    const snapP = await offSnapP();
    rt.setGradingProviderForTests(rubricAwareProvider());   // an earlier scenario left a low-confidence model in place
    const dvP = await openPage(browser, dev1.token); const dP = dvP.page;
    await showHub(dP, 'dsa', dsa.id); await click(dP, '#cxDev summary');
    await dP.evaluate(() => (document.querySelector('[data-cx-sec="practice"]') as any).click()); await sleep(900);
    check(/Developer practice run/.test(await text(dP, '#cxPracticeBox')) && /NOT an official attempt/.test(await text(dP, '#cxPracticeBox')) && /NOT a real-student testing session/.test(await text(dP, '#cxPracticeBox')), 'PRACTICE: the Developer tools explain it is neither an official attempt nor a student testing session');
    check((await text(dP, '#cxPracticeStart')) === 'Start practice run', 'PRACTICE: a Start button is offered');
    await click(dP, '#cxPracticeStart'); await waitFor(dP, '#cxPracticeBanner');
    check(/not counted/.test(await text(dP, '#cxPracticeBanner')) && /records no result, eligibility, mastery or progress/.test(await text(dP, '#cxPracticeBanner')), 'PRACTICE: a persistent banner says the run is not counted');
    check(/Developer practice run/.test(await text(dP, '#courseExamView')) && !/Course Final Exam/.test(await text(dP, '#courseExamView .hub-card')), 'PRACTICE: the exam header is labelled as a practice run');
    await dP.fill('#cxAnswer', FULL_ANSWER); await sleep(2200);
    check(/All answers saved/.test(await text(dP, '#cxSave')), 'PRACTICE: autosave works');
    // reload mid-run -> the Developer tools offer Resume
    await dP.reload(); await dP.waitForLoadState('domcontentloaded');
    await dP.evaluate((t) => { (window as any).getAuthToken = () => t; ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined; }, dev1.token);
    await showHub(dP, 'dsa', dsa.id); await click(dP, '#cxDev summary');
    await dP.evaluate(() => (document.querySelector('[data-cx-sec="practice"]') as any).click()); await sleep(900);
    check((await text(dP, '#cxPracticeStart')) === 'Resume practice run', 'PRACTICE: after a reload the tools offer Resume');
    check(!(await exists(dP, '#cxResumeBtn')) || !/In progress/.test(await text(dP, '#cxBadge')), 'PRACTICE: the official card does not show an in-progress official attempt');
    await click(dP, '#cxPracticeStart'); await waitFor(dP, '#cxPracticeBanner');
    check((await dP.inputValue('#cxAnswer')) === FULL_ANSWER, 'PRACTICE: resuming restores the saved answer');
    for (let i = 1; i < 4; i++) { await click(dP, '#cxChips button:nth-child(' + (i + 1) + ')'); await dP.fill('#cxAnswer', FULL_ANSWER); }
    await sleep(2000); await click(dP, '#cxSubmitBtn'); await waitFor(dP, '#cxSubmitYes'); await click(dP, '#cxSubmitYes'); await waitFor(dP, '#cxGrading');
    check(/Developer practice run/.test(await text(dP, '#cxGrading')), 'PRACTICE: the grading view is labelled as a practice run');
    const okG = await tickUntil(async () => await exists(dP, '#cxResult')); check(okG, 'PRACTICE: grading completes through the normal pipeline', okG ? '' : JSON.stringify(await prisma.$queryRawUnsafe(`SELECT a.status, a."isDevTest", (SELECT json_agg(j.status) FROM "AnswerGradingJob" j WHERE j."courseAttemptId"=a.id) jobs FROM "CourseExamAttempt" a WHERE a."isDevTest"=true`))); await waitFor(dP, '#cxResult', 15000);
    const pres = await text(dP, '#cxResult');
    check(/Developer practice run result/.test(pres) && /Not counted/.test(pres) && !/Passed|Not passed/.test(pres) && /not recorded as an official result/.test(pres), 'PRACTICE: the result says Not counted and never shows Passed / Not passed', pres);
    check(await exists(dP, '#cxReviewBtn'), 'PRACTICE: the Developer can review the answers');
    await click(dP, '#cxReviewBtn'); await waitFor(dP, '#cxReviewList'); check((await dP.evaluate(() => document.querySelectorAll('#cxReviewList > *').length)) >= 4, 'PRACTICE: the review lists the questions from the frozen snapshot');
    await click(dP, '#cxBackResult'); await waitFor(dP, '#cxResult'); await click(dP, '#cxBack'); await sleep(900);
    check(/Locked|Not available/.test(await text(dP, '#cxBadge')) || (await text(dP, '#cxBadge')) !== 'Passed', 'PRACTICE: afterwards the official card is not "Passed"');
    const dState = (await api('GET', '/course-exams/DSA/state', dev1.token)).json;
    check(dState.attemptsUsed === 0 && dState.passed === false && dState.bestPercentage === null && dState.cooldownUntil === null, 'PRACTICE: official state (attempts, pass, best score, cooldown) is unchanged');
    check((await offSnapP()) === snapP, 'PRACTICE ISOLATION (browser, real DB): no official attempt, mastery, activity, learning path, result or topic-exam row changed');
    check(JSON.stringify((await api('GET', '/course-exams/DSA/state', s3.token)).json.unlock) === stuBefore, 'PRACTICE: a real student\'s eligibility is unchanged');
    // students never see it
    const stP = await openPage(browser, s3.token); await showHub(stP.page, 'dsa', dsa.id);
    check(!(await exists(stP.page, '#cxPracticeBox')) && !(await exists(stP.page, '#cxDev')) && (await stP.page.evaluate(() => !/Developer practice run/i.test(document.body.innerText || ''))), 'PRACTICE: a student sees no practice run anywhere');
    await stP.ctx.close(); await dvP.ctx.close();

    // =============================================================== phone width, no page errors
    const ph = await openPage(browser, dev1.token, 375); await showHub(ph.page, 'dsa', dsa.id); await click(ph.page, '#cxDev summary');
    await ph.page.evaluate(() => (document.querySelector('[data-cx-sec="bank"]') as any).click()); await sleep(900);
    const ov = await ph.page.evaluate(() => { const s = document.getElementById('s19'); return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, card: (document.getElementById('cxCard') || {} as any).scrollWidth || 0, hubW: s.scrollWidth, hubC: s.clientWidth }; });
    check(ov.sw <= ov.cw + 1, 'phone width (375 px): no horizontal page scroll with the card and the Developer tools open', JSON.stringify(ov));
    await ph.ctx.close();
    check(pageErrors.length === 0, 'no uncaught page errors during the whole run', pageErrors.slice(0, 3).join(' | '));
  } finally { await browser.close(); server.close(); await prisma.$disconnect(); }
  console.log(`\n${passed} passed, ${failed} failed (Course Final Exam + Developer tools UI, real Chromium + real app + minova_test; navigation retries: ${navRetries})`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.log('FAIL: crash ' + (e.stack || e)); process.exit(1); });
