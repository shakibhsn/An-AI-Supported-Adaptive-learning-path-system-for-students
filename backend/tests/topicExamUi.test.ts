/**
 * Real-browser (Chromium via Playwright) tests of the Full Topic Exam screens against the actual frontend/index.html and a
 * recording fake API (the real backend is covered by tests/topicExam.test.ts).
 * Run: npm run test:exam:ui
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

// ---------------- the fake exam server ----------------
const mkQuestions = (n = 25) => Array.from({ length: n }, (_, i) => {
  const type = i < 15 ? 'MCQ' : i < 20 ? 'SHORT_ANSWER' : 'PROBLEM_SOLVING';
  return { id: `q${i}`, questionType: type, question: `Question ${i + 1} text`, subtopic: ['Insertion', 'Deletion', 'Searching', 'Traversal'][i % 4], maxScore: type === 'MCQ' ? 1 : 5, ...(type === 'MCQ' ? { options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `option ${l} of q${i}` })) } : {}) };
});
const rulesObj = { durationMinutes: 60, passPercentage: 80, maxAttempts: 3, cooldownHours: 24, requestedQuestions: 25, distribution: { MCQ: 15, SHORT_ANSWER: 5, PROBLEM_SOLVING: 5, CODING: 0 }, integrity: { freeWarnings: 1, secondLeaveSubmitsImmediately: true, note: 'Leaving this tab is detected by your browser reporting the page as hidden.' } };
const baseState = (over: any = {}) => ({
  topicId: 'topic-1', topicName: 'Linked Lists', eligible: true, unlocked: true, reason: null, missing: [], rules: rulesObj,
  prerequisites: { easy: { required: 80, best: 90, met: true }, medium: { required: 85, best: 88, met: true }, hard: { submitted: true, best: 40, met: true } },
  availability: { plannedQuestions: 25, requestedQuestions: 25, eligibleCount: {}, shortage: {}, notice: 'This exam currently has 25 questions. Coding questions are not available yet.' },
  attempts: { used: 0, remaining: 3, passed: false, bestPercentage: null, achievementTitle: null, availableAt: null }, canStart: true, blocked: null, activeAttempt: null, lastAttempt: null, ...over,
});
const resultObj = (over: any = {}) => ({
  attemptId: 'att-1', topicId: 'topic-1', topicName: 'Linked Lists', status: 'completed', submitReason: 'MANUAL', autoSubmitted: false, score: 65, maxScore: 65, percentage: 100, passed: true, passPercentage: 80,
  totalQuestions: 25, answeredCount: 25, correctCount: 25, incorrectCount: 0, unansweredCount: 0, tabSwitchCount: 0,
  byType: { MCQ: { earned: 15, possible: 15, correct: 15, total: 15, percentage: 100 }, SHORT_ANSWER: { earned: 25, possible: 25, correct: 5, total: 5, percentage: 100 }, PROBLEM_SOLVING: { earned: 25, possible: 25, correct: 5, total: 5, percentage: 100 } },
  subtopicBreakdown: { Insertion: { correct: 6, total: 6, percentage: 100 }, Deletion: { correct: 6, total: 6, percentage: 100 } }, weakSubtopics: [],
  achievement: { title: 'Topic Master', message: 'x' }, mastery: { previous: 50, current: 80, status: 'Mastered' }, outcome: 'PASSED', headline: 'Congratulations!',
  message: "Congratulations! You've successfully mastered this topic. Your hard work and dedication paid off. Keep learning, keep growing, and move forward to the next challenge!",
  improvement: [], feedbackSource: 'AUTOMATIC', reviewAvailable: true, reviewNote: null, attempts: { used: 1, remaining: 2, exhausted: false, nextAvailableAt: null }, ...over,
});
const failResult = () => resultObj({ percentage: 60, score: 39, passed: false, correctCount: 15, incorrectCount: 6, unansweredCount: 4, outcome: 'NOT_PASSED', headline: 'Keep going - you are getting closer.', message: "You're making progress. Every attempt shows you exactly what to practise next.", achievement: null, mastery: null, improvement: ['Revisit "Deletion" - you scored 40% there.', 'Practise problem-solving questions: you scored 30%.'], weakSubtopics: ['Deletion'], reviewAvailable: false, reviewNote: 'The full answers and solutions open after you pass, or after you have used all of your attempts.' });
const reviewObj = () => ({
  attemptId: 'att-1', topicName: 'Linked Lists', passed: true, percentage: 100, score: 65, maxScore: 65, summary: { total: 2, correct: 2, incorrect: 0, partial: 0, unanswered: 0 }, contentNote: 'Explanations and worked solutions marked "Unverified" were not reviewed by an instructor.',
  questions: [
    { index: 1, questionId: 'q0', questionType: 'MCQ', subtopic: 'Insertion', question: 'Question 1 text', maxScore: 1, earned: 1, status: 'CORRECT', options: [{ letter: 'A', text: 'one' }, { letter: 'B', text: 'two' }], selectedAnswer: 'A', selectedAnswerText: 'one', correctAnswer: 'A', correctAnswerText: 'one', explanation: 'Because one.', explanationAvailable: true, official: false, solutionStatus: 'UNVERIFIED', questionStatus: 'UNVERIFIED' },
    { index: 2, questionId: 'q20', questionType: 'PROBLEM_SOLVING', subtopic: 'Deletion', question: 'Question 21 text', maxScore: 5, earned: 5, status: 'CORRECT', submittedAnswer: 'my steps', keyPoints: ['step one'], evaluationFeedback: null, explanation: null, explanationAvailable: false, explanationMessage: 'A verified explanation is not available for this question yet.', solution: { status: 'UNVERIFIED', steps: ['Do A.', 'Do B.', 'Do C.'] }, solutionAvailable: true, solutionMessage: 'Unverified worked solution: not reviewed by an instructor.', official: false, solutionStatus: 'UNVERIFIED', questionStatus: 'UNVERIFIED' },
  ],
});

const fake: any = {
  state: baseState(), attemptStatus: 'in_progress', deadline: Date.now() + 3600000, saved: {} as Record<string, any>, calls: [] as string[], puts: [] as any[], posts: [] as any[],
  sessions: [] as any[], tab: { tabSwitchCount: 0, warningState: 'NONE', confirmationRequired: false }, secondLeaveSubmits: true, result: resultObj(), review: reviewObj(), startStatus: 201, startBody: null as any,
};
const attemptView = () => ({ attemptId: 'att-1', topicId: 'topic-1', status: fake.attemptStatus, isDevTest: false, attemptNumber: 1, rules: rulesObj, questions: mkQuestions(), savedAnswers: fake.saved, rev: 0, timing: { startedAt: new Date().toISOString(), deadlineAt: new Date(fake.deadline).toISOString(), serverNow: new Date().toISOString(), remainingMs: Math.max(0, fake.deadline - Date.now()), graceMs: 5000 }, tab: fake.tab, ...(fake.attemptStatus !== 'in_progress' ? { result: fake.result, submitReason: 'AUTO_SUBMITTED_TIMEOUT' } : {}) });

async function install(page: Page) {
  await page.route('http://api.test/**', async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const json = (status: number, b: unknown) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    fake.calls.push(`${req.method()} ${p}`);
    const body = req.postData() ? JSON.parse(req.postData() as string) : {};
    if (/\/assessment\/state$/.test(p)) return json(200, { topicId: 'topic-1', topicName: 'Linked Lists', timed: false, activeAttempt: null, lastAttempts: { EASY: null, MEDIUM: null, HARD: null }, difficulties: { EASY: { unlocked: true, passThreshold: 80, bestPercentage: 90 }, MEDIUM: { unlocked: true, passThreshold: 85, bestPercentage: 88 }, HARD: { unlocked: !fake.hardLocked, passThreshold: null, bestPercentage: 40 } } });
    if (p === '/testing-sessions') return json(200, { sessions: fake.sessions });
    if (/\/testing-assessments\/[^/]+\/start$/.test(p)) { fake.posts.push({ path: 'testing-start', url: p }); return json(201, { attemptId: 'tatt-1', topicName: 'Linked Lists', difficulty: 'HARD', questions: [{ id: 'tq1', questionType: 'SHORT_ANSWER', question: 'Test question', maxScore: 2 }] }); }
    if (/\/exam\/state$/.test(p)) return json(200, fake.state);
    if (/\/exam\/start$/.test(p)) { fake.attemptStatus = 'in_progress'; return json(fake.startStatus, fake.startBody || { resumed: false, ...attemptView() }); }
    if (p === '/exam-attempts/att-1' && req.method() === 'GET') return json(200, attemptView());
    if (/\/exam-attempts\/att-1\/answer$/.test(p)) { fake.puts.push(body); if (body.selectedAnswer === '' || body.answerText === '') delete fake.saved[body.questionId]; else fake.saved[body.questionId] = { selectedAnswer: body.selectedAnswer, answerText: body.answerText }; return json(200, { saved: true, answeredCount: Object.keys(fake.saved).length }); }
    if (/\/exam-attempts\/att-1\/visibility$/.test(p)) {
      fake.posts.push({ path: 'visibility', body });
      if (body.state === 'hidden') {
        if (fake.tab.warningState === 'NONE') { fake.tab = { tabSwitchCount: 1, warningState: 'PENDING', confirmationRequired: false }; return json(200, { submitted: false, tab: fake.tab }); }
        fake.attemptStatus = 'completed'; fake.result = resultObj({ submitReason: 'AUTO_SUBMITTED_TAB_SWITCH', autoSubmitted: true, percentage: 40, passed: false, outcome: 'NOT_PASSED', tabSwitchCount: 2, reviewAvailable: false, achievement: null, mastery: null, headline: 'Keep going', message: 'support', improvement: [] });
        return json(200, { submitted: true, tab: { ...fake.tab, tabSwitchCount: 2 }, result: fake.result });
      }
      if (fake.tab.warningState === 'PENDING') fake.tab = { ...fake.tab, confirmationRequired: true };
      return json(200, { submitted: false, tab: fake.tab });
    }
    if (/\/exam-attempts\/att-1\/tab-warning$/.test(p)) {
      fake.posts.push({ path: 'tab-warning', body });
      if (body.choice === 'CONTINUE') { fake.tab = { tabSwitchCount: 1, warningState: 'ACCEPTED', confirmationRequired: false }; return json(200, { submitted: false, tab: fake.tab }); }
      fake.attemptStatus = 'completed'; fake.result = resultObj({ submitReason: 'AUTO_SUBMITTED_TAB_SWITCH_CONFIRMATION_DECLINED', autoSubmitted: true, percentage: 40, passed: false, outcome: 'NOT_PASSED', reviewAvailable: false, achievement: null, mastery: null, improvement: [], message: 'support', headline: 'Keep going' });
      return json(200, { submitted: true, tab: fake.tab, result: fake.result });
    }
    if (/\/exam-attempts\/att-1\/submit$/.test(p)) { fake.posts.push({ path: 'submit', body }); fake.attemptStatus = 'completed'; return json(200, fake.result); }
    if (/\/exam-attempts\/[^/]+\/result$/.test(p)) return json(200, fake.result);
    if (/\/exam-attempts\/[^/]+\/review$/.test(p)) return json(200, fake.review);
    if (p.includes('/activity') || /\/follow-up$/.test(p)) return json(200, {});
    return json(404, {});
  });
}

async function main() {
  const browser = await chromium.launch();
  const page = await (await browser.newContext()).newPage();
  const pageErrors: string[] = [];
  const dialogs: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss(); });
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
  const hide = (v: boolean) => page.evaluate(`Object.defineProperty(document, 'hidden', { configurable: true, get: function () { return ${v}; } }); document.dispatchEvent(new Event('visibilitychange'));`);
  const reset = () => { fake.state = baseState(); fake.attemptStatus = 'in_progress'; fake.deadline = Date.now() + 3600000; fake.saved = {}; fake.calls.length = 0; fake.puts.length = 0; fake.posts.length = 0; fake.tab = { tabSwitchCount: 0, warningState: 'NONE', confirmationRequired: false }; fake.result = resultObj(); fake.startStatus = 201; fake.startBody = null; };

  // ===== 1. hub card: locked =====
  reset();
  fake.state = baseState({ unlocked: false, canStart: false, missing: ['a', 'b', 'c'], prerequisites: { easy: { required: 80, best: 60, met: false }, medium: { required: 85, best: null, met: false }, hard: { submitted: false, best: null, met: false } }, availability: null, rules: rulesObj });
  await openHub();
  const lockedText = await text('#examCard');
  check(/Topic Final Test/i.test(lockedText) && /Final Test/.test(lockedText) && /Locked/.test(lockedText), 'locked: the hub shows a Final Test card marked Locked');
  check(/Easy assessment: 80% or above \(your best: 60%\)/.test(lockedText) && /Medium assessment: 85% or above/.test(lockedText) && /Hard assessment: complete and submit one attempt/.test(lockedText), 'locked: it lists which prerequisites are incomplete, with the student\'s best score');
  check((await page.evaluate(() => document.querySelectorAll('#examStartBtn, #examResumeBtn').length)) === 0, 'locked: there is no Start button');
  check((await page.evaluate(() => document.querySelectorAll('#assessHubLevels [data-start-difficulty]').length)) === 3, 'the Easy / Medium / Hard levels above are unchanged');

  // ===== 2. unlocked card + rules dialog =====
  reset(); await openHub();
  const unl = await text('#examCard');
  check(/Unlocked/.test(unl) && /25 questions, about 60 minutes \(set from the questions' difficulty\), pass mark 80%/.test(unl) && /Attempts used: 0 of 3/.test(unl), 'unlocked: 25 questions, 60 minutes, pass mark 80 %, attempts 0 of 3');
  check(/Coding questions are not available yet/.test(unl), 'a clear notice that coding questions are not available yet');
  await page.evaluate(() => (document.getElementById('examStartBtn') as any).click());
  check(await visible('examIntroModal'), 'Start Exam opens the rules dialog');
  const intro = await text('#examIntroBody');
  check(/25 questions/.test(intro) && /60-minute timer/.test(intro) && /80%/.test(intro) && /3 attempts/.test(intro) && /second time the exam is submitted immediately/.test(intro) && /automatically/.test(intro), 'the rules dialog explains questions, timer, pass mark, attempts, autosave and the tab rule');
  check(await page.evaluate(() => (document.getElementById('examIntroStart') as any).disabled), 'Start stays disabled until the rules are acknowledged');
  await page.evaluate(() => (document.getElementById('examIntroAck') as any).click());
  check(!(await page.evaluate(() => (document.getElementById('examIntroStart') as any).disabled)), 'ticking the box enables Start');

  // ===== 3. the exam screen =====
  await page.evaluate(() => (document.getElementById('examIntroStart') as any).click()); await sleep(400);
  check(await visible('examView') && !(await visible('examIntroModal')), 'the exam screen opens');
  check(/^(59|60):\d\d$/.test(await text('#examTimer')), 'the timer shows ~60:00, taken from the server deadline');
  check((await page.evaluate(() => document.querySelectorAll('#examChips .exam-chip').length)) === 25 && /Question 1 of 25/.test(await text('#examCounter')), '25 question buttons for navigation; "Question 1 of 25"');
  check(/Question \d+ text/.test(await text('#examQuestionText')) && (await page.evaluate(() => document.querySelectorAll('#examAnswerArea .exam-option').length)) === 4, 'an MCQ shows its question and four options');
  const pageHtml = await page.content();
  check(!/correctAnswer|expectedConcepts|explanation/i.test(await page.evaluate(() => document.getElementById('examView')!.innerHTML)), 'the exam screen contains no answer key, key points or explanation');
  void pageHtml;

  // MCQ choose / change / clear
  await page.evaluate(() => (document.querySelectorAll('#examAnswerArea .exam-option')[1] as any).click()); await sleep(250);
  check(fake.puts.length >= 1 && fake.puts[0].questionId === 'q0' && fake.puts[0].selectedAnswer === 'B' && typeof fake.puts[0].rev === 'number' && typeof fake.puts[0].answeredAt === 'number', 'choosing an option autosaves it (question, letter, rev, server-time estimate)');
  check((await page.evaluate(() => document.querySelectorAll('#examChips .exam-chip')[0].className)).includes('bg-brand-500'), 'the question button turns to "answered"');
  await page.evaluate(() => (document.querySelectorAll('#examAnswerArea .exam-option')[2] as any).click()); await sleep(250);
  check(fake.saved.q0.selectedAnswer === 'C', 'the answer can be changed before submission');
  await page.evaluate(() => { const b = Array.from(document.querySelectorAll('#examAnswerArea button')).find((x: any) => /Clear/.test(x.textContent)) as any; b.click(); }); await sleep(250);
  check(fake.saved.q0 === undefined, 'and cleared');
  await page.evaluate(() => (document.querySelectorAll('#examAnswerArea .exam-option')[0] as any).click()); await sleep(250);

  // navigation + written answers
  await page.evaluate(() => (document.querySelectorAll('#examChips .exam-chip')[15] as any).click()); await sleep(100);
  check(/Question 16 of 25/.test(await text('#examCounter')) && /Short answer/.test(await text('#examTypeTag')) && (await page.evaluate(() => !!document.getElementById('examTextAnswer'))), 'jumping to question 16 shows a short-answer text area');
  const putsBefore = fake.puts.length;
  await page.evaluate(() => { const t = document.getElementById('examTextAnswer') as any; t.value = 'alpha concept'; t.dispatchEvent(new Event('input')); t.value = 'alpha concept and beta'; t.dispatchEvent(new Event('input')); });
  check(/22 \/ 5000/.test(await text('#examAnswerArea')), 'a character counter (limit 5000)');
  await sleep(1100);
  check(fake.puts.length === putsBefore + 1 && fake.puts[fake.puts.length - 1].answerText === 'alpha concept and beta', 'typing is autosaved after a short pause (one request, not one per keystroke)');
  await page.evaluate(() => (document.getElementById('examNextBtn') as any).click()); await sleep(100);
  await page.evaluate(() => (document.getElementById('examPrevBtn') as any).click()); await sleep(100);
  check(await page.evaluate(() => (document.getElementById('examTextAnswer') as any).value) === 'alpha concept and beta', 'Next / Previous keep the written answer');
  await page.evaluate(() => (document.querySelectorAll('#examChips .exam-chip')[20] as any).click()); await sleep(100);
  check(/Problem solving/.test(await text('#examTypeTag')), 'problem-solving questions use a text area too');

  // ===== 4. refresh keeps the attempt: the server restores answers and timer =====
  fake.calls.length = 0;
  await page.reload(); await page.waitForLoadState('domcontentloaded');
  await page.evaluate(() => { (window as any).getAuthToken = () => 'test-token'; for (const k of ['dsa', 'oop', 'spl', 'os', 'ca', 'dbms']) courseIdCache[k] = 'course-' + k; ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined; });
  fake.state = baseState({ activeAttempt: { id: 'att-1', remainingMs: 3000000 } });
  await openHub();
  check(/An exam is in progress/.test(await text('#examCard')) && (await page.evaluate(() => !!document.getElementById('examResumeBtn'))), 'after a refresh the hub offers "Resume exam" (no new attempt)');
  await page.evaluate(() => (document.getElementById('examResumeBtn') as any).click()); await sleep(400);
  check(await visible('examView') && /^(59|60):\d\d$/.test(await text('#examTimer')), 'resuming shows the server\'s remaining time, not a reset');
  check((await page.evaluate(() => document.querySelectorAll('#examChips .exam-chip.bg-brand-500').length)) === 2, 'answered questions (the MCQ and the written answer) are restored from the server');

  // ===== 5. tab switching =====
  fake.posts.length = 0;
  await page.evaluate(`window.dispatchEvent(new Event('pagehide'))`); await hide(true); await sleep(500);
  check(fake.posts.length === 0, 'a reload (pagehide first) is NOT reported as a tab switch');
  await page.evaluate(`window.dispatchEvent(new Event('pageshow'))`); await hide(false); await sleep(100);
  fake.posts.length = 0;
  await hide(true); await sleep(600);
  check(fake.posts.length === 1 && fake.posts[0].path === 'visibility' && fake.posts[0].body.state === 'hidden' && !!fake.posts[0].body.eventId, 'first tab switch: reported to the server with an event id');
  check(!(await visible('examTabModal')), 'nothing is shown while the tab is hidden');
  await hide(false); await sleep(500);
  check(await visible('examTabModal'), 'on return the confirmation dialog appears');
  check(/Are you sure you want to continue the exam\?/.test(await text('#examTabTitle')) && /You left the exam tab\. If you leave again, your exam will be automatically submitted\./.test(await text('#examTabMessage')) && /YES - Continue Exam/.test(await text('#examTabYes')) && /NO - Submit Exam/.test(await text('#examTabNo')), 'the dialog has the approved wording and buttons');
  await page.evaluate(() => (document.getElementById('examTabYes') as any).click()); await sleep(400);
  check(!(await visible('examTabModal')) && fake.posts.some((p: any) => p.path === 'tab-warning' && p.body.choice === 'CONTINUE') && await visible('examView'), 'YES: the dialog closes and the exam continues');
  await hide(true); await sleep(600); // second leave
  check(await visible('examResultView') && !(await visible('examView')), 'second tab switch: the exam is submitted and the result is shown');
  check(/left the exam tab a second time/.test(await text('#examResultView')), 'the result says why it was submitted');
  await hide(false);

  // after the exam ended, hidden events are ignored (Topic Assessments have no such rule)
  fake.posts.length = 0;
  await hide(true); await sleep(500); await hide(false);
  check(fake.posts.length === 0, 'once the exam is over, leaving the tab reports nothing');
  await openHub();
  fake.posts.length = 0;
  await hide(true); await sleep(500); await hide(false);
  check(fake.posts.length === 0, 'in the Topic Assessment hub, hiding the tab is not reported at all');

  // NO answer
  reset(); fake.state = baseState(); await openHub();
  await page.evaluate(() => (document.getElementById('examStartBtn') as any).click());
  await page.evaluate(() => (document.getElementById('examIntroAck') as any).click());
  await page.evaluate(() => (document.getElementById('examIntroStart') as any).click()); await sleep(400);
  await hide(true); await sleep(600); await hide(false); await sleep(500);
  await page.evaluate(() => (document.getElementById('examTabNo') as any).click()); await sleep(400);
  check(await visible('examResultView') && /chose to submit/.test(await text('#examResultView')), 'NO: the exam is submitted and the result says "you chose to submit"');

  // ===== 6. manual submit =====
  reset(); await openHub();
  await page.evaluate(() => (document.getElementById('examStartBtn') as any).click());
  await page.evaluate(() => (document.getElementById('examIntroAck') as any).click());
  await page.evaluate(() => (document.getElementById('examIntroStart') as any).click()); await sleep(400);
  await page.evaluate(() => (document.querySelectorAll('#examAnswerArea .exam-option')[0] as any).click()); await sleep(250);
  await page.evaluate(() => (document.getElementById('examSubmitBtn') as any).click());
  check(await visible('examSubmitModal') && /answered 1 of 25 questions\. The 24 unanswered questions will score 0/.test(await text('#examSubmitBody')), 'Submit asks for confirmation and states the answered / unanswered counts');
  await page.evaluate(() => { const b = Array.from(document.querySelectorAll('#examSubmitModal button')).find((x: any) => /Keep working/.test(x.textContent)) as any; b.click(); });
  check(!(await visible('examSubmitModal')) && await visible('examView'), '"Keep working" returns to the exam');
  await page.evaluate(() => (document.getElementById('examSubmitBtn') as any).click());
  await page.evaluate(() => { const b = Array.from(document.querySelectorAll('#examSubmitModal button')).find((x: any) => /Submit now/.test(x.textContent)) as any; b.click(); }); await sleep(500);
  const sub = fake.posts.find((p: any) => p.path === 'submit');
  check(!!sub && sub.body.answers.length === 25 && sub.body.answers.find((a: any) => a.questionId === 'q0').selectedAnswer === 'A', 'confirming submits every answer in one request');

  // ===== 7. result screens =====
  const res = await page.evaluate(() => document.getElementById('examResultView')!.textContent!.replace(/\s+/g, ' '));
  check(await visible('examResultView') && /Topic mastery exam passed/.test(res) && /Topic Master/.test(res) && /Congratulations! You've successfully mastered this topic\. Your hard work and dedication paid off\./.test(res), 'a pass: the achievement screen with "Topic Master" and the approved message');
  check(/Linked Lists/.test(res) && /100%/.test(res) && /Correct\s*25/.test(res) && /Incorrect\s*0/.test(res) && /Not answered\s*0/.test(res), 'topic name, percentage and correct / incorrect / not answered counts');
  check(/Performance by question type/.test(res) && /Performance by subtopic/.test(res) && /Updated mastery: 50% -> 80%/.test(res), 'performance by type and subtopic, and the updated mastery');
  check(await page.evaluate(() => !!document.getElementById('examReviewBtn')), 'a pass offers "Review Answers & Solutions"');
  // fail
  fake.result = failResult();
  await page.evaluate(() => (window as any).openExamResult('att-1')); await sleep(300);
  const fres = await page.evaluate(() => document.getElementById('examResultView')!.textContent!.replace(/\s+/g, ' '));
  check(!/Topic Master|mastered this topic|Congratulations/.test(fres) && /Keep going/.test(fres) && /making progress/.test(fres), 'below 80 %: an encouraging message, no mastery claim and no achievement');
  check(/Areas to improve/.test(fres) && /Revisit "Deletion"/.test(fres) && /Automatic feedback computed from your results/.test(fres), 'improvement areas, labelled as automatic feedback');
  check(/Attempts used: 1\. Remaining: 2\. You can retake the exam now\./.test(fres) && /open after you pass, or after you have used all of your attempts/.test(fres), 'retake information and why the answers are not shown yet');
  check(!(await page.evaluate(() => !!document.getElementById('examReviewBtn'))), 'a fail with attempts left offers no review button');
  // expired
  fake.result = { attemptId: 'att-1', status: 'expired', submitReason: 'EXPIRED_EMPTY', notice: 'No answers were saved before the exam ended, so it was not scored and did not use one of your attempts.', reviewAvailable: false };
  await page.evaluate(() => (window as any).openExamResult('att-1')); await sleep(300);
  check(/Not scored/.test(await text('#examResultView')) && /did not use one of your attempts/.test(await text('#examResultView')) && !/Topic Master/.test(await text('#examResultView')), 'an empty expiry is shown as not scored');

  // ===== 8. review =====
  fake.result = resultObj();
  await page.evaluate(() => (window as any).openExamResult('att-1')); await sleep(300);
  await page.evaluate(() => (document.getElementById('examReviewBtn') as any).click()); await sleep(400);
  check(await visible('examReviewView') && (await page.evaluate(() => document.querySelectorAll('#examReviewView .exam-review-q').length)) === 2, 'the review lists each question');
  const rtext = await text('#examReviewView');
  check(/Review Answers & Solutions/.test(rtext) && /Marks: 1 of 1/.test(rtext) && /Marks: 5 of 5/.test(rtext) && /Correct answer/.test(rtext) && /Because one\./.test(rtext), 'each question shows marks, the correct answer and the explanation');
  check(/Worked solution/.test(rtext) && /Do A\./.test(rtext) && (await page.evaluate(() => document.querySelectorAll('#examReviewView .review-solution-status').length)) >= 2 && !/Instructor-verified/.test(rtext), 'solutions are labelled Unverified and none is shown as instructor-verified');
  check(/not reviewed by an instructor/.test(rtext), 'the page states that unverified content was not reviewed by an instructor');

  // ===== 9. server-side expiry =====
  reset(); fake.deadline = Date.now() + 2500; await openHub();
  await page.evaluate(() => (document.getElementById('examStartBtn') as any).click());
  await page.evaluate(() => (document.getElementById('examIntroAck') as any).click());
  await page.evaluate(() => (document.getElementById('examIntroStart') as any).click()); await sleep(500);
  await page.evaluate(() => (document.querySelectorAll('#examAnswerArea .exam-option')[0] as any).click());
  await sleep(2600);
  check(/Time is up/.test(await text('#examEndingBanner')) && (await page.evaluate(() => (document.getElementById('examSubmitBtn') as any).disabled)), 'when the deadline passes the screen says time is up and stops accepting input');
  fake.attemptStatus = 'completed'; fake.result = resultObj({ submitReason: 'AUTO_SUBMITTED_TIMEOUT', autoSubmitted: true, percentage: 20, passed: false, outcome: 'NOT_PASSED', reviewAvailable: false, achievement: null, mastery: null, improvement: [], message: 'support', headline: 'Keep going' });
  await sleep(2200);
  check(await visible('examResultView') && /time limit ended/.test(await text('#examResultView')), 'the client then shows the SERVER\'s auto-submitted result (it never grades anything itself)');

  // ===== 10. unavailable / blocked states =====
  reset(); fake.state = baseState({ canStart: false, blocked: { code: 'COOLDOWN', message: 'wait' }, attempts: { used: 1, remaining: 2, passed: false, bestPercentage: 60, achievementTitle: null, availableAt: new Date(Date.now() + 3600000).toISOString() }, lastAttempt: { id: 'att-1', percentage: 60, passed: false, submittedAt: new Date().toISOString() } });
  await openHub();
  check(/You can retake the exam after/.test(await text('#examCard')) && (await page.evaluate(() => !document.getElementById('examStartBtn'))) && (await page.evaluate(() => !!document.getElementById('examLastResultBtn'))), 'cooldown: shows when the retake opens, no Start button, a link to the last result');
  fake.state = baseState({ eligible: false });
  await openHub();
  check(/has not been published/.test(await text('#examCard')) && (await text('#examCard')).indexOf('Start exam') < 0, 'a topic without a Final Test still shows the Final Test card as not yet published (no start button)');

  // ===== 11. Final Test placement, and a Developer's testing grant shown on the topic page itself =====
  reset(); fake.state = baseState({ unlocked: false, canStart: false, missing: ['a'], prerequisites: { easy: { required: 80, best: 90, met: true }, medium: { required: 85, best: 60, met: false }, hard: { submitted: false, best: null, met: false } } });
  fake.hardLocked = true; fake.sessions = []; await openHub();
  const order = await page.evaluate(() => { const l = document.getElementById('assessHubLevels'), c = document.getElementById('examCard'); return !!l && !!c && !!(l.compareDocumentPosition(c) & 4); });
  check(order && /Linked Lists Final Test/.test(await text('#examCard')) && /Locked/.test(await text('#examCard')), 'the topic\'s Final Test is shown directly below Easy / Medium / Hard, by name, even while locked');
  check((await page.evaluate(() => document.querySelectorAll('.cx-topic-testing').length)) === 0, 'without a grant nothing is shown as unlocked for testing');
  fake.sessions = [{ overrideId: 'ov1', courseCode: 'DSA', scopeType: 'TOPIC_ASSESSMENT', topicId: 'topic-1', topicName: 'Linked Lists', difficulty: 'HARD', maxSessions: 1, sessionsUsed: 0, status: 'ACTIVE', expiresAt: new Date(Date.now() + 3600000).toISOString(), canStart: true, openAttemptId: null },
    { overrideId: 'ov2', courseCode: 'DSA', scopeType: 'TOPIC_ASSESSMENT', topicId: 'other-topic', topicName: 'Trees', difficulty: 'MEDIUM', maxSessions: 1, sessionsUsed: 0, status: 'ACTIVE', expiresAt: new Date(Date.now() + 3600000).toISOString(), canStart: true, openAttemptId: null }];
  await openHub(); await sleep(300);
  const tg = await page.evaluate(() => Array.from(document.querySelectorAll('.cx-topic-testing')).map((n: any) => ({ level: n.getAttribute('data-testing-level'), text: n.textContent.replace(/\s+/g, ' ').trim(), inHard: !!n.closest('.hub-card')?.querySelector('[data-start-difficulty="HARD"]') })));
  check(tg.length === 1 && tg[0].level === 'HARD' && tg[0].inHard && /Unlocked for testing - not counted/.test(tg[0].text) && /Start testing session/.test(tg[0].text), 'a grant for THIS topic\'s Hard level appears on the Hard level of the topic page, marked "not counted" (a grant for another topic does not)');
  check((await page.evaluate(() => (document.querySelector('#assessHubLevels [data-start-difficulty="HARD"]') as any).disabled)), 'the official Hard button stays locked: testing access does not unlock anything officially');
  await page.evaluate(() => (document.querySelector('.cx-topic-testing button') as any).click()); await sleep(400);
  check(fake.posts.some((x: any) => x.path === 'testing-start' && /testing-assessments\/ov1\/start/.test(x.url)), 'the Start testing session button starts that grant\'s testing attempt');
  check((await page.evaluate(() => !!document.getElementById('cxTestBanner'))) && /not counted/i.test(await text('#cxTestBanner')), 'the testing screen says the attempt is not counted');
  fake.sessions = []; fake.hardLocked = false;

  check(pageErrors.length === 0, 'no uncaught page errors', pageErrors.join(' | '));
  check(dialogs.length === 0, 'no unexpected alert dialogs', dialogs.join(' | '));
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed (full topic exam UI, real Chromium)`);
  process.exit(failed > 0 ? 1 : 0);
}
main().catch((e) => { console.log('FAIL (crash): ' + (e instanceof Error ? e.stack : e)); process.exit(1); });
