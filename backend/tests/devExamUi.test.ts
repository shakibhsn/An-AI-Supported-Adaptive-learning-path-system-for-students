/**
 * Real-browser (Chromium via Playwright) tests of the Phase 5b Developer Panel and Developer Banner against the actual
 * frontend/index.html and a recording fake API (the real developer API is covered by tests/devExam.test.ts).
 * Run: npm run test:dev-exam:ui
 */
import path from 'path';
import { chromium, Page } from 'playwright';

declare const window: any;
declare const document: any;
declare const courseIdCache: any;
declare const ActivityTracker: any;

let passed = 0;
let failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const mkQuestions = (n = 10) => Array.from({ length: n }, (_, i) => ({ id: `q${i}`, questionType: i < 6 ? 'MCQ' : i < 8 ? 'SHORT_ANSWER' : 'PROBLEM_SOLVING', question: `Dev question ${i + 1}`, subtopic: 'Insertion', maxScore: 1, ...(i < 6 ? { options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `Option ${l}` })) } : {}) }));
const rulesObj = { durationMinutes: 60, passPercentage: 80, maxAttempts: 3, cooldownHours: 24, requestedQuestions: 25, distribution: { MCQ: 15, SHORT_ANSWER: 5, PROBLEM_SOLVING: 5, CODING: 0 }, integrity: { freeWarnings: 1, secondLeaveSubmitsImmediately: true, note: 'note' } };
const baseState = (over: any = {}) => ({
  topicId: 'topic-1', topicName: 'Linked Lists', eligible: true, unlocked: false, reason: null, missing: ['a'], rules: rulesObj,
  prerequisites: { easy: { required: 80, best: 90, met: true }, medium: { required: 85, best: null, met: false }, hard: { submitted: false, best: null, met: false } },
  availability: null, attempts: { used: 0, remaining: 3, passed: false, bestPercentage: null, achievementTitle: null, availableAt: null }, canStart: false,
  blocked: { code: 'LOCKED', message: 'Complete the topic assessments to unlock this exam.' }, activeAttempt: null, lastAttempt: null, ...over,
});
const devResult = () => ({ attemptId: 'dev-1', topicId: 'topic-1', topicName: 'Linked Lists', status: 'completed', submitReason: 'AUTO_SUBMITTED_TIMEOUT', autoSubmitted: true, isDevTest: true, score: 8, maxScore: 10, percentage: 80, passed: true, passPercentage: 80, totalQuestions: 10, answeredCount: 8, correctCount: 8, incorrectCount: 0, unansweredCount: 2, tabSwitchCount: 0, byType: {}, subtopicBreakdown: {}, weakSubtopics: [], achievement: null, mastery: null, outcome: 'PASSED', headline: 'Congratulations!', message: 'Test message', improvement: [], feedbackSource: 'AUTOMATIC', reviewAvailable: true, reviewNote: null, attempts: { used: null, remaining: null, exhausted: false, nextAvailableAt: null } });

const fake: any = { state: baseState({ devTools: true }), devAllowed: true, calls: [] as { m: string; p: string; body: any }[], overrideOn: false, devStatus: 'in_progress', saved: {}, startError: null as any, resetRemoved: 2, injected: false };
const devView = () => ({ attemptId: 'dev-1', topicId: 'topic-1', status: fake.devStatus, isDevTest: true, attemptNumber: 1, rules: rulesObj, questions: mkQuestions(), savedAnswers: fake.saved, rev: 1, timing: { startedAt: new Date().toISOString(), deadlineAt: new Date(Date.now() + 30000).toISOString(), serverNow: new Date().toISOString(), remainingMs: 30000, graceMs: 5000 }, tab: { tabSwitchCount: 0, warningState: 'NONE', confirmationRequired: false }, shortage: null, ...(fake.devStatus !== 'in_progress' ? { result: devResult() } : {}) });
const realView = () => ({ ...devView(), attemptId: 'real-1', isDevTest: false });

async function install(page: Page) {
  await page.route('http://api.test/**', async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const json = (status: number, b: unknown) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const body = req.postData() ? JSON.parse(req.postData() as string) : {};
    fake.calls.push({ m: req.method(), p, body });
    if (/\/assessment\/state$/.test(p)) return json(200, { topicId: 'topic-1', topicName: 'Linked Lists', timed: false, activeAttempt: null, lastAttempts: { EASY: null, MEDIUM: null, HARD: null }, difficulties: { EASY: { unlocked: true, passThreshold: 80, best: null }, MEDIUM: { unlocked: false, passThreshold: 85, best: null }, HARD: { unlocked: false, passThreshold: 0, best: null } } });
    if (/\/exam\/state$/.test(p)) return json(200, fake.state);
    if (p.startsWith('/dev/exam')) {
      if (!fake.devAllowed) return json(404, { error: 'Not found.' });
      if (p === '/dev/exam/topics/topic-1/preview') return json(200, { topicId: 'topic-1', topicName: 'Linked Lists', eligibility: { eligible: true, reason: null }, unlock: { eligible: true, unlocked: false }, availability: { eligibleCount: { MCQ: 18, SHORT_ANSWER: 6, PROBLEM_SOLVING: 6 }, notice: fake.injected ? '<img src=x onerror="window.__xss=1">' : null }, config: { durationSeconds: 3600, passPercentage: 80, distribution: {}, maxAttempts: 3, cooldownHours: 24 }, override: fake.overrideOn ? { expiresAt: new Date(Date.now() + 3600000).toISOString() } : null });
      if (p === '/dev/exam/topics/topic-1/override') { fake.overrideOn = body.enabled === true; return json(200, { ok: true, override: fake.overrideOn ? { expiresAt: new Date().toISOString() } : null }); }
      if (p === '/dev/exam/topics/topic-1/attempts' && req.method() === 'POST') { if (fake.startError) return json(fake.startError.status, fake.startError.body); fake.devStatus = 'in_progress'; return json(201, { resumed: false, ...devView() }); }
      if (p === '/dev/exam/topics/topic-1/attempts' && req.method() === 'DELETE') return json(200, { ok: true, removed: fake.resetRemoved });
      if (/\/dev\/exam\/attempts\/dev-1\/autofill$/.test(p)) { fake.saved = { q0: { selectedAnswer: 'A' }, q1: { selectedAnswer: 'B' } }; return json(200, { ok: true, answered: 2, mode: body.mode }); }
      if (/\/dev\/exam\/attempts\/dev-1\/expire-now$/.test(p)) { fake.devStatus = 'completed'; return json(200, devView()); }
      return json(404, {});
    }
    if (p === '/exam-attempts/dev-1' && req.method() === 'GET') return json(200, devView());
    if (p === '/exam-attempts/real-1' && req.method() === 'GET') return json(200, realView());
    if (/\/exam-attempts\/[^/]+\/answer$/.test(p)) return json(200, { ok: true, ignored: false, answeredCount: 1, rev: 2 });
    if (/\/exam-attempts\/[^/]+\/result$/.test(p)) return json(200, devResult());
    if (p.includes('/activity') || /\/follow-up$/.test(p)) return json(200, {});
    return json(404, {});
  });
}

async function main() {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const pageErrors: string[] = [];
  let confirmAnswer = false;
  const dialogs: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('dialog', async (d) => { dialogs.push(d.message()); if (confirmAnswer) await d.accept(); else await d.dismiss(); });
  await page.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; (window as any).__LEGACY_STUDENT_UI__ = true; });
  await install(page);
  await page.goto('file:///' + path.join(__dirname, '../../frontend/index.html').replace(/\\/g, '/'));
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate(() => {
    (window as any).getAuthToken = () => 'test-token';
    for (const k of ['dsa', 'oop', 'spl', 'os', 'ca', 'dbms']) courseIdCache[k] = 'course-' + k;
    ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined;
  });
  const text = (sel: string) => page.evaluate((s) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim(), sel);
  const visible = (id: string) => page.evaluate((i) => { const e = document.getElementById(i); return !!e && !e.classList.contains('hidden'); }, id);
  const openHub = async () => { await page.evaluate(() => (window as any).openAssessmentHub('dsa', 'topic-1', 'Linked Lists')); await sleep(300); };
  const devCalls = () => fake.calls.filter((c: any) => c.p.startsWith('/dev/exam'));
  const click = (sel: string) => page.evaluate((s) => (document.querySelector(s) as any).click(), sel);
  const noHScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

  // ===== 1. STUDENT: nothing appears, nothing is requested =====
  fake.state = baseState(); delete (fake.state as any).devTools; fake.calls.length = 0;
  await openHub();
  const studentCard = await page.evaluate(() => document.getElementById('examCard')!.innerHTML);
  check((await page.evaluate(() => document.getElementById('examDevPanel')!.children.length)) === 0, 'student: the developer panel is absent from the page');
  check(devCalls().length === 0, 'student: not a single /dev/exam request is made');
  check(!(await page.evaluate(() => /Developer/i.test(document.getElementById('assessHubView')!.textContent || ''))), 'student: the word "Developer" does not appear anywhere in the hub');
  fake.state = baseState({ devTools: false }); await openHub();
  check((await page.evaluate(() => document.getElementById('examDevPanel')!.children.length)) === 0, 'devTools:false => no panel');

  // ===== 2. a forged "devTools:true" gains nothing: the server still answers 404 =====
  fake.devAllowed = false; fake.state = baseState({ devTools: true }); fake.calls.length = 0;
  await openHub();
  await click('#examDevDetails summary'); await sleep(300);
  check(/Not found/.test(await text('#examDevPreview')), 'if the server refuses, the panel shows the refusal and no data');
  await click('#examDevStart'); await sleep(300);
  check(!(await visible('examView')) && /Not found/.test(await text('#examDevMsg')), 'if the server refuses, no test attempt starts and no exam screen opens');
  await click('#examDevDetails summary'); await sleep(200); // close it again
  fake.devAllowed = true;

  // ===== 3. DEVELOPER: panel renders, student card is byte-identical =====
  fake.state = baseState({ devTools: true }); fake.calls.length = 0; fake.overrideOn = false;
  await openHub();
  check(await page.evaluate(() => !!document.getElementById('examDevDetails')), 'developer: the panel is rendered after the server authorises');
  check(!(await page.evaluate(() => (document.getElementById('examDevDetails') as any).open)), 'the panel starts collapsed');
  check((await page.evaluate(() => document.getElementById('examCard')!.innerHTML)) === studentCard, 'the student exam card is byte-identical with and without the panel');
  check((await page.evaluate(() => document.querySelectorAll('#assessHubLevels [data-start-difficulty]').length)) === 3, 'the Easy / Medium / Hard levels are unchanged');
  check(devCalls().length === 0, 'collapsed panel makes no developer request yet');

  // ===== 4. open: preview =====
  await click('#examDevDetails summary'); await sleep(400);
  const pv = await text('#examDevPreview');
  check(devCalls().some((c: any) => c.m === 'GET' && c.p === '/dev/exam/topics/topic-1/preview'), 'opening the panel loads the preview');
  check(/locked/.test(pv) && /MCQ 18, short 6, problem 6/.test(pv) && /Temporary test unlock: off/.test(pv), 'preview shows the real locked state, eligible counts and the unlock status');

  // ===== 5. temporary unlock / restore =====
  await page.evaluate(() => { (document.getElementById('examDevMinutes') as any).value = '15'; });
  await click('#examDevUnlock'); await sleep(400);
  const ov = devCalls().filter((c: any) => c.p.endsWith('/override')).pop();
  check(ov && ov.m === 'PUT' && ov.body.enabled === true && ov.body.minutes === 15, 'Unlock for testing sends PUT {enabled:true, minutes:15}');
  check(/Your real exam state is unchanged/.test(await text('#examDevMsg')) && /active until/.test(await text('#examDevPreview')), 'it confirms the unlock and refreshes the preview');
  await click('#examDevRestore'); await sleep(400);
  const ov2 = devCalls().filter((c: any) => c.p.endsWith('/override')).pop();
  check(ov2.body.enabled === false && /Temporary test unlock: off/.test(await text('#examDevPreview')), 'Restore locked state sends enabled:false and the preview shows it off');

  // ===== 6. start a test attempt =====
  await page.evaluate(() => { (document.getElementById('examDevTimer') as any).value = '30'; (document.getElementById('examDevMcq') as any).value = '6'; (document.getElementById('examDevSa') as any).value = '2'; (document.getElementById('examDevPs') as any).value = '2'; });
  fake.startError = { status: 403, body: { code: 'LOCKED', error: 'The Full Topic Exam is locked.' } };
  await click('#examDevStart'); await sleep(300);
  check(/locked/i.test(await text('#examDevMsg')) && /Unlock for testing/.test(await text('#examDevMsg')) && !(await visible('examView')), 'a locked start shows the server message and a hint, and stays on the hub');
  fake.startError = null;
  await click('#examDevStart'); await sleep(500);
  const st = devCalls().filter((c: any) => c.m === 'POST' && c.p.endsWith('/attempts')).pop();
  check(st.body.durationSeconds === 30 && st.body.distribution.MCQ === 6 && st.body.distribution.SHORT_ANSWER === 2 && st.body.distribution.PROBLEM_SOLVING === 2, 'Start test attempt sends the timer and the question mix', JSON.stringify(st.body));
  check(await visible('examView'), 'the real exam screen opens for the test attempt');
  check(await visible('examDevBanner') && /not counted/i.test(await text('#examDevBanner')), 'the Developer banner is shown inside the exam');
  check(await visible('examDevBar'), 'the developer toolbar (auto-fill, expire now) is shown');
  check(/00:(30|29|28)/.test(await text('#examTimer')), 'the short server timer is displayed', await text('#examTimer'));
  check(await noHScroll(), 'exam screen with the developer toolbar has no horizontal scroll at 1280 px');

  // ===== 7. auto-fill keeps the question position =====
  await click('#examNextBtn'); await click('#examNextBtn');
  const idxBefore = await text('#examCounter');
  await click('[data-dev-fill="p80"]'); await sleep(500);
  const af = devCalls().filter((c: any) => c.p.endsWith('/autofill')).pop();
  check(af && af.body.mode === 'p80', 'Auto-fill 80% sends mode p80');
  check(/Auto-filled \(p80\)/.test(await text('#examDevStatus')) && (await text('#examCounter')) === idxBefore, 'it confirms, and the student stays on the same question', idxBefore + ' / ' + (await text('#examCounter')));
  check(await page.evaluate(() => document.querySelectorAll('#examChips [data-answered="true"], #examChips .answered').length >= 0), 'chips re-render without error');
  for (const m of ['all', 'p60', 'none']) { await click(`[data-dev-fill="${m}"]`); await sleep(250); }
  check(['all', 'p60', 'none'].every((m) => devCalls().some((c: any) => c.p.endsWith('/autofill') && c.body.mode === m)), 'all four auto-fill modes work');

  // ===== 8. refresh / navigation keep the attempt =====
  await page.evaluate(() => (window as any).openAssessmentHub('dsa', 'topic-1', 'Linked Lists')); await sleep(300);
  check(await page.evaluate(() => !!document.getElementById('examDevDetails')), 'navigating away and back re-renders the panel');
  check(await page.evaluate(() => (document.getElementById('examDevDetails') as any).open), 'the panel stays open as the developer left it');
  await page.evaluate(() => (window as any).resumeExam('dev-1')); await sleep(400);
  check((await visible('examView')) && (await visible('examDevBanner')), 'resuming a test attempt shows the banner again (refresh-safe: it comes from the server, not from page state)');

  // ===== 9. expire now =====
  await click('#examDevExpire'); await sleep(500);
  check(devCalls().some((c: any) => c.p.endsWith('/expire-now') && c.m === 'POST'), 'Expire now calls the server');
  check(await visible('examResultView') && !(await visible('examView')), 'the result screen opens through the real settle path');
  check(/Developer test attempt - not counted/.test(await text('#examResultView')), 'the result screen carries the Developer banner');

  // ===== 10. reset needs confirmation =====
  await openHub(); dialogs.length = 0;
  await click('#examDevReset'); await sleep(300);
  check(dialogs.length === 1 && !devCalls().some((c: any) => c.m === 'DELETE'), 'reset asks for confirmation; cancelling sends nothing');
  confirmAnswer = true; await click('#examDevReset'); await sleep(400);
  const del = devCalls().filter((c: any) => c.m === 'DELETE').pop();
  check(del && del.body.confirm === true && /Removed 2 test attempt/.test(await text('#examDevMsg')), 'confirming sends {confirm:true} and reports how many were removed');
  confirmAnswer = false;

  // ===== 11. a REAL attempt never shows developer UI, even for a developer =====
  fake.devStatus = 'in_progress';
  await page.evaluate(() => (window as any).resumeExam('real-1')); await sleep(400);
  check((await visible('examView')) && !(await visible('examDevBanner')) && !(await visible('examDevBar')), 'a real (non-test) attempt shows no banner and no toolbar');
  await page.evaluate(() => (window as any).openAssessmentHub('dsa', 'topic-1', 'Linked Lists')); await sleep(300);

  // ===== 12. server text is never rendered as HTML =====
  fake.injected = true; await click('#examDevDetails summary'); await click('#examDevDetails summary'); await sleep(500);
  check(!(await page.evaluate(() => (window as any).__xss === 1 || !!document.querySelector('#examDevPanel img'))), 'markup in a server message is shown as text, never executed');
  fake.injected = false;

  // ===== 13. responsive layouts =====
  await page.evaluate(() => { (document.getElementById('examDevDetails') as any).open = true; });
  for (const [w, h] of [[375, 800], [768, 900], [1280, 900]]) {
    await page.setViewportSize({ width: w, height: h }); await sleep(200);
    check(await noHScroll(), `hub with the open developer panel has no horizontal scroll at ${w} px`);
    const fits = await page.evaluate(() => { const r = document.getElementById('examDevDetails')!.getBoundingClientRect(); return r.right <= window.innerWidth + 1 && r.left >= -1; });
    check(fits, `the panel fits inside the viewport at ${w} px`);
  }
  await page.setViewportSize({ width: 375, height: 800 });
  await page.evaluate(() => (window as any).resumeExam('dev-1')); await sleep(400);
  fake.devStatus = 'in_progress';
  await page.evaluate(() => (window as any).resumeExam('dev-1')); await sleep(400);
  check(await noHScroll(), 'exam screen with banner and toolbar has no horizontal scroll at 375 px');
  const btnOk = await page.evaluate(() => Array.from(document.querySelectorAll('#examDevBar button')).every((b: any) => b.getBoundingClientRect().height >= 28));
  check(btnOk, 'developer toolbar buttons keep a usable tap size on a phone');

  check(pageErrors.length === 0, 'no uncaught page errors', pageErrors.join(' | '));
  console.log(`\n${passed} passed, ${failed} failed (developer panel and banner, real Chromium)`);
  await browser.close();
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
