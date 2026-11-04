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
interface Att { id: string; difficulty: string; deadline: number; saved: Record<string, any>; hiddenSince: number | null; ended: any | null; status: string }
const srv = {
  now: T0 + 1000,
  timedEnabled: true,
  offline: false,
  provisional: false,
  attempt: null as Att | null,
  calls: { start: [] as any[], answer: [] as any[], visibility: [] as any[], submit: [] as any[], activity: 0 },
};
const QUESTIONS = Array.from({ length: 10 }, (_, i) => i < 6
  ? { id: `q${i}`, questionType: 'MCQ', question: `MCQ ${i}`, subtopic: 'Sub', options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `opt ${l}` })), maxScore: 1 }
  : { id: `q${i}`, questionType: i < 8 ? 'SHORT_ANSWER' : 'PROBLEM_SOLVING', question: `Written ${i}`, subtopic: 'Sub', maxScore: 1 });

function resetServer() {
  srv.timedEnabled = true; srv.offline = false; srv.provisional = false; srv.attempt = null;
  srv.calls = { start: [], answer: [], visibility: [], submit: [], activity: 0 };
}
const timingOf = (a: Att) => ({ deadlineAt: new Date(a.deadline).toISOString(), serverNow: new Date(srv.now).toISOString(), remainingMs: Math.max(0, a.deadline - srv.now), timeLimitSeconds: 900, hiddenLimitSeconds: 10, deadlineSource: 'NEW' });
const RULES = { questionCount: 10, timeLimitMinutes: { EASY: 15, MEDIUM: 20, HARD: 30 }, hiddenLimitSeconds: 10, autoSubmitOnTimeout: true, autoSubmitOnHidden: true, detectionNote: 'Tab and window switching is detected by your browser reporting that this page is hidden.' };

function finish(a: Att, reason: string) {
  const sub = (d: Att) => d.saved;
  const answered = Object.keys(sub(a)).length;
  const correct = Object.values(sub(a)).filter((x: any) => x.selectedAnswer === 'A').length;
  const auto = reason !== 'MANUAL';
  const payload = {
    attemptId: a.id, topicId: 'topic-1', topicName: 'Linked Lists', difficulty: a.difficulty, status: 'completed',
    score: correct, maxScore: 10, percentage: correct * 10, passThreshold: 80, passed: correct * 10 >= 80, unlockedNextDifficulty: null,
    subtopicBreakdown: {}, weakSubtopics: [], results: {}, masteryChanged: true, submitReason: reason, resultFlag: auto ? 'AUTO_SUBMITTED' : null,
    autoSubmitted: auto, provisional: srv.provisional, answeredCount: answered, correctCount: correct, incorrectCount: answered - correct,
    unansweredCount: 10 - answered, attemptedAccuracy: answered ? Math.round((correct / answered) * 1000) / 10 : null, learningPath: null,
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
        activeAttempt: a && a.status === 'in_progress' ? { id: a.id, difficulty: a.difficulty, startedAt: 'x', ...(srv.timedEnabled ? { timing: timingOf(a) } : {}) } : null,
        timed: srv.timedEnabled, ...(srv.timedEnabled ? { rules: RULES } : {}),
      });
    }
    if (/\/assessment\/start$/.test(p)) {
      srv.calls.start.push(body);
      if (srv.offline) return route.abort('failed');
      if (a && a.status === 'in_progress') {
        return json(200, { attemptId: a.id, topicId: 'topic-1', topicName: 'Linked Lists', difficulty: a.difficulty, resumed: true, questions: QUESTIONS, timed: true, timing: timingOf(a), savedAnswers: a.saved, legacyTimerStarted: false, rules: RULES });
      }
      if (srv.timedEnabled && body.acknowledgedRules !== true) return json(400, { code: 'RULES_NOT_ACKNOWLEDGED', error: 'Please review and confirm the assessment rules before starting.', rules: RULES });
      srv.attempt = { id: 'att-' + (srv.calls.start.length), difficulty: body.difficulty, deadline: srv.now + 900_000, saved: {}, hiddenSince: null, ended: null, status: 'in_progress' };
      const n = srv.attempt;
      return json(200, srv.timedEnabled
        ? { attemptId: n.id, topicId: 'topic-1', topicName: 'Linked Lists', difficulty: n.difficulty, resumed: false, questions: QUESTIONS, timed: true, timing: timingOf(n), savedAnswers: {}, legacyTimerStarted: false, rules: RULES }
        : { attemptId: n.id, topicId: 'topic-1', topicName: 'Linked Lists', difficulty: n.difficulty, resumed: false, questions: QUESTIONS, timed: false });
    }
    const m = p.match(/\/assessment-attempts\/([^/]+)(\/(answer|visibility|submit))?$/);
    if (m) {
      const kind = m[3] || 'get';
      if (kind === 'answer') {
        srv.calls.answer.push(body);
        if (srv.offline) return route.abort('failed');
        if (!a || a.status !== 'in_progress') return json(409, { code: 'ATTEMPT_CLOSED', error: 'ended' });
        if (srv.now > a.deadline) return json(409, { code: 'DEADLINE_PASSED', error: 'late' });
        const v = body.selectedAnswer !== undefined ? (body.selectedAnswer ? { selectedAnswer: body.selectedAnswer } : null) : (body.answerText ? { answerText: body.answerText } : null);
        if (v) a.saved[body.questionId] = v; else delete a.saved[body.questionId];
        return json(200, { saved: true, ignored: false, answeredCount: Object.keys(a.saved).length, ...timingOf(a) });
      }
      if (kind === 'visibility') {
        srv.calls.visibility.push(body);
        if (!a) return json(404, {});
        if (a.status !== 'in_progress') return json(409, { code: 'ATTEMPT_CLOSED', error: 'ended' });
        if (body.state === 'hidden') { a.hiddenSince = srv.now; return json(200, { recorded: true, hadInterruption: false, interruptionMs: null, ...timingOf(a) }); }
        const gap = a.hiddenSince !== null ? srv.now - a.hiddenSince : null;
        a.hiddenSince = null;
        if (gap !== null && gap > 11500) { const r = finish(a, 'HIDDEN_TIMEOUT'); return json(200, { autoSubmitted: true, submitReason: 'HIDDEN_TIMEOUT', result: r }); }
        return json(200, { recorded: true, hadInterruption: gap !== null && gap > 0, interruptionMs: gap, ...timingOf(a) });
      }
      if (kind === 'submit') {
        srv.calls.submit.push(body);
        if (srv.offline) return route.abort('failed');
        if (!a) return json(404, {});
        if (a.ended) return json(200, { ...a.ended, alreadySubmitted: true });
        if (body.reason === 'HIDDEN_TIMEOUT' && srv.now <= a.deadline) return json(200, finish(a, 'HIDDEN_TIMEOUT'));
        if (Array.isArray(body.answers) && srv.now <= a.deadline) for (const x of body.answers) { if (x.selectedAnswer) a.saved[x.questionId] = { selectedAnswer: x.selectedAnswer }; else if (x.answerText) a.saved[x.questionId] = { answerText: x.answerText }; }
        return json(200, finish(a, srv.now >= a.deadline ? 'TIMEOUT' : 'MANUAL'));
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
  check(/submitted automatically/.test(rulesText) && /more than 10 seconds/.test(rulesText) && /cannot catch everything|detected by the browser|reporting that this page is hidden/.test(rulesText), 'rules explain auto-submit, the 10-second tab rule and the detection limits (no over-claiming)');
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
  check(srv.calls.submit.length === 1 && srv.calls.submit[0].reason === 'TIMEOUT', 'at zero the page requests ONE submission (reason TIMEOUT)', JSON.stringify(srv.calls.submit));
  await advance(10_000);
  check(srv.calls.submit.length === 1, 'and never a second one');
  check(!(await hasClass('assessResultView', 'hidden')) && !(await hasClass('assessResultAuto', 'hidden')) && /AUTO-SUBMITTED/.test(await text('assessResultAuto')) && /time limit/i.test(await text('assessResultAuto')), 'the result is labelled AUTO-SUBMITTED with the time-limit reason');
  check(/Unanswered\s*9/.test((await text('assessResultStats')).replace(/\s+/g, ' ')) || /Unanswered9/.test((await text('assessResultStats')).replace(/\s+/g, '')), 'unanswered questions are shown as unanswered (9)');

  // ===== 8. hidden < 10 s: warning only =====
  resetServer();
  await openHub();
  await clickStart('EASY'); await confirmRules();
  await pickOption('A');
  await setHidden(true);
  await advance(5000);
  await setHidden(false);
  check(srv.calls.submit.length === 0 && !(await hasClass('assessQuizView', 'hidden')), 'hidden for 5 s: NOT submitted');
  check(!(await hasClass('assessWarnBanner', 'hidden')) && /5 seconds?/.test(await text('assessWarnText')) && /more than 10 seconds/.test(await text('assessWarnText')), 'back after 5 s: a clear warning explains the 10-second rule');
  check(srv.calls.visibility.map((v) => v.state).join() === 'hidden,visible', 'the hidden and visible events were both reported to the server');

  // ===== 9. hidden > 10 s: auto-submit =====
  resetServer();
  await openHub();
  await clickStart('EASY'); await confirmRules();
  await pickOption('A');
  await setHidden(true);
  await advance(10_400);
  check(srv.calls.submit.length === 1 && srv.calls.submit[0].reason === 'HIDDEN_TIMEOUT', 'hidden for more than 10 s: ONE auto-submission (reason HIDDEN_TIMEOUT)', JSON.stringify(srv.calls.submit));
  check(!(await hasClass('assessResultView', 'hidden')) && /hidden/i.test(await text('assessResultAuto')) && /AUTO-SUBMITTED/.test(await text('assessResultAuto')), 'the result says it was auto-submitted because the page was hidden');
  await setHidden(false);
  check(srv.calls.submit.length === 1, 'returning afterwards does not submit again');

  // ===== 10. timer and hidden rule at the same moment =====
  resetServer();
  await openHub();
  await clickStart('EASY'); await confirmRules();
  await pickOption('A');
  await advance(900_000 - 8000);
  await setHidden(true);
  await advance(11_000);
  check(srv.calls.submit.length === 1, 'deadline and hidden-page rule firing together still produce exactly ONE submission', JSON.stringify(srv.calls.submit.map((s) => s.reason)));
  await setHidden(false);
  check(srv.calls.submit.length === 1, 'and returning does not add another');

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
  await page.evaluate(() => (window as any).renderAssessResult({ status: 'completed', difficulty: 'EASY', attemptId: 'x', score: 3, maxScore: 10, percentage: 30, passed: false, passThreshold: 80, subtopicBreakdown: {}, weakSubtopics: [], submitReason: 'TIMEOUT', autoSubmitted: true, provisional: true, answeredCount: 4, correctCount: 3, incorrectCount: 1, unansweredCount: 6, attemptedAccuracy: 75 }));
  check(!(await hasClass('assessResultProvisional', 'hidden')) && /PROVISIONAL/.test(await text('assessResultProvisional')) && /not be re-graded/.test(await text('assessResultProvisional')), 'a provisional result is clearly labelled and says it will not be re-graded');
  check((await text('assessResultScore')) === '3/10' && /75%/.test(await text('assessResultStats')) && /Accuracy on answered/.test(await text('assessResultStats')), 'marks are shown against the total possible, with attempted-answer accuracy separately');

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
