/**
 * Real-browser (Chromium via Playwright) tests of the assessment ANSWER REVIEW screen against the actual
 * frontend/index.html and a recording fake API (the real backend is covered by tests/assessmentReview.test.ts).
 * Run: npm run test:review:ui
 */
import path from 'path';
import { chromium } from 'playwright';

declare const window: any;
declare const document: any;
declare const courseIdCache: any;
declare const ActivityTracker: any;

let passed = 0;
let failed = 0;
function check(cond: boolean, label: string, extra = '') { if (cond) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ATTEMPT = 'att-1';
const mkQuestions = () => [
  { index: 1, questionId: 'q1', questionType: 'MCQ', subtopic: 'Arrays', question: 'Which is O(1)?', maxScore: 1, status: 'CORRECT', earned: 1, options: [{ letter: 'A', text: 'Index access' }, { letter: 'B', text: 'Search' }], selectedAnswer: 'A', selectedAnswerText: 'Index access', correctAnswer: 'A', correctAnswerText: 'Index access', explanation: 'Direct indexing is constant time.', explanationAvailable: true, explanationMessage: null },
  { index: 2, questionId: 'q2', questionType: 'MCQ', subtopic: 'Arrays', question: 'Which is <b>bold</b> & risky?', maxScore: 1, status: 'INCORRECT', earned: 0, options: [{ letter: 'A', text: '<img src=x onerror=alert(1)>' }, { letter: 'B', text: 'Plain' }], selectedAnswer: 'B', selectedAnswerText: 'Plain', correctAnswer: 'A', correctAnswerText: '<img src=x onerror=alert(1)>', explanation: null, explanationAvailable: false, explanationMessage: 'A verified explanation is not available for this question yet.' },
  { index: 3, questionId: 'q3', questionType: 'MCQ', subtopic: 'Lists', question: 'Skipped MCQ', maxScore: 1, status: 'UNANSWERED', earned: 0, options: [{ letter: 'A', text: 'x' }, { letter: 'B', text: 'y' }], selectedAnswer: null, selectedAnswerText: null, correctAnswer: 'B', correctAnswerText: 'y', explanation: 'Because y.', explanationAvailable: true, explanationMessage: null },
  { index: 4, questionId: 'q4', questionType: 'SHORT_ANSWER', subtopic: 'Lists', question: 'Define a list', maxScore: 2, status: 'PARTIAL', earned: 1, submittedAnswer: 'an ordered collection', keyPoints: ['ordered collection', 'allows duplicates'], evaluationFeedback: 'Missing duplicates.', evaluatedBy: 'llm', explanation: null, explanationAvailable: false, explanationMessage: 'A verified explanation is not available for this question yet.', solution: null, solutionAvailable: false, solutionMessage: null },
  { index: 5, questionId: 'q5', questionType: 'PROBLEM_SOLVING', subtopic: 'Lists', question: 'Reverse a list', maxScore: 2, status: 'UNANSWERED', earned: 0, submittedAnswer: null, keyPoints: ['swap ends', 'two pointers'], evaluationFeedback: null, evaluatedBy: null, explanation: null, explanationAvailable: false, explanationMessage: 'A verified explanation is not available for this question yet.', solution: null, solutionAvailable: false, solutionMessage: 'A verified step-by-step solution is not available for this question yet. The key points below show what a complete answer covers.' },
];
const mkReview = (over: any = {}) => ({
  attemptId: ATTEMPT, difficulty: 'MEDIUM', status: 'completed', scored: true,
  summary: { total: 5, correct: 1, incorrect: 1, partial: 1, unanswered: 2, score: 2.5, maxScore: 8, percentage: 31.3, passThreshold: 85, passed: false, unlockedNextDifficulty: null },
  weakSubtopics: ['Lists'], questions: mkQuestions(), subtopicBreakdown: { Arrays: { percentage: 50 }, Lists: { percentage: 20 } }, topicId: 'topic-1', topicName: 'Linked Lists', completedAt: null,
  mastery: { previous: null, current: 41, status: 'Needs Improvement', source: 'CURRENT' },
  nextAction: { type: 'REVIEW_AND_RETRY', message: 'Below the 85% threshold. Study Lists in Learning Materials, then retry this level.' }, ...over,
});

const fake = { review: mkReview() as any, reviewStatus: 200, reviewCalls: [] as string[], writes: [] as string[], lastAttempts: { EASY: null as string | null, MEDIUM: ATTEMPT as string | null, HARD: null as string | null } };

async function main() {
  const browser = await chromium.launch();
  const page = await (await browser.newContext()).newPage();
  const pageErrors: string[] = [];
  const dialogs: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss(); });
  await page.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; });
  await page.route('http://api.test/**', async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const json = (status: number, b: unknown) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (req.method() !== 'GET') fake.writes.push(`${req.method()} ${p}`);
    if (/\/assessment-attempts\/[^/]+\/review$/.test(p)) { fake.reviewCalls.push(p); return json(fake.reviewStatus, fake.reviewStatus === 200 ? fake.review : { error: 'The answer review opens after you submit the assessment.', code: 'REVIEW_NOT_AVAILABLE' }); }
    if (/\/assessment\/state$/.test(p)) return json(200, { topicId: 'topic-1', topicName: 'Linked Lists', timed: false, activeAttempt: null, lastAttempts: fake.lastAttempts, difficulties: { EASY: { unlocked: true, passThreshold: 80, bestPercentage: 90 }, MEDIUM: { unlocked: true, passThreshold: 85, bestPercentage: 31.3 }, HARD: { unlocked: false, passThreshold: null, bestPercentage: null } } });
    if (p.includes('/activity') || /\/follow-up$/.test(p)) return json(200, {});
    return json(404, {});
  });
  await page.goto('file:///' + path.join(__dirname, '../../frontend/index.html').replace(/\\/g, '/'));
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate(() => {
    (window as any).getAuthToken = () => 'test-token';
    for (const k of ['dsa', 'oop', 'spl', 'os', 'ca', 'dbms']) courseIdCache[k] = 'course-' + k;
    ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined;
  });

  const submitResult = { attemptId: ATTEMPT, topicId: 'topic-1', topicName: 'Linked Lists', difficulty: 'MEDIUM', status: 'completed', score: 2.5, maxScore: 8, percentage: 31.3, passThreshold: 85, passed: false, unlockedNextDifficulty: null, subtopicBreakdown: { Arrays: { percentage: 50 }, Lists: { percentage: 20 } }, weakSubtopics: ['Lists'], results: {}, masteryChanged: true, topicMastery: { previous: 30, current: 41, status: 'Needs Improvement' } };
  const show = async (result: any) => { await page.evaluate((r) => { (window as any).assessAttemptId = r.attemptId; (window as any).renderAssessResult(r); }, result); await sleep(200); };
  const q = (sel: string) => page.evaluate((s) => Array.from(document.querySelectorAll(s)).map((e: any) => e.textContent.trim()), sel);
  const cards = () => page.evaluate(() => Array.from(document.querySelectorAll('#assessReviewSection .review-q')).map((c: any) => ({ status: c.dataset.status, text: c.textContent.replace(/\s+/g, ' ').trim(), html: c.innerHTML })));

  // ===== 1. review appears with the result =====
  await show(submitResult);
  const section = await page.evaluate(() => document.getElementById('assessReviewSection')!.textContent!.replace(/\s+/g, ' '));
  check(fake.reviewCalls.length === 1 && /Answer review/.test(section), 'after a result is shown the answer review is loaded once');
  check(/Score\s*2\.5\/8 \(31\.3%\)/.test(section) && /Correct\s*1Incorrect\s*1/.test(section) && /Partly correct\s*1/.test(section) && /Not answered\s*2/.test(section), 'score and correct / incorrect / partly correct / not answered counts are shown', section.slice(0, 200));
  check(/Level result: below the 85% threshold\./.test(section), 'level result is shown');
  check(/Updated mastery for Linked Lists: 30% → 41% \(Needs Improvement\)/.test(section), 'updated mastery (from the submission) is shown');
  check(/Next step: Below the 85% threshold\. Study Lists/.test(section), 'next recommended action is shown');
  const cs = await cards();
  check(cs.length === 5 && cs.map((c) => c.status).join() === 'CORRECT,INCORRECT,UNANSWERED,PARTIAL,UNANSWERED', 'five question cards in order with the right statuses');

  // ===== 2. MCQ detail =====
  check(/Correct answer/.test(cs[0].text) && /Your answer/.test(cs[0].text) && /Direct indexing is constant time\./.test(cs[0].text), 'correct MCQ: marks the right option as yours and correct, and shows the explanation');
  const wrongOpts = await page.evaluate(() => Array.from(document.querySelectorAll('#assessReviewSection .review-q')[1].querySelectorAll('.review-opt')).map((o: any) => ({ cls: o.className, text: o.textContent.replace(/\s+/g, ' ').trim() })));
  check(wrongOpts[0].cls.includes('emerald') && /Correct answer/.test(wrongOpts[0].text) && wrongOpts[1].cls.includes('red') && /Your answer/.test(wrongOpts[1].text), 'incorrect MCQ: the correct option is green, the chosen one red, each labelled');
  check(/not available/.test(cs[1].text), 'a missing explanation shows "not available" (nothing invented)');
  check(/You did not answer this question\./.test(cs[2].text) && /Correct answer/.test(cs[2].text) && /Because y\./.test(cs[2].text), 'unanswered MCQ: says so, still shows the correct answer and explanation');

  // ===== 3. short answer / problem =====
  check(/Your answer/.test(cs[3].text) && /an ordered collection/.test(cs[3].text) && /Marks: 1 of 2/.test(cs[3].text) && /ordered collection/.test(cs[3].text) && /allows duplicates/.test(cs[3].text) && /Missing duplicates\./.test(cs[3].text), 'short answer: submitted text, marks, expected key points and feedback');
  check(/You did not answer this question\./.test(cs[4].text) && /swap ends/.test(cs[4].text) && /not available/.test(cs[4].text) && !/Marks:/.test(cs[4].text), 'unanswered problem: says so, shows key points and a clear "solution not available" message, no marks line');
  check((await q('#assessReviewSection .review-solution-missing')).length === 1, 'the missing-solution message appears only where it applies');

  // ===== 4. safety: stored text is shown as text =====
  check(!/<img/i.test(await page.evaluate(() => document.querySelector('#assessReviewSection')!.innerHTML.replace(/&lt;img[^&]*&gt;/g, '')) ) && (await page.evaluate(() => document.querySelectorAll('#assessReviewSection img').length)) === 0 && dialogs.length === 0, 'question and option text containing HTML is displayed as text (no element injected, no script run)');
  check(/<b>bold<\/b> & risky/.test(cs[1].text), 'the markup characters are visible as typed');

  // ===== 5. read-only: only GETs, no writes =====
  check(fake.writes.length === 0, 'viewing the review sends no write request (no score / mastery / answer submission)');

  // ===== 6. failure and retry =====
  fake.reviewStatus = 409; fake.reviewCalls.length = 0;
  await show(submitResult);
  check(/Could not load the answer review/.test(await page.evaluate(() => document.getElementById('assessReviewSection')!.textContent!)), 'a failed load shows a clear message with a retry');
  fake.reviewStatus = 200;
  await page.evaluate(() => (document.querySelector('#assessReviewSection button') as any).click()); await sleep(200);
  check((await cards()).length === 5, 'Try again loads the review');

  // ===== 7. expired / unscored =====
  fake.review = mkReview({ status: 'expired', scored: false, summary: { total: 5, correct: 0, incorrect: 0, partial: 0, unanswered: 5, score: null, maxScore: 8, percentage: null, passThreshold: 85, passed: null, unlockedNextDifficulty: null }, mastery: null, nextAction: { type: 'RETRY', message: 'This attempt was not scored. Start a new attempt when you are ready.' }, questions: mkQuestions().map((x: any) => ({ ...x, status: 'UNANSWERED', selectedAnswer: null, submittedAnswer: null })) });
  await show({ attemptId: ATTEMPT, difficulty: 'MEDIUM', status: 'expired', score: null, maxScore: 8, percentage: null, subtopicBreakdown: {}, weakSubtopics: [], notice: 'No answers were saved.' });
  const exp = await page.evaluate(() => document.getElementById('assessReviewSection')!.textContent!.replace(/\s+/g, ' '));
  check(/Scores*Not scored/.test(exp) && /This attempt was not scored\./.test(exp) && !/mastery/i.test(exp), 'expired attempt: shown as not scored, no mastery line');
  fake.review = mkReview();

  // ===== 7b. UNVERIFIED worked solution shown clearly; absent where none exists =====
  const withSol = mkQuestions().map((x: any) => x.questionId === 'q5' ? { ...x, solution: { status: 'UNVERIFIED', steps: ['Swap the first and last items.', 'Move both pointers inward.', 'Stop when they meet.'], example: '[1,2,3] -> [3,2,1]' }, solutionAvailable: true, solutionMessage: 'Unverified worked solution: drafted by an AI assistant and not reviewed or approved by an instructor. Check it against your course material.' } : x);
  fake.review = mkReview({ questions: withSol });
  await show(submitResult);
  const solInfo = await page.evaluate(() => { const b = document.querySelector('#assessReviewSection .review-solution'); return b ? { badge: (b.querySelector('.review-unverified') as any).textContent.trim(), steps: Array.from(b.querySelectorAll('ol li')).map((l: any) => l.textContent.trim()), text: b.textContent!.replace(/\s+/g, ' '), count: document.querySelectorAll('#assessReviewSection .review-solution').length, missing: document.querySelectorAll('#assessReviewSection .review-solution-missing').length } : null; });
  check(!!solInfo && solInfo.badge === 'Unverified' && solInfo.steps.length === 3 && solInfo.steps[0] === 'Swap the first and last items.' && /Example: \[1,2,3\]/.test(solInfo.text), 'a worked solution is shown as numbered steps with a clear "Unverified" badge');
  check(!!solInfo && /not reviewed or approved by an instructor/.test(solInfo.text) && !/instructor-approved|verified by/i.test(solInfo.text.replace(/not reviewed or approved by an instructor|Unverified/gi, '')), 'and it says it is not instructor-approved (never presented as verified)');
  check(!!solInfo && solInfo.count === 1 && solInfo.missing === 0, 'only the question that has a solution shows one');
  fake.review = mkReview();

  // ===== 8. reopen from the levels list (refresh / later visit) =====
  await page.evaluate(() => (window as any).openAssessmentHub('dsa', 'topic-1', 'Linked Lists')); await sleep(250);
  const links = await q('#assessHubLevels [data-review-attempt]');
  check(links.length === 1 && /Review last attempt/.test(links[0]), 'the levels list offers "Review last attempt" only where a finished attempt exists');
  fake.reviewCalls.length = 0;
  await page.evaluate(() => (document.querySelector('#assessHubLevels [data-review-attempt]') as any).click()); await sleep(300);
  const reopened = await page.evaluate(() => ({ visible: !document.getElementById('assessResultView')!.classList.contains('hidden'), text: document.getElementById('assessReviewSection')!.textContent!.replace(/\s+/g, ' '), title: document.getElementById('assessResultTitle')!.textContent }));
  check(reopened.visible && /Medium Assessment/.test(reopened.title) && /Score\s*2\.5\/8/.test(reopened.text) && fake.reviewCalls.length === 1, 'reopening shows the same saved score and review', JSON.stringify(reopened).slice(0, 300));
  check(/Current mastery for Linked Lists: 41%/.test(reopened.text) && !/Updated mastery/.test(reopened.text), 'when reopened later the mastery is labelled "Current" (the stored per-attempt value is not guessed)');
  check((await cards()).length === 5 && fake.writes.length === 0, 'reopened review has all 5 questions and still sends no write');

  check(pageErrors.length === 0, 'no uncaught page errors', pageErrors.join(' | '));
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed (assessment answer review UI, real Chromium)`);
  process.exit(failed > 0 ? 1 : 0);
}
main().catch((e) => { console.log('FAIL (crash): ' + (e instanceof Error ? e.stack : e)); process.exit(1); });
