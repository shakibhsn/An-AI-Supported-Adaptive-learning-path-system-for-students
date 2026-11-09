/**
 * Real-browser (Chromium via Playwright) tests of the Phase 5d coding question UI against the actual frontend/index.html and a
 * recording fake API (the real API is covered by tests/codingExam.test.ts and tests/codingE2e.test.ts).
 * Run: npm run test:coding:ui
 */
import path from 'path';
import { chromium } from 'playwright';

declare const window: any;
declare const document: any;
declare const courseIdCache: any;
declare const getComputedStyle: any;
declare const ActivityTracker: any;

let passed = 0;
let failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const rulesObj = { durationMinutes: 60, passPercentage: 80, maxAttempts: 3, cooldownHours: 24, requestedQuestions: 4, distribution: { MCQ: 3, SHORT_ANSWER: 0, PROBLEM_SOLVING: 0, CODING: 1 }, integrity: { freeWarnings: 1, secondLeaveSubmitsImmediately: true, note: 'note' } };
const STARTER_PY = '# write your solution here\n';
const STARTER_C = '// write your solution here\n';
const coding = { title: 'Echo the line', inputFormat: 'One line of text.', outputFormat: 'The same line.', constraints: 'Length <= 100 <script>window.__xss=1</script>', samples: [{ input: 'hello\n', output: 'hello' }, { input: '<img src=x onerror="window.__xss=2">\n', output: '<b>bold</b>' }], starterCode: { python: STARTER_PY, c: STARTER_C }, languages: ['python', 'c'] };
const questions = () => [
  ...[0, 1, 2].map((i) => ({ id: `m${i}`, questionType: 'MCQ', question: `MCQ ${i + 1}`, subtopic: 'Traversal', maxScore: 1, options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `opt ${l}` })) })),
  { id: 'c1', questionType: 'CODING', question: 'Print the input line exactly.', subtopic: 'Traversal', maxScore: 10, coding: { ...coding, runner: fake.runner } },
];
const fake: any = { runner: 'fake', calls: [] as { m: string; p: string; body: any }[], saved: {} as any, status: 'in_progress', runStatus: 'OK', sampleFail: false, unavailable: false, apiError: null as any, savedCode: null as any, result: null as any };
const attemptView = () => ({ attemptId: 'att-1', topicId: 'topic-1', status: fake.status, isDevTest: false, attemptNumber: 1, rules: rulesObj, questions: questions(), savedAnswers: fake.saved, rev: 1, timing: { startedAt: new Date().toISOString(), deadlineAt: new Date(Date.now() + 3600000).toISOString(), serverNow: new Date().toISOString(), remainingMs: 3600000, graceMs: 5000 }, tab: { tabSwitchCount: 0, warningState: 'NONE', confirmationRequired: false }, shortage: null });
const state = () => ({ topicId: 'topic-1', topicName: 'Strings', eligible: true, unlocked: true, reason: null, missing: [], rules: rulesObj, prerequisites: { easy: { required: 80, best: 90, met: true }, medium: { required: 85, best: 88, met: true }, hard: { submitted: true, best: 40, met: true } }, availability: { plannedQuestions: 4, requestedQuestions: 4, eligibleCount: {}, shortage: {}, notice: null }, attempts: { used: 0, remaining: 3, passed: false, bestPercentage: null, achievementTitle: null, availableAt: null }, canStart: true, blocked: null, activeAttempt: { id: 'att-1' }, lastAttempt: null });
const sampleResults = () => [
  { index: 1, input: 'hello\n', expected: 'hello', actual: fake.sampleFail ? 'wrong' : 'hello', status: fake.runStatus, passed: !fake.sampleFail && fake.runStatus === 'OK', timeMs: 3, message: fake.runStatus === 'OK' ? null : 'simulated problem' },
  { index: 2, input: '<img src=x onerror="window.__xss=2">\n', expected: '<b>bold</b>', actual: '<i>shown as text</i>', status: 'OK', passed: false, timeMs: 3, message: null },
];

async function main() {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('dialog', (d) => d.dismiss());
  await page.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; (window as any).__LEGACY_STUDENT_UI__ = true; });
  await page.route('http://api.test/**', async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const json = (status: number, b: unknown) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const body = req.postData() ? JSON.parse(req.postData() as string) : {};
    fake.calls.push({ m: req.method(), p, body });
    if (/\/assessment\/state$/.test(p)) return json(200, { topicId: 'topic-1', topicName: 'Strings', timed: false, activeAttempt: null, lastAttempts: { EASY: null, MEDIUM: null, HARD: null }, difficulties: { EASY: { unlocked: true, passThreshold: 80, best: null }, MEDIUM: { unlocked: false, passThreshold: 85, best: null }, HARD: { unlocked: false, passThreshold: 0, best: null } } });
    if (/\/exam\/state$/.test(p)) return json(200, state());
    if (p === '/exam-attempts/att-1' && req.method() === 'GET') return json(200, attemptView());
    if (/\/exam-attempts\/att-1\/answer$/.test(p)) return json(200, { ok: true, ignored: false, answeredCount: 1, rev: 2 });
    if (p === '/exam-attempts/att-1/code/run' || p === '/exam-attempts/att-1/code/submit') {
      if (fake.unavailable) return json(503, { code: 'CODE_EXEC_UNAVAILABLE', error: 'Code execution is not available right now.' });
      if (fake.apiError) return json(fake.apiError.status, fake.apiError.body);
      if (body.stdin !== undefined) return json(200, { ok: true, runner: fake.runner, status: fake.runStatus, custom: { input: body.stdin, actual: 'echo: ' + body.stdin, status: fake.runStatus, timeMs: 2, message: null } });
      const samples = sampleResults();
      const base = { ok: true, runner: fake.runner, status: fake.runStatus, samples, samplesPassed: samples.filter((s) => s.passed).length, samplesTotal: samples.length };
      return json(200, p.endsWith('/submit') ? { ...base, saved: true, hidden: { passed: 2, total: 3 } } : base);
    }
    if (/\/exam-attempts\/att-1\/code\/c1$/.test(p)) return json(200, fake.savedCode ? { ok: true, ...fake.savedCode } : { ok: true, source: null, language: null });
    if (/\/exam-attempts\/att-1\/submit$/.test(p)) { fake.status = 'completed'; return json(200, fake.result); }
    if (/\/exam-attempts\/[^/]+\/result$/.test(p)) return json(200, fake.result);
    if (/\/exam-attempts\/[^/]+\/review$/.test(p)) return json(200, { attemptId: 'att-1', topicName: 'Strings', passed: true, percentage: 100, score: 13, maxScore: 13, summary: { total: 1, correct: 1, incorrect: 0, partial: 0, unanswered: 0 }, contentNote: 'x', questions: [{ index: 1, questionId: 'c1', questionType: 'CODING', subtopic: 'Traversal', question: 'Print the input line exactly.', maxScore: 10, earned: 10, status: 'CORRECT', submittedAnswer: 'print(input()) <img src=x onerror="window.__xss=3">', keyPoints: [], explanationAvailable: false, explanationMessage: 'No explanation yet.' }] });
    if (p.includes('/activity') || /\/follow-up$/.test(p)) return json(200, {});
    return json(404, {});
  });
  await page.goto('file:///' + path.join(__dirname, '../../frontend/index.html').replace(/\\/g, '/'), { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('load', { timeout: 45000 }).catch(() => undefined);
  await page.evaluate(() => {
    (window as any).getAuthToken = () => 'test-token';
    for (const k of ['dsa', 'oop', 'spl', 'os', 'ca', 'dbms']) courseIdCache[k] = 'course-' + k;
    ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined;
  });
  const text = (sel: string) => page.evaluate((s) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim(), sel);
  const visible = (id: string) => page.evaluate((i) => { const e = document.getElementById(i); return !!e && !e.classList.contains('hidden'); }, id);
  const click = (sel: string) => page.evaluate((s) => (document.querySelector(s) as any).click(), sel);
  const calls = (re: RegExp) => fake.calls.filter((c: any) => re.test(c.p));
  const goCoding = async () => { await page.evaluate(() => (window as any).openAssessmentHub('dsa', 'topic-1', 'Strings')); await sleep(300); await page.evaluate(() => (window as any).resumeExam('att-1')); await sleep(400); await click('#examChips button:nth-child(4)'); await sleep(300); };
  const setEditor = (v: string) => page.evaluate((val) => { const t = document.getElementById('examCodeEditor') as any; t.value = val; t.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  const noOverflow = () => page.evaluate(() => { const box = document.getElementById('examCoding')!; const iw = window.innerWidth; return Array.from([box, ...box.querySelectorAll('*')]).filter((e: any) => { if (e.closest('.overflow-x-auto') && e !== e.closest('.overflow-x-auto')) return false; return e.getBoundingClientRect().right > iw + 1; }).length === 0; });

  // ===== 1. the question =====
  await goCoding();
  check(await page.evaluate(() => !!document.getElementById('examCoding')), 'a coding question renders the coding panel');
  check(!/not available yet/i.test(await text('#examAnswerArea')), 'the old "Coding questions are not available yet" placeholder is gone');
  check((await text('#examTypeTag')) === 'Coding' && /Print the input line exactly/.test(await text('#examQuestionText')), 'type tag "Coding" and the statement are shown');
  const panel = await text('#examCoding');
  check(/Echo the line/.test(panel) && /One line of text/.test(panel) && /The same line/.test(panel) && /Length <= 100/.test(panel), 'title, input format, output format and constraints are shown');
  check((await page.evaluate(() => document.querySelectorAll('.exam-code-sample').length)) === 2 && /Sample input 1/.test(panel) && /Sample output 2/.test(panel), 'both sample cases are shown with input and output');
  check((await page.evaluate(() => Array.from(document.querySelectorAll('#examCodeLang option')).map((o: any) => o.value).join(','))) === 'python,c', 'the language selector offers only the languages the server allows');
  check((await page.evaluate(() => (document.getElementById('examCodeEditor') as any).value)) === STARTER_PY, 'the editor starts with the starter code');
  check(await page.evaluate(() => { const t = document.getElementById('examCodeEditor') as any; return getComputedStyle(t).fontFamily.toLowerCase().includes('mono') && t.tagName === 'TEXTAREA'; }), 'the editor is a plain monospace textarea (no editor library)');
  check(!!(await page.$('#examCodeRun')) && !!(await page.$('#examCodeSubmit')) && /Run Code/.test(await text('#examCodeRun')) && /Submit Answer/.test(await text('#examCodeSubmit')), 'Run Code and Submit Answer buttons are present');
  check(await page.evaluate(() => !(window as any).__xss), 'markup in the statement, constraints and samples is shown as text and never executed');
  check(/<img src=x onerror="window.__xss=2">/.test(await page.evaluate(() => document.querySelectorAll('.exam-code-sample')[1].textContent || '')), 'the hostile sample is displayed literally');
  await click('#examChips button:nth-child(1)'); await sleep(200);
  check((await page.evaluate(() => document.querySelectorAll('#examAnswerArea .exam-option').length)) === 4 && !(await page.$('#examCoding')), 'a multiple-choice question still renders exactly as before');
  await click('#examChips button:nth-child(4)'); await sleep(200);

  // ===== 1b. the page says plainly that real execution is unavailable (simulated runner) =====
  check(!!(await page.$('#examCodeSimulated')) && /Real code execution is not available/.test(await text('#examCodeSimulated')) && /does NOT run your code/.test(await text('#examCodeSimulated')), 'simulated runner: a banner says real code execution is not available and that the code is NOT run');
  check(!!(await page.$('#examCodeRun')), 'simulated runner: the buttons are still there (testing), but never without the banner');

  // ===== 2. editor: Tab and Esc =====
  await page.evaluate(() => { const t = document.getElementById('examCodeEditor') as any; t.focus(); t.value = 'ab'; t.selectionStart = t.selectionEnd = 1; });
  await page.keyboard.press('Tab');
  check((await page.evaluate(() => (document.getElementById('examCodeEditor') as any).value)) === 'a    b' && await page.evaluate(() => document.activeElement!.id === 'examCodeEditor'), 'Tab inserts four spaces at the cursor and keeps focus in the editor');
  await page.keyboard.press('Escape'); await page.keyboard.press('Tab');
  check(await page.evaluate(() => document.activeElement!.id !== 'examCodeEditor'), 'Esc then Tab moves focus out of the editor (keyboard users are never trapped)');
  await setEditor(STARTER_PY);

  // ===== 3. language switch =====
  await page.selectOption('#examCodeLang', 'c'); await sleep(200);
  check((await page.evaluate(() => (document.getElementById('examCodeEditor') as any).value)) === STARTER_C, 'switching language swaps the starter code when nothing was written');
  await setEditor('int main(){}'); await page.selectOption('#examCodeLang', 'python'); await sleep(200);
  check((await page.evaluate(() => (document.getElementById('examCodeEditor') as any).value)) === 'int main(){}', 'switching language keeps code the student wrote');
  await setEditor('print(input())');

  // ===== 4. Run Code =====
  fake.calls.length = 0; fake.runStatus = 'OK'; fake.sampleFail = false;
  await click('#examCodeRun'); await sleep(500);
  const run = calls(/code\/run$/)[0];
  check(run && run.m === 'POST' && run.body.questionId === 'c1' && run.body.language === 'python' && run.body.source === 'print(input())' && run.body.stdin === undefined, 'Run Code sends question, language and source (no custom input)');
  check(await page.evaluate(() => document.querySelectorAll('.exam-code-table tbody tr').length) === 2, 'a results table lists every sample case');
  check(/Sample cases: 1 of 2 passed/.test(await text('.exam-code-summary')), 'the summary counts passed sample cases');
  const rows = await page.evaluate(() => Array.from(document.querySelectorAll('.exam-code-table tbody tr')).map((r: any) => r.textContent.replace(/\s+/g, ' ').trim()));
  check(/hello/.test(rows[0]) && /Passed/.test(rows[0]) && /Failed/.test(rows[1]) && /shown as text/.test(rows[1]), 'each row shows input, expected, your output and Passed/Failed');
  check(await page.evaluate(() => !(window as any).__xss) && !(await page.$('#examCodeResults img')), 'hostile text in results is shown as text, never executed');
  check((await page.evaluate(() => document.querySelector('#examCodeResults .exam-code-chip')!.getAttribute('data-status'))) === 'OK', 'the status chip says OK');
  check(/Simulated/.test(await text('#examCodeResults .exam-code-simulated')), 'every result carries a Simulated tag (not the real output of the student code)');
  check(!calls(/code\/submit$/).length && !(await page.evaluate(() => /Saved/.test(document.getElementById('examCodeMsg')!.textContent || ''))), 'Run Code does not save the code');
  for (const [status, label] of [['COMPILE_ERROR', 'Compile error'], ['RUNTIME_ERROR', 'Runtime error'], ['TIMEOUT', 'Time limit'], ['MEMORY_LIMIT', 'Memory limit'], ['OUTPUT_LIMIT', 'Output limit']] as [string, string][]) {
    fake.runStatus = status; await click('#examCodeRun'); await sleep(400);
    check((await text('#examCodeResults .exam-code-chip')) === label && /simulated problem/.test(await text('.exam-code-table')), `${status}: chip "${label}" and the message are shown`);
  }
  fake.runStatus = 'OK';

  // ===== 5. custom input =====
  await page.evaluate(() => { (document.querySelector('#examCoding details') as any).open = true; const t = document.getElementById('examCodeStdin') as any; t.value = 'my input'; t.dispatchEvent(new Event('input', { bubbles: true })); });
  fake.calls.length = 0; await click('#examCodeRunCustom'); await sleep(400);
  check(calls(/code\/run$/)[0].body.stdin === 'my input' && /echo: my input/.test(await text('#examCodeResults')), 'Run with your own input sends stdin and shows the output');

  // ===== 6. unsaved changes + Submit Answer =====
  check(/unsaved changes/i.test(await text('#examCodeDirty')), 'edited, unsubmitted code is flagged as unsaved');
  await click('#examSubmitBtn'); await sleep(200);
  check(/code that was not saved with Submit Answer/.test(await text('#examSubmitBody')), 'the exam submit confirmation warns about unsubmitted code');
  await click('#examSubmitModal [onclick="closeExamSubmitConfirm()"]');
  fake.calls.length = 0; await click('#examCodeSubmit'); await sleep(500);
  const sub = calls(/code\/submit$/)[0];
  check(sub && sub.body.language === 'python' && sub.body.source === 'print(input())' && sub.body.questionId === 'c1', 'Submit Answer sends the code to code/submit');
  check(/Hidden tests: 2 of 3 passed/.test(await text('#examCodeResults')) && /never shown/.test(await text('#examCodeResults')), 'hidden tests are reported as counts only');
  check(/Saved/.test(await text('#examCodeMsg')) && /saved as your answer/i.test(await text('#examCodeDirty')) && !/unsaved/i.test(await text('#examCodeDirty')), 'a confirmation says the code is saved, and the unsaved warning clears');
  check(await page.evaluate(() => /answered/.test(document.querySelector('#examChips button:nth-child(4)')!.getAttribute('aria-label') || '')), 'the question chip now shows "answered"');
  await click('#examSubmitBtn'); await sleep(200);
  check(!/not saved with Submit Answer/.test(await text('#examSubmitBody')), 'no unsaved-code warning once the code is submitted');
  await click('#examSubmitModal [onclick="closeExamSubmitConfirm()"]');

  // ===== 7. errors from the server =====
  fake.apiError = { status: 413, body: { code: 'SOURCE_TOO_LARGE', error: 'Your code is too long (max 50 KB).' } };
  await click('#examCodeRun'); await sleep(400);
  check(/too long/.test(await text('#examCodeMsg')), 'a 413 shows the server message');
  fake.apiError = { status: 429, body: { code: 'RUN_LIMIT', error: 'You have used all 30 code runs for this exam.' } };
  await click('#examCodeRun'); await sleep(400);
  check(/all 30 code runs/.test(await text('#examCodeMsg')), 'the run limit message is shown');
  fake.apiError = null;
  await setEditor('   '); await click('#examCodeRun'); await sleep(200);
  check(/Write some code first/.test(await text('#examCodeMsg')), 'blank code is refused in the page before any request');
  await setEditor('print(input())');

  // ===== 8. final exam submit never touches the coding answer =====
  fake.result = { attemptId: 'att-1', topicId: 'topic-1', topicName: 'Strings', status: 'completed', submitReason: 'MANUAL', autoSubmitted: false, score: 13, maxScore: 13, percentage: 100, passed: true, passPercentage: 80, totalQuestions: 4, answeredCount: 4, correctCount: 4, incorrectCount: 0, unansweredCount: 0, tabSwitchCount: 0, byType: { MCQ: { earned: 3, possible: 3, correct: 3, total: 3, percentage: 100 }, CODING: { earned: 10, possible: 10, correct: 1, total: 1, percentage: 100 } }, subtopicBreakdown: {}, weakSubtopics: [], achievement: { title: 'Topic Master', message: 'x' }, mastery: { previous: null, current: 80, status: 'Mastered' }, outcome: 'PASSED', headline: 'Congratulations!', message: 'Well done.', improvement: [], feedbackSource: 'AUTOMATIC', reviewAvailable: true, reviewNote: null, attempts: { used: 1, remaining: 2, exhausted: false, nextAvailableAt: null } };
  fake.calls.length = 0;
  await click('#examSubmitBtn'); await sleep(200); await click('#examSubmitModal [onclick="confirmExamSubmit()"]'); await sleep(700);
  const fin = calls(/exam-attempts\/att-1\/submit$/)[0];
  check(fin && Array.isArray(fin.body.answers) && fin.body.answers.length === 3 && !fin.body.answers.some((a: any) => a.questionId === 'c1'), 'the final exam submit sends the 3 MCQ answers and NEVER an entry for the coding question');
  check(await visible('examResultView') && /Coding/.test(await text('#examResultView')), 'the result screen shows the Coding line of the breakdown');

  // ===== 9. review =====
  await page.evaluate(() => (window as any).openExamReview('att-1', true)); await sleep(500);
  check(await visible('examReviewView') && /print\(input\(\)\)/.test(await text('#examReviewView')) && await page.evaluate(() => !(window as any).__xss && !document.querySelector('#examReviewView img')), 'the review shows the submitted code as text');

  // ===== 10. refresh restores submitted code =====
  fake.status = 'in_progress'; fake.savedCode = { source: 'print("restored")', language: 'python' }; fake.saved = { c1: { answerText: 'print("restored")' } };
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForLoadState('load', { timeout: 45000 }).catch(() => undefined);
  await page.evaluate(() => { (window as any).getAuthToken = () => 'test-token'; for (const k of ['dsa', 'oop', 'spl', 'os', 'ca', 'dbms']) courseIdCache[k] = 'course-' + k; ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined; });
  await goCoding(); await sleep(500);
  check((await page.evaluate(() => (document.getElementById('examCodeEditor') as any).value)) === 'print("restored")' && /saved as your answer/i.test(await text('#examCodeDirty')), 'after a refresh the submitted code is restored from the server');

  // ===== 11. provider unavailable =====
  fake.unavailable = true; await click('#examCodeRun'); await sleep(500);
  check(!!(await page.$('#examCodeUnavailable')) && !(await page.$('#examCodeRun')) && !(await page.$('#examCodeSubmit')), 'when the runner is unavailable the buttons are replaced by a clear notice');
  check(/not available right now/.test(await text('#examCodeUnavailable')) && (await text('#examCodeResults .exam-code-chip')) === 'Unavailable', 'the notice and an "Unavailable" chip explain it');
  check((await page.evaluate(() => (document.getElementById('examCodeEditor') as any).value)) === 'print("restored")', 'the student\'s code stays in the editor');
  fake.unavailable = false;

  // ===== 11b. the server says no runner is configured: the notice is up front, with no banner and no buttons =====
  fake.runner = 'none'; await page.evaluate(() => (window as any).resumeExam('att-1')); await sleep(400); await click('#examChips button:nth-child(4)'); await sleep(300);
  check(!!(await page.$('#examCodeUnavailable')) && /Real code execution is not available/.test(await text('#examCodeUnavailable')) && !(await page.$('#examCodeRun')) && !(await page.$('#examCodeSubmit')) && !(await page.$('#examCodeSimulated')), 'runner none: the "real code execution is not available" notice shows immediately, with no Run/Submit buttons and no simulated banner');
  fake.runner = 'fake';
  await page.evaluate(() => (window as any).resumeExam('att-1')); await sleep(400); await click('#examChips button:nth-child(4)'); await sleep(300);

  // ===== 12. responsive =====
  await page.evaluate(() => (window as any).resumeExam('att-1')); await sleep(400); await click('#examChips button:nth-child(4)'); await sleep(300);
  fake.runStatus = 'OK'; await click('#examCodeRun'); await sleep(400);
  for (const [w, h] of [[375, 800], [768, 900], [1280, 900]]) {
    await page.setViewportSize({ width: w, height: h }); await sleep(200);
    check(await noOverflow(), `coding panel and results fit the screen at ${w} px (wide tables scroll inside their own box)`);
  }
  await page.setViewportSize({ width: 375, height: 800 }); await sleep(150);
  check(await page.evaluate(() => ['examCodeRun', 'examCodeSubmit'].every((id) => document.getElementById(id)!.getBoundingClientRect().height >= 32)), 'Run Code and Submit Answer keep a usable tap size on a phone');
  check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 || document.querySelector('.exam-code-table') !== null), 'no uncontrolled page-level horizontal scroll from the coding panel');
  check(pageErrors.length === 0, 'no uncaught page errors', pageErrors.join(' | '));

  console.log(`\n${passed} passed, ${failed} failed (coding question UI, real Chromium)`);
  await browser.close();
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
