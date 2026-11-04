/**
 * Real-browser (Chromium via Playwright) tests of the Adaptive PRACTICE quiz screen, run against the actual
 * frontend/index.html with the API replaced by a recording fake (UI-only: the real backend is covered by
 * tests/practiceQuiz.test.ts). This is NOT the Adaptive Assessment Hub.
 *
 * Run: npm run test:practice:ui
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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------- recording fake API ----------------
const fake = {
  tier: 'MEDIUM' as 'EASY' | 'MEDIUM' | 'HARD',
  asked: 'MEDIUM' as 'EASY' | 'MEDIUM' | 'HARD',
  reason: 'Only 0 recent MEDIUM attempts on record - need at least 3 before adjusting difficulty.',
  count: 5,
  letters: ['A', 'B', 'C', 'D'],          // order in which the server returns each question's options
  submitDelayMs: 0,
  failSubmit: false,
  failNext: false,
  nextCalls: [] as string[],
  submits: [] as { courseId: string; topicId?: string; answers: { questionId: string; selectedAnswer: string }[] }[],
};
const question = (i: number) => ({
  id: `q${i}`, topicId: 'topic-1', topicName: 'Linked Lists', question: `Question ${i} text`, difficulty: fake.tier, questionType: 'MCQ',
  options: fake.letters.map((l) => ({ letter: l, text: `answer ${l} of q${i}` })), correctAnswer: 'A', explanation: `Explanation ${i}`,
});

async function install(page: Page) {
  await page.route('http://api.test/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname.replace(/^\/api/, '');
    const json = (status: number, b: unknown) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (/\/practice\/next$/.test(p)) {
      fake.nextCalls.push(p + url.search);
      if (fake.failNext) return json(500, { error: 'Something went wrong' });
      const qs = Array.from({ length: fake.count }, (_, i) => question(i));
      return json(200, { questions: qs, recommendation: { currentDifficulty: fake.asked, recommendedDifficulty: fake.asked, servedDifficulty: fake.tier, changed: false, direction: 'hold', sampleSize: 0, accuracy: null, reason: fake.reason } });
    }
    if (/\/practice\/submit$/.test(p)) {
      fake.submits.push(JSON.parse(req.postData() || '{}'));
      if (fake.submitDelayMs) await sleep(fake.submitDelayMs);
      if (fake.failSubmit) return json(500, { error: 'boom' });
      return json(200, { score: 1, totalQuestions: 1, results: [], masteryChanged: false, learningPath: null });
    }
    if (p.includes('/activity') || p.startsWith('/activity')) return json(200, {});
    if (/\/follow-up$/.test(p)) return json(200, []);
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
  await page.addInitScript(() => { (window as any).__API_BASE__ = 'http://api.test/api'; });
  await install(page);
  await page.goto('file:///' + path.join(__dirname, '../../frontend/index.html').replace(/\\/g, '/'));
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate(() => {
    (window as any).getAuthToken = () => 'test-token';
    for (const k of ['dsa', 'oop', 'spl', 'os', 'ca', 'dbms']) courseIdCache[k] = 'course-' + k;
    ActivityTracker.logInstant = () => undefined;
    ActivityTracker.start = () => undefined;
    ActivityTracker.end = () => undefined;
  });

  const text = (id: string) => page.evaluate((i) => (document.getElementById(i)?.textContent || '').trim(), id);
  const startPractice = async (course: string) => { await page.evaluate((c) => (window as any).startAdaptivePractice(c, 'topic-1', 'Linked Lists'), course); await sleep(150); };
  const answerIdx = async (optionIndex: number) => { await page.evaluate((i) => (document.querySelectorAll('#practiceOptionsContainer > div')[i] as any).click(), optionIndex); };
  const chipClick = async (i: number) => { await page.evaluate((n) => (document.getElementById('practiceChips')!.children[n] as any).click(), i); await sleep(30); };
  const labels = () => page.evaluate(() => Array.from(document.querySelectorAll('#practiceOptionsContainer > div')).map((d: any) => d.querySelector('span')!.textContent.trim()));
  const sentIds = () => fake.submits.flatMap((s) => s.answers.map((a) => a.questionId));
  const reset = () => { fake.submits.length = 0; fake.nextCalls.length = 0; fake.failSubmit = false; fake.failNext = false; fake.submitDelayMs = 0; fake.letters = ['A', 'B', 'C', 'D']; fake.count = 5; };

  // ===== 1. each difficulty is shown as served, with the backend's reason =====
  for (const tier of ['EASY', 'MEDIUM', 'HARD'] as const) {
    reset(); fake.tier = tier; fake.asked = tier; fake.reason = `reason text for ${tier}`;
    await startPractice('dsa');
    check((await text('adaptiveDifficultyBadge')) === tier && (await text('adaptiveReasonText')) === `reason text for ${tier}` && !(await page.evaluate(() => document.getElementById('adaptiveBanner')!.hidden)), `${tier}: the badge and the backend's reason are shown`);
    check(fake.nextCalls.length === 1 && /count=5/.test(fake.nextCalls[0]) && (await text('practiceCounter')) === 'Practice Question 1 of 5' && (await text('practiceQuestionText')) === 'Question 0 text', `${tier}: real backend questions are rendered (5 of them, from the API)`);
  }
  reset(); fake.tier = 'EASY'; fake.asked = 'MEDIUM'; fake.reason = 'no MEDIUM questions exist yet for this topic, so EASY was served instead';
  await startPractice('dsa');
  check((await text('adaptiveDifficultyBadge')) === 'EASY' && /EASY was served instead/.test(await text('adaptiveReasonText')), 'a fallback tier is labelled with the tier that was REALLY served');

  // ===== 2. the screen follows the selected course (no hard-coded course list) =====
  for (const course of ['dsa', 'os', 'ca', 'dbms']) {
    reset(); await startPractice(course);
    const tabs = await page.evaluate(() => {
      const wrap = (document.getElementById('practiceCourseBadge') as any).closest('.max-w-3xl, .max-w-4xl, div')!.parentElement;
      const bar = document.getElementById('practiceTabBar');
      return bar ? Array.from(bar.children).map((b: any) => b.textContent.trim()) : Array.from(document.querySelectorAll('#screen_practice button')).map((b: any) => b.textContent.trim()).filter((t: string) => ['DSA', 'OOP', 'SPL', 'OS', 'CA', 'DBMS'].includes(t));
    });
    check((await text('practiceCourseBadge')).startsWith(course.toUpperCase()) && JSON.stringify(tabs) === JSON.stringify(['DSA', 'OOP', 'SPL', 'OS', 'CA', 'DBMS']), `${course.toUpperCase()}: the practice screen offers a tab for every course, not just DSA/OOP/SPL`, JSON.stringify(tabs));
    const activeTab = await page.evaluate(() => { const bar = document.getElementById('practiceTabBar'); return bar ? Array.from(bar.children).filter((b: any) => /text-white/.test(b.className)).map((b: any) => b.textContent.trim()) : []; });
    check(JSON.stringify(activeTab) === JSON.stringify([course.toUpperCase()]), `${course.toUpperCase()}: only its own tab is highlighted`, JSON.stringify(activeTab));
  }

  // ===== 3. answers are recorded exactly once each, in order, even when clicked quickly =====
  reset(); fake.submitDelayMs = 400;
  await startPractice('dsa');
  for (let i = 0; i < 5; i++) { await chipClick(i); await answerIdx(i % 2 === 0 ? 0 : 1); await sleep(60); } // 5 answers, 60 ms apart, each request takes 400 ms
  await sleep(2600);
  let ids = sentIds();
  check(ids.length === 5 && new Set(ids).size === 5, 'five quick answers (requests still in flight): every answer is recorded, exactly once', JSON.stringify(ids));

  reset(); fake.submitDelayMs = 0;
  await startPractice('dsa');
  for (let i = 0; i < 5; i++) { await chipClick(i); await answerIdx(0); await sleep(250); } // slow answers: each request finishes before the next click
  await sleep(500);
  ids = sentIds();
  check(ids.length === 5 && new Set(ids).size === 5, 'five slower answers: no earlier answer is re-sent with the next one (no duplicates)', JSON.stringify(ids));
  check(fake.submits.every((s) => s.courseId === 'course-dsa' && s.topicId === 'topic-1'), 'each submission carries the right course and topic');
  await answerIdx(1); await sleep(300);
  check(sentIds().length === 5, 'clicking an already-answered question again records nothing');

  // a failed save is retried with the NEXT answer, never lost and never duplicated
  reset(); fake.failSubmit = true;
  await startPractice('dsa');
  await chipClick(0); await answerIdx(0); await sleep(300);
  fake.failSubmit = false;
  await chipClick(1); await answerIdx(0); await sleep(500);
  const afterFail = sentIds();
  check(afterFail.filter((x) => x === 'q0').length === 2 && afterFail.filter((x) => x === 'q1').length === 1, 'a failed save keeps the answer queued: it is re-sent once with the next answer (q0 twice in total: failed + retried), never skipped', JSON.stringify(afterFail));

  // ===== 4. option labels are positional; the submitted value is the real option key =====
  reset(); fake.letters = ['C', 'A', 'D', 'B']; // server shuffled the options: keys keep their meaning
  await startPractice('dsa');
  check(JSON.stringify(await labels()) === JSON.stringify(['A', 'B', 'C', 'D']), 'shuffled options are still labelled A, B, C, D from the top');
  await answerIdx(1); await sleep(200); // second row = the option whose key is "A" (the correct one in the fake)
  check(fake.submits.length === 1 && fake.submits[0].answers[0].selectedAnswer === 'A', 'clicking a row submits that option\'s own key, not its screen position');
  check(/Correct Answer/.test(await page.evaluate(() => document.getElementById('practiceFeedbackBox')!.textContent)), 'and it is marked correct');

  // ===== 5. empty / error states =====
  reset(); fake.count = 0; dialogs.length = 0;
  await startPractice('dsa');
  check(dialogs.some((d) => /No .*practice questions available/.test(d)), 'no questions for the topic: a clear message, no broken screen');
  reset(); fake.failNext = true; dialogs.length = 0;
  await startPractice('dsa');
  check(dialogs.some((d) => /Could not load adaptive practice/.test(d)), 'API failure: a clear message');

  check(pageErrors.length === 0, 'no uncaught page errors', pageErrors.join(' | '));
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed (adaptive practice quiz UI, real Chromium)`);
  process.exit(failed > 0 ? 1 : 0);
}
main().catch((e) => { console.log('FAIL (crash): ' + (e instanceof Error ? e.stack : e)); process.exit(1); });
