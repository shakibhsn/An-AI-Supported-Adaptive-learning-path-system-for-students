/**
 * CLIENT RESILIENCE of the Course Final Exam page: real Chromium + the CURRENT frontend/index.html + the real Express app + `minova_test`.
 * Controlled failures are injected between the browser and the real server (dropped connection, 503, 401, slow server) and in the browser
 * (wrong or jumping clock, two tabs, reload). Run: npx tsx tests/v2/courseExamResilience.test.ts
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

type Override = { re: RegExp; status: number; body: unknown; abort?: boolean };
let slowMs = 0, inflight = 0, maxInflight = 0;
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
    if (ov && ov.abort) return route.abort('connectionfailed');
    if (ov) return route.fulfill({ status: ov.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(ov.body) });
    const isSave = req.method() === 'PUT' && /\/answers$/.test(u.pathname);
    if (isSave) { inflight++; maxInflight = Math.max(maxInflight, inflight); if (slowMs) await sleep(slowMs); }
    const r = await fetch(realBase + p, { method: req.method(), headers: { 'Content-Type': 'application/json', ...(req.headers().authorization ? { Authorization: req.headers().authorization } : {}) }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : (req.postData() || undefined) });
    const bodyText = await r.text(); if (isSave) inflight--;
    return route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: bodyText });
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
  const s1 = await mkUser('Stu1'), s2 = await mkUser('Stu2'), s3 = await mkUser('Stu3'), s4 = await mkUser('Stu4'), s5 = await mkUser('Stu5'), s6 = await mkUser('Stu6');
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
  const attemptRow = async (id: string) => ((await prisma.$queryRawUnsafe(`SELECT status, "savedAnswers" a, rev, "deadlineAt" d FROM "CourseExamAttempt" WHERE id=$1`, id)) as any[])[0];
  const stateOf = async (tok: string) => (await api('GET', '/course-exams/DSA/state', tok)).json;
  const startExam = async (b: Browser, user: { id: string; token: string }, opts: { skewMs?: number } = {}) => {
    const o = await openPage(b, user.token);
    if (opts.skewMs) await o.page.addInitScript((ms) => { const real = Date.now.bind(Date); (Date as any).now = () => real() + ms; }, opts.skewMs);
    if (opts.skewMs) { await o.page.reload(); await o.page.waitForLoadState('domcontentloaded'); await o.page.evaluate((t) => { (window as any).getAuthToken = () => t; ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined; }, user.token); }
    await showHub(o.page, 'dsa', dsa.id);
    await click(o.page, '#cxStartBtn'); await waitFor(o.page, '#cxConfirm');
    await o.page.evaluate(() => { (document.getElementById('cxAgree') as any).click(); }); await click(o.page, '#cxBegin'); await waitFor(o.page, '#cxQuestion');
    return o;
  };
  const saveText = (page: Page) => text(page, '#cxSave');
  const until = async (cond: () => Promise<boolean>, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await cond()) return true; await sleep(250); } return false; };

  try {
    // fixtures: five eligible students (one exam each so attempts never interfere)
    const users = [s1, s2, s3, s4, s5, s6]; for (const u of users) await unlock(u.id);

    // ================================================================ R1 network drop while typing, then recovery
    {
      const o = await startExam(browser, s1); const p = o.page; const id = (await stateOf(s1.token)).openAttemptId as string;
      o.overrides.push({ re: /\/answers$/, status: 0, body: {}, abort: true });
      await p.fill('#cxAnswer', 'typed while offline one'); await sleep(2600);
      check(/Not saved/.test(await saveText(p)), 'R1 offline: the page says the answer is NOT saved (will retry) instead of "saved"', await saveText(p));
      check(!/"typed while offline one"/.test(JSON.stringify((await attemptRow(id)).a)), 'R1 offline: the server really has nothing yet');
      check((await p.inputValue('#cxAnswer')) === 'typed while offline one', 'R1 offline: the typed text is still in the box');
      await p.fill('#cxAnswer', 'typed while offline one and more'); await sleep(300);
      o.overrides.length = 0;
      check(await until(async () => /All answers saved/.test(await saveText(p)), 25000), 'R1 reconnect: the page retries by itself and reports "All answers saved"', await saveText(p));
      check(Object.values((await attemptRow(id)).a).includes('typed while offline one and more'), 'R1 reconnect: the LATEST text (not the stale one) reached the server');
      await o.ctx.close();
    }

    // ================================================================ R2 server errors (503) then recovery, with backoff (no request storm)
    {
      const o = await startExam(browser, s2); const p = o.page; const id = (await stateOf(s2.token)).openAttemptId as string;
      let puts = 0; await p.route(/answers$/, async (r) => r.fallback()); p.on('request', (rq) => { if (rq.method() === 'PUT' && /answers$/.test(rq.url())) puts++; });
      o.overrides.push({ re: /\/answers$/, status: 503, body: { error: 'Service unavailable' } });
      await p.fill('#cxAnswer', 'during an outage'); await sleep(9000);
      check(/will retry/.test(await saveText(p)), 'R2 503: the page shows a retry message', await saveText(p));
      check(puts >= 2 && puts <= 6, 'R2 503: retries back off (not a request storm): ' + puts + ' PUTs in 9 s');
      o.overrides.length = 0;
      check(await until(async () => /All answers saved/.test(await saveText(p)), 25000), 'R2 recovery: saved after the outage ends');
      check(Object.values((await attemptRow(id)).a).includes('during an outage'), 'R2 recovery: nothing lost');
      await o.ctx.close();
    }

    // ================================================================ R3 login session expires mid-exam (401), student signs in again elsewhere
    {
      const o = await startExam(browser, s3); const p = o.page; const id = (await stateOf(s3.token)).openAttemptId as string;
      o.overrides.push({ re: /\/answers$/, status: 401, body: { error: 'Unauthorized' } });
      await p.fill('#cxAnswer', 'typed after my session expired'); await sleep(2600);
      check(/session expired/i.test(await saveText(p)) && /new (browser )?tab/i.test(await saveText(p)), 'R3 401: a clear "session expired - sign in again in a new tab" message (not a silent retry loop)', await saveText(p));
      check((await p.inputValue('#cxAnswer')) === 'typed after my session expired' && !(await exists(p, '#cxResult')), 'R3 401: the page does not wipe the exam or the typed answer');
      o.overrides.length = 0;
      check(await until(async () => /All answers saved/.test(await saveText(p)), 25000), 'R3 after re-login: the kept answer is saved automatically');
      check(Object.values((await attemptRow(id)).a).includes('typed after my session expired'), 'R3 after re-login: the server has it');
      await o.ctx.close();
    }

    // ================================================================ R4 Submit while offline: the dialog must not freeze
    {
      const o = await startExam(browser, s4); const p = o.page; const id = (await stateOf(s4.token)).openAttemptId as string;
      await p.fill('#cxAnswer', FULL_ANSWER); await sleep(2000);
      o.overrides.push({ re: /\/submit$/, status: 0, body: {}, abort: true });
      await click(p, '#cxSubmitBtn'); await waitFor(p, '#cxSubmitYes'); await click(p, '#cxSubmitYes'); await sleep(1200);
      check(await exists(p, '#cxSubmitModal') && /Could not reach the server/.test(await text(p, '#cxSubmitMsg')), 'R4 submit offline: the dialog stays open with a clear message', await text(p, '#cxSubmitMsg'));
      check(await p.evaluate(() => !(document.getElementById('cxSubmitYes') as any).disabled && !(document.getElementById('cxSubmitNo') as any).disabled), 'R4 submit offline: both buttons work again (nothing is frozen)');
      check((await attemptRow(id)).status === 'in_progress', 'R4 submit offline: the attempt is still in progress on the server');
      o.overrides.length = 0; await click(p, '#cxSubmitYes'); await waitFor(p, '#cxGrading');
      check((await attemptRow(id)).status !== 'in_progress', 'R4 retry: submitting after reconnecting works');
      await o.ctx.close();
    }

    // ================================================================ R5 Submit must not go ahead over answers that could not be saved
    {
      const o = await startExam(browser, s5); const p = o.page; const id = (await stateOf(s5.token)).openAttemptId as string;
      o.overrides.push({ re: /\/answers$/, status: 0, body: {}, abort: true });
      await p.fill('#cxAnswer', 'only in the browser'); await sleep(300);
      await click(p, '#cxSubmitBtn'); await waitFor(p, '#cxSubmitYes'); await click(p, '#cxSubmitYes'); await sleep(6500);
      check(/could not be saved/.test(await text(p, '#cxSubmitMsg')), 'R5 unsaved answers: submit is refused with an explanation', await text(p, '#cxSubmitMsg'));
      check((await attemptRow(id)).status === 'in_progress', 'R5 unsaved answers: the exam was NOT submitted without the student\'s latest work');
      o.overrides.length = 0; await o.ctx.close();
    }

    // ================================================================ R6 the deadline passes while the student is idle
    {
      const o = await startExam(browser, s6); const p = o.page; const id = (await stateOf(s6.token)).openAttemptId as string;
      await p.fill('#cxAnswer', FULL_ANSWER); await sleep(2000);
      await prisma.$executeRawUnsafe(`UPDATE "CourseExamAttempt" SET "startedAt" = now() AT TIME ZONE 'UTC' - interval '31 minutes', "deadlineAt" = now() AT TIME ZONE 'UTC' - interval '5 seconds' WHERE id=$1`, id);
      await p.fill('#cxAnswer', FULL_ANSWER + ' extra'); await sleep(2800);
      await waitFor(p, '#cxGrading', 8000);
      const row = await attemptRow(id);
      check(row.status === 'grading' && Object.values(row.a).includes(FULL_ANSWER), 'R6 deadline: the server closed the attempt with the answers saved before the deadline; the page moved to grading');
      await o.ctx.close();
    }

    // ================================================================ R7 / R8 wrong client clock
    {
      const u = await mkUser('Stu7'); await unlock(u.id);
      const o = await startExam(browser, u, { skewMs: 3 * 3600_000 }); const p = o.page; const id = (await stateOf(u.token)).openAttemptId as string;
      check(/^(29|30):\d\d$/.test(await text(p, '#cxTimer')), 'R7 clock +3 h: the timer still shows the SERVER time left (about 30:00)', await text(p, '#cxTimer'));
      // R8 the clock jumps forward 40 minutes (sleep / manual change): the page must ask the server, not submit by itself
      await p.evaluate(() => { const real = (Date as any).now; (Date as any).now = () => real() + 40 * 60000; });
      await sleep(2500);
      check(!(await exists(p, '#cxGrading')) && (await attemptRow(id)).status === 'in_progress', 'R8 clock jump: the exam was NOT submitted early; the server still has time');
      check(/^(2\d|30):\d\d$/.test(await text(p, '#cxTimer')), 'R8 clock jump: the timer re-synchronised with the server', await text(p, '#cxTimer'));
      await o.ctx.close();
    }

    // ================================================================ R9 the same exam open in two tabs (conflict)
    {
      const u = await mkUser('Stu8'); await unlock(u.id);
      const o = await startExam(browser, u); const p = o.page; const st = await stateOf(u.token); const id = st.openAttemptId as string;
      const view = (await api('GET', `/final-exam-attempts/${id}`, u.token)).json; const other = view.questions[1].versionId;
      const w = await api('PUT', `/final-exam-attempts/${id}/answers`, u.token, { answers: { [other]: 'written in the other tab' }, rev: view.rev });
      check(w.status === 200, 'R9 setup: another tab saved an answer first');
      await p.fill('#cxAnswer', 'written in this tab'); await sleep(4200);
      const row = await attemptRow(id); const vals = Object.values(row.a);
      check(vals.includes('written in this tab') && vals.includes('written in the other tab'), 'R9 two tabs: the conflict re-syncs and BOTH tabs\' answers are kept on the server');
      check(/All answers saved/.test(await saveText(p)), 'R9 two tabs: the page ends in the saved state');
      await o.ctx.close();
    }

    // ================================================================ R10 slow server: one save in flight at a time
    {
      const u = await mkUser('Stu9'); await unlock(u.id);
      const o = await startExam(browser, u); const p = o.page; const id = (await stateOf(u.token)).openAttemptId as string;
      slowMs = 2500; inflight = 0; maxInflight = 0;
      for (let i = 0; i < 6; i++) { await p.fill('#cxAnswer', 'keystroke burst ' + i); await sleep(1400); }
      slowMs = 0;
      check(maxInflight <= 1, 'R10 slow server: never more than one save request at a time (max in flight = ' + maxInflight + ')');
      check(await until(async () => /All answers saved/.test(await saveText(p)), 20000), 'R10 slow server: it settles to "All answers saved"');
      check(Object.values((await attemptRow(id)).a).includes('keystroke burst 5'), 'R10 slow server: the final text is on the server');
      await o.ctx.close();
    }

    // ================================================================ R11 page reload during grading and a flaky status poll
    {
      const u = await mkUser('Stu10'); await unlock(u.id);
      const o = await startExam(browser, u); const p = o.page; const id = (await stateOf(u.token)).openAttemptId as string;
      await p.fill('#cxAnswer', FULL_ANSWER); await sleep(2000);
      o.overrides.push({ re: /\/status$/, status: 0, body: {}, abort: true });
      await click(p, '#cxSubmitBtn'); await waitFor(p, '#cxSubmitYes'); await click(p, '#cxSubmitYes'); await waitFor(p, '#cxGrading'); await sleep(800);
      check(/Connection lost/.test(await text(p, '#cxGradingLine')), 'R11 status offline: the grading page says the connection was lost and keeps going', await text(p, '#cxGradingLine'));
      o.overrides.length = 0; o.overrides.push({ re: /\/status$/, status: 200, body: { status: 'grading', total: 2, graded: 0, waitingForReview: 0, pending: 2, etaMinutes: null, dailyLimitReached: true, resumesAt: '2026-11-26T00:00:00.000Z', provisional: true } });
      await sleep(4800);
      check(/capacity has been used up/.test(await text(p, '#cxGradingLine')) && /instructor/.test(await text(p, '#cxGradingLine')), 'R11 daily limit: when the daily grading budget is used up the student is told their answers are queued, not that grading is stuck', await text(p, '#cxGradingLine'));
      o.overrides.length = 0;
      rt.setGradingProviderForTests(rubricAwareProvider());
      check(await tickUntil(async () => await exists(p, '#cxResult'), 30000), 'R11 reconnect: the page reaches the result by itself');
      await p.reload(); await p.waitForLoadState('domcontentloaded');
      await p.evaluate((t) => { (window as any).getAuthToken = () => t; ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined; }, u.token);
      await showHub(p, 'dsa', dsa.id);
      check(['Passed', 'No attempts left', 'Locked', 'Available', 'Grading'].includes(await text(p, '#cxBadge')) && !(await exists(p, '#cxQuestion')), 'R11 reload after submission: the card shows the current state and no exam is re-opened', await text(p, '#cxBadge'));
      await o.ctx.close();
    }

    // ================================================================ R12 reload during grading (not yet finished) resumes the progress view
    {
      const u = await mkUser('Stu11'); await unlock(u.id);
      const o = await startExam(browser, u); const p = o.page;
      await p.fill('#cxAnswer', FULL_ANSWER); await sleep(2000);
      rt.setGradingProviderForTests(rubricAwareProvider({ confidence: 0.2 }));      // answers will wait for human review, so grading stays open
      await click(p, '#cxSubmitBtn'); await waitFor(p, '#cxSubmitYes'); await click(p, '#cxSubmitYes'); await waitFor(p, '#cxGrading');
      await p.reload(); await p.waitForLoadState('domcontentloaded');
      await p.evaluate((t) => { (window as any).getAuthToken = () => t; ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined; }, u.token);
      await showHub(p, 'dsa', dsa.id);
      check((await text(p, '#cxBadge')) === 'Grading', 'R12 reload while grading: the card shows Grading', await text(p, '#cxBadge'));
      const btn = await p.evaluate(() => { const b = Array.from(document.querySelectorAll('#cxCard button')).find((x: any) => /grading|progress|result/i.test(x.textContent)) as any; if (b) { b.click(); return b.textContent; } return ''; });
      check(!!btn, 'R12 reload while grading: there is a button to return to the grading progress', btn);
      await sleep(800); check(await exists(p, '#cxGrading'), 'R12 reload while grading: the progress view opens');
      rt.setGradingProviderForTests(rubricAwareProvider());
      await o.ctx.close();
    }

    check(pageErrors.length === 0, 'no uncaught page errors during the resilience run', pageErrors.slice(0, 3).join(' | '));
  } finally { await browser.close(); server.close(); await prisma.$disconnect(); }
  console.log(`\n${passed} passed, ${failed} failed (client resilience: offline, 5xx, 401, clock skew/jump, two tabs, slow server, reload; real Chromium + real app + minova_test)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.log('FAIL: crash ' + (e.stack || e)); process.exit(1); });
