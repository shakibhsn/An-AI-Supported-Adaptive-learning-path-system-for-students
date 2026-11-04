/**
 * Real-browser (Chromium via Playwright) tests of the timed-assessment UI, run against the actual
 * frontend/index.html. The API is replaced by a small STATEFUL fake that follows the backend contract
 * (the real backend is covered by tests/timedAssessment.test.ts). Time is Playwright's fake clock, so a
 * 15-minute deadline and the 10-second hidden rule run instantly and exactly.
 *
 * Run: npm run test:timed:ui
 */

import path from 'path';
import { chromium, Page } from 'playwright';

declare const window: any;
declare const document: any;
declare const courseIdCache: any;
declare const ActivityTracker: any;

let passed = 0;
let failed = 0;
function check(cond: boolean, label: string, extra = '') {
  if (cond) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); }
}
const realSleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const T0 = new Date('2026-11-05T09:00:00.000Z').getTime();

// ------------------------------------------------------------------ fake backend (stateful) ----------------
interface Att { id: string; difficulty: string; deadline: number; saved: Record<string, any>; hiddenSince: number | null; ended: any | null; status: string; tabCount: number; warning: string; shown: boolean; seen: string[] }
const srv = {
  now: T0 + 1000,
  timedEnabled: true,
  offline: false,
  provisional: false,
  failHidden: false,
  finishCount: 0,
  timerUnavailable: false,
  attempt: null as Att | null,
  calls: { start: [] as any[], answer: [] as any[], visibility: [] as any[], submit: [] as any[], tabWarning: [] as any[], activity: 0 },
};
const QUESTIONS = Array.from({ length: 10 }, (_, i) => i < 6
  ? { id: `q${i}`, questionType: 'MCQ', question: `MCQ ${i}`, subtopic: 'Sub', options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `opt ${l}` })), maxScore: 1 }
  : { id: `q${i}`, questionType: i < 8 ? 'SHORT_ANSWER' : 'PROBLEM_SOLVING', question: `Written ${i}`, subtopic: 'Sub', maxScore: 1 });

function resetServer() {
  srv.timedEnabled = true; srv.offline = false; srv.provisional = false; srv.failHidden = false; srv.finishCount = 0; srv.timerUnavailable = false; srv.attempt = null;
  srv.calls = { start: [], answer: [], visibility: [], submit: [], tabWarning: [], activity: 0 };
}
const timingOf = (a: Att) => ({ deadlineAt: new Date(a.deadline).toISOString(), serverNow: new Date(srv.now).toISOString(), remainingMs: Math.max(0, a.deadline - srv.now), timeLimitSeconds: 900, deadlineSource: 'NEW' });
const tabOf = (a: Att) => ({ tabSwitchCount: a.tabCount, warningState: a.warning, warningShownAt: a.shown ? 'x' : null, warningAnsweredAt: null });
const TIMER_MSG = 'The timed assessment is temporarily unavailable, so it could not be started. Nothing has been changed and your progress is safe. Please try again later or tell your instructor.';
const RULES = { questionCount: 10, timeLimitMinutes: { EASY: 15, MEDIUM: 20, HARD: 30 }, autoSubmitOnTimeout: true, tabSwitch: { freeWarnings: 1, secondLeaveSubmitsImmediately: true }, detectionNote: 'Tab and window switching is detected by your browser reporting that this page is hidden.' };

function finish(a: Att, reason: string) {
  srv.finishCount++;
  const sub = (d: Att) => d.saved;
  const answered = Object.keys(sub(a)).length;
  const correct = Object.values(sub(a)).filter((x: any) => x.selectedAnswer === 'A').length;
  const auto = reason !== 'MANUAL';
  if (auto && reason !== 'AUTO_SUBMITTED_TIMEOUT' && answered === 0) {
    const empty = { attemptId: a.id, topicId: 'topic-1', topicName: 'Linked Lists', difficulty: a.difficulty, status: 'expired', score: null, maxScore: 10, percentage: null, passed: null, passThreshold: 80, subtopicBreakdown: {}, weakSubtopics: [], results: {}, masteryChanged: false, submitReason: 'EXPIRED_EMPTY', resultFlag: 'AUTO_SUBMITTED', autoSubmitted: true, studentChoseSubmit: reason === 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED', answeredCount: 0, correctCount: 0, incorrectCount: 0, unansweredCount: 10, attemptedAccuracy: null, tabSwitchCount: a.tabCount, warningState: a.warning, notice: 'No answers were saved before the assessment ended, so it was not scored and did not affect your progress.' };
    a.ended = empty; a.status = 'expired';
    return empty;
  }
  const payload = {
    attemptId: a.id, topicId: 'topic-1', topicName: 'Linked Lists', difficulty: a.difficulty, status: 'completed',
    score: correct, maxScore: 10, percentage: correct * 10, passThreshold: 80, passed: correct * 10 >= 80, unlockedNextDifficulty: null,
    subtopicBreakdown: {}, weakSubtopics: [], results: {}, masteryChanged: true, submitReason: reason, resultFlag: auto ? 'AUTO_SUBMITTED' : null,
    autoSubmitted: auto, provisional: srv.provisional, answeredCount: answered, correctCount: correct, incorrectCount: answered - correct,
    unansweredCount: 10 - answered, attemptedAccuracy: answered ? Math.round((correct / answered) * 1000) / 10 : null, learningPath: null,
    tabSwitchCount: a.tabCount, warningState: a.warning, studentChoseSubmit: reason === 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED',
  };
  a.ended = payload; a.status = 'completed';
  return payload;
}

async function install(page: Page) {
  await page.route('http://api.test/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname.replace(/^\/api/, '');
    const method = req.method();
    const body = req.postData() ? JSON.parse(req.postData() as string) : {};
    const json = (status: number, b: unknown) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p.startsWith('/activity') || p.includes('/activity')) { srv.calls.activity++; return json(200, {}); }
    const a = srv.attempt;

    if (/\/assessment\/state$/.test(p)) {
      return json(200, {
        topicId: 'topic-1', topicName: 'Linked Lists',
        difficulties: { EASY: { unlocked: true, bestPercentage: null, passThreshold: 80 }, MEDIUM: { unlocked: false, bestPercentage: null, passThreshold: 85 }, HARD: { unlocked: false, bestPercentage: null, passThreshold: null } },
        activeAttempt: a && a.status === 'in_progress' ? { id: a.id, difficulty: a.difficulty, startedAt: 'x', ...(srv.timedEnabled ? { timing: timingOf(a), tabSwitch: tabOf(a) } : {}) } : null,
        timed: srv.timedEnabled && !srv.timerUnavailable, ...(srv.timerUnavailable ? { timerUnavailable: true, timerUnavailableMessage: TIMER_MSG } : {}), ...(srv.timedEnabled && !srv.timerUnavailable ? { rules: RULES } : {}),
      });
    }
    if (/\/assessment\/start$/.test(p)) {
      srv.calls.start.push(body);
      if (srv.offline) return route.abort('failed');
      if (srv.timerUnavailable) return json(503, { code: 'TIMER_UNAVAILABLE', error: TIMER_MSG });
      if (a && a.status === 'in_progress') {
        if (a.warning === 'PENDING') a.shown = true; // a resume presents the pending question
        return json(200, { attemptId: a.id, topicId: 'topic-1', topicName: 'Linked Lists', difficulty: a.difficulty, resumed: true, questions: QUESTIONS, timed: true, timing: timingOf(a), tabSwitch: tabOf(a), savedAnswers: a.saved, legacyTimerStarted: false, rules: RULES });
      }
      if (srv.timedEnabled && body.acknowledgedRules !== true) return json(400, { code: 'RULES_NOT_ACKNOWLEDGED', error: 'Please review and confirm the assessment rules before starting.', rules: RULES });
      srv.attempt = { id: 'att-' + (srv.calls.start.length), difficulty: body.difficulty, deadline: srv.now + 900_000, saved: {}, hiddenSince: null, ended: null, status: 'in_progress', tabCount: 0, warning: 'NONE', shown: false, seen: [] };
      const n = srv.attempt;
      return json(200, srv.timedEnabled
        ? { attemptId: n.id, topicId: 'topic-1', topicName: 'Linked Lists', difficulty: n.difficulty, resumed: false, questions: QUESTIONS, timed: true, timing: timingOf(n), tabSwitch: tabOf(n), savedAnswers: {}, legacyTimerStarted: false, rules: RULES }
        : { attemptId: n.id, topicId: 'topic-1', topicName: 'Linked Lists', difficulty: n.difficulty, resumed: false, questions: QUESTIONS, timed: false });
    }
    const m = p.match(/\/assessment-attempts\/([^/]+)(\/(answer|visibility|submit|tab-warning))?$/);
    if (m) {
      const kind = m[3] || 'get';
      if (kind === 'answer') {
        srv.calls.answer.push(body);
        if (srv.offline) return route.abort('failed');
        if (!a || a.status !== 'in_progress') return json(409, { code: 'ATTEMPT_CLOSED', error: 'ended' });
        if (a.warning === 'PENDING' && a.shown) return json(409, { code: 'CONFIRMATION_REQUIRED', error: 'Please answer the question about continuing the exam first.' });
        if (srv.now > a.deadline) return json(409, { code: 'DEADLINE_PASSED', error: 'late' });
        const v = body.selectedAnswer !== undefined ? (body.selectedAnswer ? { selectedAnswer: body.selectedAnswer } : null) : (body.answerText ? { answerText: body.answerText } : null);
        if (v) a.saved[body.questionId] = v; else delete a.saved[body.questionId];
        return json(200, { saved: true, ignored: false, answeredCount: Object.keys(a.saved).length, ...timingOf(a) });
      }
      if (kind === 'visibility') {
        srv.calls.visibility.push(body);
        if (body.state === 'hidden' && srv.failHidden) return route.abort('failed');
        if (!a) return json(404, {});
        if (a.status !== 'in_progress') return json(409, { code: 'ATTEMPT_CLOSED', error: 'ended' });
        let submit = false; let duplicate = false;
        const hide = (id: string) => {
          if (a.seen.includes('h:' + id)) return false;
          a.seen.push('h:' + id);
          if (a.tabCount === 0 && a.warning === 'NONE') { a.tabCount = 1; a.warning = 'PENDING'; } else { a.tabCount++; submit = true; }
          return true;
        };
        if (body.state === 'hidden') duplicate = !hide(body.eventId);
        else {
          if (body.hiddenEventId) hide(body.hiddenEventId);
          if (!submit && a.warning === 'PENDING') a.shown = true;
        }
        if (submit) { const r = finish(a, 'AUTO_SUBMITTED_TAB_SWITCH'); return json(200, { autoSubmitted: true, submitReason: r.submitReason, result: r }); }
        return json(200, { recorded: true, duplicate, confirmationRequired: body.state === 'visible' && a.warning === 'PENDING', tabSwitch: tabOf(a), ...timingOf(a) });
      }
      if (kind === 'tab-warning') {
        srv.calls.tabWarning.push(body);
        if (!a) return json(404, {});
        if (a.status !== 'in_progress') return json(409, { code: 'ATTEMPT_CLOSED', error: 'ended' });
        if (a.warning !== 'PENDING') return json(409, { code: 'NOT_PENDING', error: 'none pending', tabSwitch: tabOf(a) });
        if (body.choice === 'CONTINUE') { a.warning = 'ACCEPTED'; return json(200, { continued: true, repeat: false, tabSwitch: tabOf(a), ...timingOf(a) }); }
        a.warning = 'DECLINED';
        const r = finish(a, 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED');
        return json(200, { autoSubmitted: true, submitReason: 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED', result: r });
      }
      if (kind === 'submit') {
        srv.calls.submit.push(body);
        if (srv.offline) return route.abort('failed');
        if (!a) return json(404, {});
        if (a.ended) return json(200, { ...a.ended, alreadySubmitted: true });
        if (Array.isArray(body.answers) && srv.now <= a.deadline) for (const x of body.answers) { if (x.selectedAnswer) a.saved[x.questionId] = { selectedAnswer: x.selectedAnswer }; else if (x.answerText) a.saved[x.questionId] = { answerText: x.answerText }; }
        return json(200, finish(a, srv.now >= a.deadline ? 'AUTO_SUBMITTED_TIMEOUT' : 'MANUAL'));
      }
      if (kind === 'get') return json(200, { attemptId: a?.id, status: a?.status, result: a?.ended ?? null });
    }
    return json(404, {});
  });
}

async function boot(page: Page) {
  await page.goto('file:///' + path.join(__dirname, '../../frontend/index.html').replace(/\\/g, '/'));
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate(() => {
    window.getAuthToken = () => 'test-token';
    courseIdCache.dsa = 'course-1';
    ActivityTracker.logInstant = () => undefined;
    ActivityTracker.start = () => undefined;
    ActivityTracker.end = () => undefined;
  });
}

async function main() {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  const dialogs: string[] = [];
  page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss(); });

  await page.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; });
  await page.clock.install({ time: T0 });
  await install(page);
  await boot(page);
  // The page clock flows until paused: freeze it a moment ahead and put the fake server on the very same instant.
  const freeze = async () => { const t = await page.evaluate(() => Date.now()); await page.clock.pauseAt(t + 200); srv.now = t + 200; };
  await freeze();

  const settle = () => realSleep(80);
  /** Move SERVER time and the page's fake clock forward together. */
  const advance = async (ms: number) => {
    // Coarse 10 s steps while far from anything interesting, fine 250 ms steps for the last 30 s of every advance.
    let left = ms;
    while (left > 0) {
      const step = left > 30_000 ? Math.min(10_000, left - 30_000) : Math.min(250, left);
      srv.now += step; await page.clock.runFor(step); left -= step;
      if (step >= 10_000) await realSleep(5);
    }
    await settle();
  };
  const text = (id: string) => page.evaluate((i) => (document.getElementById(i)?.textContent || '').trim(), id);
  const hasClass = (id: string, c: string) => page.evaluate(([i, k]) => document.getElementById(i)!.classList.contains(k), [id, c] as const);
  const openHub = async () => { await page.evaluate(() => (window as any).openAssessmentHub('dsa', 'topic-1', 'Linked Lists')); await settle(); };
  const clickStart = async (d = 'EASY') => { await page.evaluate((x) => (document.querySelector(`[data-start-difficulty="${x}"]`) as any).click(), d); await settle(); };
  const pickOption = async (letter: string) => { await page.evaluate((l) => { const el = Array.from(document.querySelectorAll('#assessOptionsContainer > div')).find((d: any) => d.textContent.trim().startsWith(l)) as any; el.click(); }, letter); await settle(); };
  const goTo = async (i: number) => { await page.evaluate((n) => (document.getElementById('assessChips')!.children[n] as any).click(), i); await settle(); };
  const confirmRules = async () => { await page.evaluate(() => { const c = document.getElementById('assessRulesAck') as any; c.checked = true; c.dispatchEvent(new Event('change')); (document.getElementById('assessRulesStart') as any).click(); }); await settle(); };
  // String scripts (not transpiled closures) so the esbuild helper `__name` never leaks into the page.
  const setHidden = async (hidden: boolean) => {
    await page.evaluate(`(function(h){
      Object.defineProperty(document, 'hidden', { configurable: true, get: function () { return h; } });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: function () { return h ? 'hidden' : 'visible'; } });
      document.dispatchEvent(new Event('visibilitychange'));
    })(${hidden})`);
    await settle();
  };

  // ===== 1. hub + rules modal =====
  await openHub();
  check(/15 min time limit/.test(await page.evaluate(() => document.getElementById('assessHubLevels')!.textContent)), 'hub shows the backend time limit (15 min) next to the question count');
  await clickStart('EASY');
  check(!(await hasClass('assessRulesModal', 'hidden')) && srv.calls.start.length === 0, 'Start opens the rules dialog and sends NO start request yet');
  const rulesText = await text('assessRulesBody');
  check(/Easy/.test(rulesText) && /Questions:\s*10/.test(rulesText) && /15 minutes/.test(rulesText), 'rules show difficulty, 10 questions and the 15-minute limit');
  check(/submitted automatically/.test(rulesText) && /leave a second time/.test(rulesText) && /asked when you return/.test(rulesText) && !/10 seconds/.test(rulesText) && /cannot catch everything|detected by the browser|reporting that this page is hidden/.test(rulesText), 'rules explain auto-submit, the first-warning / second-leave tab rule (and no 10-second rule), and the detection limits (no over-claiming)');
  check(await page.evaluate(() => (document.getElementById('assessRulesStart') as any).disabled === true), 'the Start button is disabled until the box is ticked');
  await page.evaluate(() => (document.querySelector('#assessRulesModal button') as any).click()); // Cancel
  await settle();
  check((await hasClass('assessRulesModal', 'hidden')) && srv.calls.start.length === 0, 'Cancel closes the dialog and still starts nothing');

  // ===== 2. confirm -> timer + counts =====
  await clickStart('EASY');
  await confirmRules();
  check(srv.calls.start.length === 1 && srv.calls.start[0].acknowledgedRules === true && srv.calls.start[0].difficulty === 'EASY', 'confirming sends exactly one start request with acknowledgedRules');
  check(!(await hasClass('assessQuizView', 'hidden')) && (await text('assessTimer')) === '15:00', 'the quiz opens with a 15:00 countdown');
  check((await text('assessAnsweredCount')) === 'Answered 0 · Unanswered 10', 'answered / unanswered counter starts at 0 / 10');
  await advance(60_000);
  check((await text('assessTimer')) === '14:00', 'the countdown runs (14:00 after one minute)', await text('assessTimer'));

  // ===== 3. autosave =====
  await pickOption('A');
  check(srv.calls.answer.length === 1 && srv.calls.answer[0].questionId === 'q0' && srv.calls.answer[0].selectedAnswer === 'A' && typeof srv.calls.answer[0].rev === 'number' && typeof srv.calls.answer[0].answeredAt === 'number', 'selecting an option saves it at once (one request with rev + server-time estimate)');
  check((await text('assessAnsweredCount')) === 'Answered 1 · Unanswered 9' && /saved/i.test(await text('assessSaveStatus')), 'counter and "saved" status update');
  await pickOption('B');
  check(srv.calls.answer.length === 2 && srv.calls.answer[1].selectedAnswer === 'B' && srv.calls.answer[1].rev > srv.calls.answer[0].rev, 'changing the answer saves again with a higher rev');
  await goTo(6);
  await page.evaluate(() => { const t = document.getElementById('assessTextAnswer') as any; t.value = 'a node holds data'; t.dispatchEvent(new Event('input')); });
  const before = srv.calls.answer.length;
  await advance(300);
  check(srv.calls.answer.length === before, 'typing does not send a request per keystroke (debounced)');
  await advance(500);
  check(srv.calls.answer.length === before + 1 && srv.calls.answer[before].answerText === 'a node holds data', 'the text is saved once typing pauses');
  await page.evaluate(() => { const t = document.getElementById('assessTextAnswer') as any; t.value = 'a node holds data and a pointer'; t.dispatchEvent(new Event('input')); });
  await goTo(0); // leaving the question flushes a pending edit immediately
  check(srv.calls.answer.length === before + 2 && srv.calls.answer[before + 1].answerText === 'a node holds data and a pointer', 'leaving a question saves its pending text immediately');

  // ===== 4. offline: answers are kept and sent on reconnect =====
  srv.offline = true;
  await pickOption('A');
  await advance(1500);
  check(/offline/i.test(await text('assessSaveStatus')), 'while offline the page says answers will be saved on reconnect');
  srv.offline = false;
  await advance(9000);
  check(/saved/i.test(await text('assessSaveStatus')) && srv.attempt!.saved['q0']?.selectedAnswer === 'A', 'after reconnecting the queued answer reaches the server and the status turns to saved');
  const savedBeforeRefresh = Object.keys(srv.attempt!.saved).length;

  // ===== 5. refresh restores the attempt =====
  await page.reload();
  await boot(page);
  await freeze();
  await openHub();
  check(/timer running/.test(await page.evaluate(() => document.getElementById('assessHubLevels')!.textContent)), 'after a refresh the hub shows the attempt as in progress with its timer running');
  const startsBefore = srv.calls.start.length;
  await clickStart('EASY');
  check((await hasClass('assessRulesModal', 'hidden')) && srv.calls.start.length === startsBefore + 1 && srv.calls.start[startsBefore].acknowledgedRules === undefined, 'resuming a timed attempt does not ask for the rules again and sends no new acknowledgement');
  const remaining = await text('assessTimer');
  check(/^1[34]:\d\d$/.test(remaining) && remaining !== '15:00', 'the timer was NOT reset by the refresh', remaining);
  check((await text('assessAnsweredCount')) === `Answered ${savedBeforeRefresh} · Unanswered ${10 - savedBeforeRefresh}`, 'saved answers are restored after a refresh');
  const restoredMcq = await page.evaluate(() => Array.from(document.querySelectorAll('#assessOptionsContainer > div')).filter((d: any) => d.className.includes('border-amber-600')).length);
  check(restoredMcq === 1, 'the previously chosen option is shown selected');

  // ===== 6. manual submit with a clear confirmation, exactly once =====
  await goTo(9);
  await page.evaluate(() => (document.getElementById('assessNextBtn') as any).click()); // "Submit Assessment"
  await settle();
  check(!(await hasClass('assessSubmitModal', 'hidden')) && /unanswered/.test(await text('assessSubmitBody')) && /score 0/.test(await text('assessSubmitBody')), 'Submit shows a confirmation that states how many questions are unanswered (they score 0)');
  await page.evaluate(() => (document.querySelector('#assessSubmitModal button') as any).click()); // Keep working
  await settle();
  check(srv.calls.submit.length === 0 && !(await hasClass('assessQuizView', 'hidden')), '"Keep working" submits nothing');
  await page.evaluate(() => (document.getElementById('assessNextBtn') as any).click());
  await settle();
  await page.evaluate(() => { (window as any).confirmAssessSubmit(); (window as any).confirmAssessSubmit(); (window as any).confirmAssessSubmit(); });
  await settle(); await settle();
  check(srv.calls.submit.length === 1 && Array.isArray(srv.calls.submit[0].answers), 'three rapid confirmations produce exactly ONE submit request');
  check(!(await hasClass('assessResultView', 'hidden')) && (await text('assessResultBadge')) !== '' && !(await hasClass('assessResultStats', 'hidden')), 'the result view appears with the counts block');
  const stats = await text('assessResultStats');
  check(/Marks/.test(stats) && /Accuracy on answered/.test(stats) && /Correct/.test(stats) && /Incorrect/.test(stats) && /Unanswered/.test(stats), 'result shows marks, accuracy on answered questions, and correct / incorrect / unanswered');
  check((await hasClass('assessResultAuto', 'hidden')), 'a manual submission is not labelled auto-submitted');
  check((await hasClass('assessTimerWrap', 'hidden')), 'the timer is gone after submitting');

  // ===== 7. the timer reaching zero submits once =====
  resetServer();
  await openHub();
  await clickStart('EASY'); await confirmRules();
  await pickOption('A');
  await advance(900_000 - 500);
  check(srv.calls.submit.length === 0, 'nothing is submitted before the deadline');
  await advance(1500);
  check(srv.calls.submit.length === 1 && srv.calls.submit[0].reason === 'AUTO_SUBMITTED_TIMEOUT', 'at zero the page requests ONE submission (reason TIMEOUT)', JSON.stringify(srv.calls.submit));
  await advance(10_000);
  check(srv.calls.submit.length === 1, 'and never a second one');
  check(!(await hasClass('assessResultView', 'hidden')) && !(await hasClass('assessResultAuto', 'hidden')) && /AUTO-SUBMITTED/.test(await text('assessResultAuto')) && /time limit/i.test(await text('assessResultAuto')), 'the result is labelled AUTO-SUBMITTED with the time-limit reason');
  check(/Unanswered\s*9/.test((await text('assessResultStats')).replace(/\s+/g, ' ')) || /Unanswered9/.test((await text('assessResultStats')).replace(/\s+/g, '')), 'unanswered questions are shown as unanswered (9)');

  const secs = (t: string) => { const [m, s] = t.split(':').map(Number); return m * 60 + s; };
  const tabDialogOpen = async () => !(await hasClass('assessTabModal', 'hidden'));
  const clickId = async (id: string) => { await page.evaluate((i) => (document.getElementById(i) as any).click(), id); await settle(); };
  const leaveTab = async () => { await setHidden(true); await advance(400); }; // the page reports a leave about 0.3 s after it happens
  const startExam = async () => { resetServer(); await openHub(); await clickStart('EASY'); await confirmRules(); await pickOption('A'); };

  // ===== 8. FIRST tab switch: recorded; on return the confirmation dialog appears; nothing is submitted =====
  await startExam();
  const timerBefore = await text('assessTimer');
  check(/Tab switches: 0/.test(await text('assessStatusChip')) && /one tab-switch warning/.test(await text('assessStatusChip')) && /In progress/.test(await text('assessStatusChip')), 'status chip shows the exam status, 0 tab switches and the available warning');
  check((await text('assessTimerState')) === 'Active', 'timer state label: Active');
  await leaveTab();
  check(srv.calls.visibility.length === 1 && srv.calls.visibility[0].state === 'hidden' && typeof srv.calls.visibility[0].eventId === 'string', 'leaving the tab: exactly ONE hidden report, carrying an event id');
  await advance(30_000); // 30 s away
  check(srv.calls.submit.length === 0 && (await hasClass('assessResultView', 'hidden')), 'away for 30 s after the first switch: nothing is submitted (no hidden-duration limit)');
  await setHidden(false);
  await settle();
  check(await tabDialogOpen(), 'on return the confirmation dialog is shown');
  check((await text('assessTabTitle')) === 'Are you sure you want to continue the exam?' && (await text('assessTabMessage')) === 'You left the exam tab. If you leave again, your exam will be automatically submitted.' && (await text('assessTabYes')) === 'YES — Continue Exam' && (await text('assessTabNo')) === 'NO — Submit Exam', 'dialog wording and button labels are exactly as specified');
  check(/Tab switches: 1/.test(await text('assessStatusChip')), 'the chip shows 1 tab switch');
  check(secs(await text('assessTimer')) <= secs(timerBefore) - 29, 'the countdown kept running while the student was away (about 30 s less)');
  await page.keyboard.press('Escape');
  await settle();
  check(await tabDialogOpen(), 'the dialog cannot be dismissed without answering (Escape does nothing)');
  await pickOption('B'); // an edit made while the dialog is open (the server refuses it until the question is answered)
  check(srv.calls.answer.length >= 2 && srv.attempt!.saved['q0']?.selectedAnswer === 'A', 'an answer changed while the dialog is open is refused by the server for now (still A)');

  // ===== 8b. YES: the exam continues with the ORIGINAL deadline =====
  const deadlineBefore = srv.attempt!.deadline;
  await clickId('assessTabYes');
  check(srv.calls.tabWarning.length === 1 && srv.calls.tabWarning[0].choice === 'CONTINUE' && !(await tabDialogOpen()), 'YES: one tab-warning request (CONTINUE) and the dialog closes');
  check(srv.attempt!.deadline === deadlineBefore && secs(await text('assessTimer')) < secs(timerBefore), 'the original deadline is unchanged and the countdown keeps running');
  check(/warning has been used/.test(await text('assessStatusChip')) && /Tab switches: 1/.test(await text('assessStatusChip')), 'the chip shows the first warning is used');
  await advance(2000);
  check(srv.attempt!.saved['q0']?.selectedAnswer === 'B', 'the answer edited while the dialog was open is sent right after YES');

  // ===== 9. SECOND tab switch after YES: immediate submission, no dialog, no waiting =====
  await leaveTab();
  check(srv.calls.visibility.filter((v) => v.state === 'hidden').length === 2, 'second leave: reported');
  check(srv.calls.submit.length === 0 && !(await hasClass('assessResultView', 'hidden')), 'the exam is submitted immediately (by the server, inside that report) and the result is shown');
  check(/AUTO-SUBMITTED/.test(await text('assessResultAuto')) && /second time/.test(await text('assessResultAuto')), 'the result explains: left the exam tab a second time');
  check(!(await tabDialogOpen()), 'no second dialog is shown');
  const statsText = (await text('assessResultStats')).replace(/\s+/g, '');
  check(/SubmittedbyTabswitch/.test(statsText) && /Tabswitches2/.test(statsText), 'result shows the submission type (tab switch) and the switch count (2)');
  await setHidden(false);
  await settle();
  check(srv.calls.visibility.filter((v) => v.state === 'hidden').length === 2 && !(await tabDialogOpen()) && srv.calls.submit.length === 0, 'returning afterwards changes nothing: no further reports, no dialog, no duplicate submission');

  // ===== 10. NO: submit immediately; pressing it repeatedly cannot submit twice =====
  await startExam();
  await leaveTab(); await setHidden(false); await settle();
  await page.evaluate(() => { (window as any).answerAssessTabDialog('SUBMIT'); (window as any).answerAssessTabDialog('SUBMIT'); (window as any).answerAssessTabDialog('SUBMIT'); });
  await settle(); await settle();
  check(srv.calls.tabWarning.length === 1 && srv.calls.tabWarning[0].choice === 'SUBMIT' && srv.calls.submit.length === 0, 'NO pressed three times: exactly ONE request, no separate /submit call');
  check(!(await hasClass('assessResultView', 'hidden')) && /You chose to submit/.test(await text('assessResultAuto')) && /You Chose to Submit/.test(await text('assessResultTitle')), 'the student sees "You chose to submit."');
  check(srv.attempt!.ended.submitReason === 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED' && srv.attempt!.ended.autoSubmitted === true && srv.attempt!.ended.answeredCount === 1, 'recorded as AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED (automatic internally) with the saved answer included');
  // NO with nothing saved
  resetServer(); await openHub(); await clickStart('EASY'); await confirmRules();
  await leaveTab(); await setHidden(false); await settle();
  await clickId('assessTabNo');
  check((await text('assessResultBadge')) === 'Not Scored' && (await text('assessResultScore')) === '-' && /You chose to submit/.test(await text('assessResultAuto')), 'NO with no saved answers: shown as Not Scored (EXPIRED_EMPTY), still "You chose to submit"');

  // ===== 11. REFRESH while the question is pending: it is shown again, nothing resets, and the reload is NOT a tab switch =====
  await startExam();
  await leaveTab(); await setHidden(false); await settle();
  check(await tabDialogOpen(), 'dialog open before the refresh');
  const hiddenBefore = srv.calls.visibility.filter((v) => v.state === 'hidden').length;
  const dlBefore = srv.attempt!.deadline;
  await page.reload();
  await boot(page);
  await freeze();
  await openHub();
  const startsBeforeRefresh = srv.calls.start.length;
  await clickStart('EASY');
  await advance(500);
  check(srv.calls.start.length === startsBeforeRefresh + 1 && srv.calls.start[startsBeforeRefresh].acknowledgedRules === undefined && (await hasClass('assessRulesModal', 'hidden')), 'refresh: the exam resumes without asking for the rules again');
  check(await tabDialogOpen(), 'refresh: the pending question is shown AGAIN (the warning state was not reset)');
  check(srv.calls.visibility.filter((v) => v.state === 'hidden').length === hiddenBefore, 'the reload itself was NOT reported as a tab switch (pagehide guard, verified in real Chromium)');
  check(srv.attempt!.deadline === dlBefore && secs(await text('assessTimer')) <= 15 * 60 && secs(await text('assessTimer')) > 14 * 60 - 5, 'refresh: same deadline, countdown not reset', await text('assessTimer'));
  check(/Tab switches: 1/.test(await text('assessStatusChip')), 'refresh: the switch count is remembered');
  await clickId('assessTabYes');
  check(!(await tabDialogOpen()) && srv.attempt!.warning === 'ACCEPTED', 'after the refresh YES still works');
  await page.reload();
  await boot(page);
  await freeze();
  await openHub();
  await clickStart('EASY');
  await advance(500);
  check(!(await tabDialogOpen()) && /warning has been used/.test(await text('assessStatusChip')), 'refresh after YES: no dialog, and the used warning is remembered');
  const hidden2 = srv.calls.visibility.filter((v) => v.state === 'hidden').length;
  await leaveTab();
  check(srv.calls.visibility.filter((v) => v.state === 'hidden').length === hidden2 + 1 && !(await hasClass('assessResultView', 'hidden')), 'and a leave after that refresh still submits immediately (one new report)');

  // ===== 12. the 'hidden' report is lost (offline for that one call): the return report carries its id =====
  await startExam();
  srv.failHidden = true;
  await leaveTab();
  const lostId = srv.calls.visibility[0].eventId;
  srv.failHidden = false;
  await setHidden(false);
  await advance(500);
  const visCall = srv.calls.visibility.find((v) => v.state === 'visible');
  check(visCall && visCall.hiddenEventId === lostId, "the return report carries the id of the 'hidden' report that never arrived");
  check(await tabDialogOpen() && srv.attempt!.tabCount === 1, 'the first switch is still counted and the question is still asked');

  // ===== 13. deadline while the question is open: submits once at the deadline =====
  await startExam();
  await leaveTab(); await setHidden(false); await settle();
  check(await tabDialogOpen(), 'dialog open');
  await advance(900_000);
  check(srv.calls.submit.length === 1 && srv.calls.submit[0].reason === 'AUTO_SUBMITTED_TIMEOUT' && !(await tabDialogOpen()) && !(await hasClass('assessResultView', 'hidden')), 'deadline with the dialog still open: the dialog closes and the exam is submitted once (AUTO_SUBMITTED_TIMEOUT)');

  // ===== 13b. deadline and a second leave at the very same moment: one submission =====
  await startExam();
  await leaveTab(); await setHidden(false); await settle(); await clickId('assessTabYes');
  await advance(srv.attempt!.deadline - srv.now - 100); // 0.1 s before the deadline
  srv.finishCount = 0;
  await setHidden(true);
  await advance(900);
  check(srv.finishCount === 1 && !(await hasClass('assessResultView', 'hidden')) && srv.attempt!.ended && (srv.attempt!.ended.submitReason === 'AUTO_SUBMITTED_TIMEOUT' || srv.attempt!.ended.submitReason === 'AUTO_SUBMITTED_TAB_SWITCH'), 'deadline and second leave together: the exam ends exactly once (whichever event wins)', JSON.stringify([srv.finishCount, srv.attempt!.ended?.submitReason]));
  await setHidden(false);

  // ===== 14. timer states: active -> warning -> final minute =====
  await startExam();
  check((await text('assessTimerState')) === 'Active', 'at the start: Active');
  await advance(15 * 60 * 1000 - 290_000);
  check((await text('assessTimerState')) === 'Warning - under 5 minutes', 'under 5 minutes left: Warning');
  await advance(240_000);
  check((await text('assessTimerState')) === 'Final minute', 'under 1 minute left: Final minute');
  await advance(60_000);

  // ===== 11. submit while offline retries until it works, once it is accepted =====
  resetServer();
  await openHub();
  await clickStart('EASY'); await confirmRules();
  await pickOption('A');
  srv.offline = true;
  await advance(900_000 + 500);
  check(/Reconnecting|submitting/i.test(await text('assessEndingBanner')) && (await hasClass('assessResultView', 'hidden')), 'timer ends while offline: the page says it is reconnecting to submit (no result invented)');
  srv.offline = false;
  await advance(7000);
  check(!(await hasClass('assessResultView', 'hidden')), 'once back online the submission goes through and the result appears');

  // ===== 12. result rendering: not scored, provisional =====
  await page.evaluate(() => (window as any).renderAssessResult({ status: 'expired', difficulty: 'EASY', attemptId: 'x', score: null, maxScore: 10, percentage: null, passed: null, passThreshold: 80, subtopicBreakdown: {}, weakSubtopics: [], submitReason: 'EXPIRED_EMPTY', autoSubmitted: true, notice: 'No answers were saved before the assessment ended, so it was not scored and did not affect your progress.', answeredCount: 0, unansweredCount: 10 }));
  check((await text('assessResultBadge')) === 'Not Scored' && (await text('assessResultScore')) === '-' && /not scored/i.test(await text('assessResultAuto')) && !/below the/i.test(await text('assessResultUnlockMsg')), 'EXPIRED_EMPTY renders as "Not Scored" with no invented marks and no "below threshold" message');
  await page.evaluate(() => (window as any).renderAssessResult({ status: 'completed', difficulty: 'EASY', attemptId: 'x', score: 3, maxScore: 10, percentage: 30, passed: false, passThreshold: 80, subtopicBreakdown: {}, weakSubtopics: [], submitReason: 'AUTO_SUBMITTED_TIMEOUT', autoSubmitted: true, provisional: true, answeredCount: 4, correctCount: 3, incorrectCount: 1, unansweredCount: 6, attemptedAccuracy: 75 }));
  check(!(await hasClass('assessResultProvisional', 'hidden')) && /PROVISIONAL/.test(await text('assessResultProvisional')) && /not be re-graded/.test(await text('assessResultProvisional')), 'a provisional result is clearly labelled and says it will not be re-graded');
  check((await text('assessResultScore')) === '3/10' && /75%/.test(await text('assessResultStats')) && /Accuracy on answered/.test(await text('assessResultStats')), 'marks are shown against the total possible, with attempted-answer accuracy separately');

  // legacy (pre-rename) result values still render with the right explanation
  await page.evaluate(() => (window as any).renderAssessResult({ status: 'completed', difficulty: 'EASY', attemptId: 'x', score: 1, maxScore: 10, percentage: 10, passed: false, passThreshold: 80, subtopicBreakdown: {}, weakSubtopics: [], submitReason: 'HIDDEN_TIMEOUT', autoSubmitted: true }));
  check(/left the exam tab/i.test(await text('assessResultAuto')), 'a result stored under the old name HIDDEN_TIMEOUT still shows the tab-switch explanation');
  await page.evaluate(() => (window as any).renderAssessResult({ status: 'completed', difficulty: 'EASY', attemptId: 'x', score: 1, maxScore: 10, percentage: 10, passed: false, passThreshold: 80, subtopicBreakdown: {}, weakSubtopics: [], submitReason: 'AUTO_SUBMITTED_TIMEOUT', autoSubmitted: true }));
  check(/time limit/i.test(await text('assessResultAuto')), 'AUTO_SUBMITTED_TIMEOUT shows the time-limit explanation');

  // ===== 12c. timer infrastructure missing: friendly message, nothing starts =====
  resetServer();
  srv.timerUnavailable = true;
  await openHub();
  const hubNote = await page.evaluate(() => document.getElementById('assessHubLevels')!.textContent);
  check(/temporarily unavailable/.test(hubNote) && /progress is safe/.test(hubNote), 'hub explains, in plain words, that the timed assessment is temporarily unavailable');
  check(await page.evaluate(() => Array.from(document.querySelectorAll('[data-start-difficulty]')).every((b: any) => b.disabled)), 'every Start button is disabled');
  await page.evaluate(() => (window as any).beginAssessment('EASY', true));
  await settle();
  check(srv.calls.start.length === 1 && dialogs.some((d) => /temporarily unavailable/.test(d)) && (await hasClass('assessRulesModal', 'hidden')) && (await hasClass('assessQuizView', 'hidden')), 'forcing a start gets the friendly message, no quiz opens, no timer, no untimed exam');
  dialogs.length = 0; // that alert was expected

  // ===== 13. feature OFF: the old UI behaves exactly as before =====
  resetServer();
  srv.timedEnabled = false;
  await openHub();
  const hubText = await page.evaluate(() => document.getElementById('assessHubLevels')!.textContent);
  check(!/time limit/.test(hubText), 'timer off: the hub shows no time limit');
  await clickStart('EASY');
  check((await hasClass('assessRulesModal', 'hidden')) && !(await hasClass('assessQuizView', 'hidden')) && srv.calls.start.length === 1 && srv.calls.start[0].acknowledgedRules === undefined, 'timer off: Start goes straight to the quiz (no rules dialog, no acknowledgement)');
  check(await hasClass('assessTimerWrap', 'hidden'), 'timer off: no countdown is shown');
  await pickOption('A');
  await advance(2000);
  check(srv.calls.answer.length === 0 && (await text('assessSaveStatus')) === '', 'timer off: answers are NOT autosaved (old behaviour) and no save status is shown');
  await setHidden(true); await advance(15_000); await setHidden(false);
  check(srv.calls.submit.length === 0 && srv.calls.visibility.length === 0 && !(await hasClass('assessQuizView', 'hidden')), 'timer off: hiding the tab does nothing');
  await goTo(9);
  await page.evaluate(() => (document.getElementById('assessNextBtn') as any).click());
  await settle(); await settle();
  check(srv.calls.submit.length === 1 && (await hasClass('assessSubmitModal', 'hidden')) && !(await hasClass('assessResultView', 'hidden')), 'timer off: Submit goes straight through as before (no new confirmation dialog)');

  check(pageErrors.length === 0, 'no uncaught page errors during any of the flows', pageErrors.join(' | '));
  check(dialogs.length === 0, 'no unexpected alert() dialogs', dialogs.join(' | '));

  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed (timed assessment UI, real Chromium)`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => { console.log('FAIL (crash): ' + (e instanceof Error ? e.stack : e)); process.exit(1); });
