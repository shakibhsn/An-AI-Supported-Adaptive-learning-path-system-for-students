/**
 * END-TO-END coding question: real Chromium + the real Express app + real `minova_test` PostgreSQL + the LOCAL FAKE provider
 * (no fake API). A student starts the exam from the hub, edits/runs/submits code in the real UI, refreshes, submits the exam,
 * and the server grades the hidden cases. Also: the runner disappearing mid-exam.
 * Run: npm run test:coding:e2e
 */
import './integration/testEnv';
import http from 'http';
import path from 'path';
import type { AddressInfo } from 'net';
import { chromium } from 'playwright';
delete process.env.TIMED_ASSESSMENT_ENABLED;
process.env.CODE_EXEC_PROVIDER = 'fake';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const C = require('../src/services/examConfig.service') as typeof import('../src/services/examConfig.service');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { setFakeScript } = require('../src/services/codeExecution/fakeProvider') as typeof import('../src/services/codeExecution/fakeProvider');

declare const window: any;
declare const document: any;
declare const courseIdCache: any;
declare const ActivityTracker: any;
declare const exam: any;

let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const subs = ['Insertion', 'Deletion', 'Searching', 'Traversal'];
let navRetries = 0;
async function navigate(go: () => Promise<unknown>) { for (let a = 1; ; a++) { try { await go(); return; } catch (e) { if (a >= 3) throw e; navRetries++; } } }

async function main() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: connected to "${current_database}", not minova_test`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache();
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, r));
  const realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const course = await prisma.course.create({ data: { code: 'dsa', name: 'DSA' } });
  const topic = await prisma.topic.create({ data: { courseId: course.id, name: 'Strings' } });
  for (let i = 0; i < 6; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `MCQ ${i}`, difficulty: 'EASY', questionType: 'MCQ', subtopic: subs[i % 4], options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `opt ${l}` })), correctAnswer: ['A', 'B', 'C', 'D'][i % 4], maxScore: 1 } });
  await prisma.examConfig.create({ data: { topicId: topic.id, distribution: { MCQ: 3, SHORT_ANSWER: 0, PROBLEM_SOLVING: 0, CODING: 1 } } });
  const prob = await prisma.codingProblem.create({ data: { topicId: topic.id, subtopic: 'Traversal', title: 'Echo the line', statement: 'Print the input line exactly.', inputFormat: 'One line.', outputFormat: 'The same line.', constraints: 'Length <= 100', samples: [{ input: 'hello\n', output: 'hello' }], starterCode: { python: '# write your solution here\n', c: '// write your solution here\n' }, languages: ['python', 'c'], limits: { timeMs: 1000 }, maxScore: 10 } });
  for (let i = 0; i < 3; i++) await prisma.codingTestCase.create({ data: { problemId: prob.id, position: i, input: `HIDDEN_IN_${i + 1}`, expectedOutput: `HIDDEN_OUT_${i + 1}`, isHidden: true, weight: 1 } });
  setFakeScript({ 'hello\n': 'hello', HIDDEN_IN_1: 'HIDDEN_OUT_1', HIDDEN_IN_2: 'HIDDEN_OUT_2', HIDDEN_IN_3: 'HIDDEN_OUT_3' });

  const mk = async (tag: string) => { const u = await prisma.user.create({ data: { name: tag, studentId: 'CE-' + tag, email: `${tag}@example.test`, passwordHash: 'x' } }); for (const [d, p] of [['EASY', 85], ['MEDIUM', 90], ['HARD', 30]] as [string, number][]) await prisma.assessmentAttempt.create({ data: { userId: u.id, courseId: course.id, topicId: topic.id, difficulty: d, questionIds: [], servedQuestions: [], status: 'completed', score: p / 10, maxScore: 10, percentage: p, completedAt: new Date() } }); return { u, token: signToken({ userId: u.id, email: u.email }) }; };
  const s1 = await mk('s1');
  const s2 = await mk('s2');

  const browser = await chromium.launch();
  const allApi: string[] = [];
  async function session(token: string) {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('dialog', (d) => d.accept());
    await page.addInitScript((t) => { (window as any).__API_BASE__ = 'http://api.test/api'; (window as any).__LEGACY_STUDENT_UI__ = true; localStorage.setItem('adaptive_learning_path_token', t); }, token);
    await page.route('http://api.test/**', async (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
      const u = new URL(req.url());
      const r = await fetch(realBase + u.pathname + u.search, { method: req.method(), headers: { 'content-type': 'application/json', authorization: req.headers()['authorization'] || '' }, body: req.postData() || undefined });
      const text = await r.text();
      allApi.push(u.pathname + ' ' + text);
      route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: text });
    });
    const boot = async () => { await page.evaluate((cid) => { for (const k of ['dsa', 'oop', 'spl', 'os', 'ca', 'dbms']) courseIdCache[k] = cid; ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined; }, course.id); };
    await navigate(() => page.goto('file:///' + path.join(__dirname, '../../frontend/index.html').replace(/\\/g, '/'), { waitUntil: 'domcontentloaded', timeout: 20000 }));
    await page.waitForLoadState('load', { timeout: 45000 }).catch(() => undefined);
    await boot();
    return { page, errors, boot };
  }
  const text = (page: any, sel: string) => page.evaluate((s: string) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim(), sel);
  const click = (page: any, sel: string) => page.evaluate((s: string) => (document.querySelector(s) as any).click(), sel);
  const waitFor = async (page: any, fn: () => boolean, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await page.evaluate(fn)) return true; await sleep(200); } return false; };
  const setEditor = (page: any, v: string) => page.evaluate((val: string) => { const t = document.getElementById('examCodeEditor') as any; t.value = val; t.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  const gotoCoding = async (page: any) => { await page.evaluate(() => { const i = exam.questions.findIndex((q: any) => q.questionType === 'CODING'); exam.index = i; (window as any).renderExamQuestion(); }); await sleep(400); };

  // ===== student 1: start from the hub =====
  const A = await session(s1.token);
  await A.page.evaluate((id: string) => (window as any).openAssessmentHub('dsa', id, 'Strings'), topic.id);
  check(await waitFor(A.page, () => !!document.getElementById('examStartBtn')), 'the hub offers Start exam for the unlocked topic');
  await click(A.page, '#examStartBtn'); await sleep(300);
  await click(A.page, '#examIntroAck'); await click(A.page, '#examIntroStart');
  check(await waitFor(A.page, () => typeof exam !== 'undefined' && !!exam && exam.questions.some((q: any) => q.questionType === 'CODING')), 'the real exam started with a coding question (local fake provider)');
  await gotoCoding(A.page);
  check(await A.page.evaluate(() => !!document.getElementById('examCoding')) && /Echo the line/.test(await text(A.page, '#examCoding')) && /hello/.test(await text(A.page, '.exam-code-sample')), 'the real server\'s statement, formats and sample case are shown');
  check(/does NOT run your code/.test(await text(A.page, '#examCodeSimulated')), 'the real page tells the student that real code execution is unavailable and the code is NOT run (local fake runner)');
  check(!/HIDDEN_(IN|OUT)_\d/.test(await A.page.evaluate(() => document.body.innerHTML)),'the page contains no hidden test input or output');

  // run
  await setEditor(A.page, 'FAKE_SCRIPTED # solution');
  await click(A.page, '#examCodeRun');
  check(await waitFor(A.page, () => /Sample cases: 1 of 1 passed/.test(document.getElementById('examCodeResults')!.textContent || '')), 'Run Code against the real API: the sample case passes');
  check((await A.page.evaluate(() => document.querySelector('#examCodeResults .exam-code-chip')!.getAttribute('data-status'))) === 'OK', 'status chip OK');
  check((await prisma.codeSubmission.count({ where: { userId: s1.u.id, kind: 'RUN' } })) === 1 && !(await prisma.examAttempt.findFirstOrThrow({ where: { userId: s1.u.id } }).then((a) => JSON.stringify(a.savedAnswers).includes('FAKE_SCRIPTED'))), 'the run was recorded, and Run Code did NOT save the code as the answer');
  await setEditor(A.page, 'FAKE_COMPILE_ERROR');
  await click(A.page, '#examCodeRun');
  check(await waitFor(A.page, () => (document.querySelector('#examCodeResults .exam-code-chip') as any)?.getAttribute('data-status') === 'COMPILE_ERROR'), 'a compile error is reported by the real API and shown as "Compile error"');
  await setEditor(A.page, 'FAKE_SCRIPTED # solution');

  // submit answer
  await click(A.page, '#examCodeSubmit');
  check(await waitFor(A.page, () => /Hidden tests: 3 of 3 passed/.test(document.getElementById('examCodeResults')!.textContent || '')), 'Submit Answer: hidden tests are reported as 3 of 3 (counts only)');
  const att1 = await prisma.examAttempt.findFirstOrThrow({ where: { userId: s1.u.id } });
  const savedCode = (att1.savedAnswers as any)[prob.id];
  check(savedCode && savedCode.answerText === 'FAKE_SCRIPTED # solution' && savedCode.language === 'python', 'the server saved the submitted code and its language as the answer');

  // answer the MCQs through the page, then REFRESH in the middle of the exam
  const served = (await prisma.examAttempt.findFirstOrThrow({ where: { userId: s1.u.id } })).servedQuestions as any[];
  for (let i = 0; i < 3; i++) {
    const letter = served.filter((q) => q.questionType === 'MCQ')[i].correctAnswer as string; // click the CORRECT option, through the real UI
    await A.page.evaluate((n: number) => { const idx = exam.questions.map((q: any, k: number) => (q.questionType === 'MCQ' ? k : -1)).filter((k: number) => k >= 0)[n]; exam.index = idx; (window as any).renderExamQuestion(); }, i);
    await sleep(250);
    await A.page.evaluate((l: string) => { const row = Array.from(document.querySelectorAll('#examAnswerArea .exam-option')).find((r: any) => (r.textContent || '').trim().startsWith(l + '.')) as any; row.click(); }, letter); await sleep(250);
  }
  await A.page.evaluate(() => (window as any).examFlushPending()); await sleep(600);
  await navigate(() => A.page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 }));
  await A.page.waitForLoadState('load', { timeout: 45000 }).catch(() => undefined);
  await A.boot();
  await A.page.evaluate((id: string) => (window as any).openAssessmentHub('dsa', id, 'Strings'), topic.id);
  check(await waitFor(A.page, () => !!document.getElementById('examResumeBtn')), 'after a refresh the hub offers Resume exam');
  await click(A.page, '#examResumeBtn');
  check(await waitFor(A.page, () => typeof exam !== 'undefined' && !!exam), 'resumed');
  await gotoCoding(A.page);
  check(await waitFor(A.page, () => (document.getElementById('examCodeEditor') as any)?.value === 'FAKE_SCRIPTED # solution'), 'after the refresh the submitted code is restored in the editor from the server');
  check(/saved as your answer/i.test(await text(A.page, '#examCodeDirty')), 'and it is shown as saved');
  check((await A.page.evaluate(() => (document.getElementById('examCodeLang') as any).value)) === 'python', 'and the language is restored');

  // submit the exam through the UI: the blank coding entry must not erase the code
  await click(A.page, '#examSubmitBtn'); await sleep(250); await click(A.page, '#examSubmitModal [onclick="confirmExamSubmit()"]');
  check(await waitFor(A.page, () => !document.getElementById('examResultView')!.classList.contains('hidden') && (document.getElementById('examResultView')!.textContent || '').length > 50), 'the result screen opens after the exam is submitted');
  const done1 = await prisma.examAttempt.findFirstOrThrow({ where: { userId: s1.u.id } });
  const res1: any = done1.results;
  check(done1.status === 'completed' && (done1.savedAnswers as any)[prob.id]?.answerText === 'FAKE_SCRIPTED # solution', 'the exam submit left the submitted code in place');
  check(res1[prob.id] && res1[prob.id].earned === 10 && res1[prob.id].passedCases === 3 && res1[prob.id].totalCases === 3, 'the server graded the 3 hidden cases from the saved code: 10 of 10 points');
  check(done1.percentage === 100 && done1.passed === true && !!(await prisma.topicMastery.findFirst({ where: { userId: s1.u.id } })), 'a real passing attempt: 100 %, passed, mastery recorded as usual');
  check(/Coding/.test(await text(A.page, '#examResultView')), 'the result breakdown includes the Coding line');
  await A.page.evaluate((id: string) => (window as any).openExamReview(id, true), done1.id); await sleep(800);
  check(/FAKE_SCRIPTED/.test(await text(A.page, '#examReviewView')), 'the review shows the submitted code');
  check(A.errors.length === 0, 'student 1: no page errors', A.errors.join('|'));

  // ===== student 2: the runner disappears during the exam =====
  const B = await session(s2.token);
  await B.page.evaluate((id: string) => (window as any).openAssessmentHub('dsa', id, 'Strings'), topic.id);
  await waitFor(B.page, () => !!document.getElementById('examStartBtn'));
  await click(B.page, '#examStartBtn'); await sleep(300); await click(B.page, '#examIntroAck'); await click(B.page, '#examIntroStart');
  await waitFor(B.page, () => typeof exam !== 'undefined' && !!exam);
  await gotoCoding(B.page);
  await setEditor(B.page, 'FAKE_SCRIPTED # work in progress');
  process.env.CODE_EXEC_PROVIDER = 'none';
  await click(B.page, '#examCodeRun');
  check(await waitFor(B.page, () => !!document.getElementById('examCodeUnavailable')), 'runner gone: the real 503 turns the buttons into a clear "not available" notice');
  check(!(await B.page.$('#examCodeRun')) && !(await B.page.$('#examCodeSubmit')), 'Run Code and Submit Answer are no longer offered');
  check((await B.page.evaluate(() => (document.getElementById('examCodeEditor') as any).value)) === 'FAKE_SCRIPTED # work in progress', 'the student\'s code stays in the editor');
  await click(B.page, '#examSubmitBtn'); await sleep(250); await click(B.page, '#examSubmitModal [onclick="confirmExamSubmit()"]');
  await waitFor(B.page, () => !document.getElementById('examResultView')!.classList.contains('hidden') && (document.getElementById('examResultView')!.textContent || '').length > 50);
  const done2 = await prisma.examAttempt.findFirstOrThrow({ where: { userId: s2.u.id } });
  check(done2.status === 'completed' && (done2.savedAnswers as any)[prob.id] === undefined, 'nothing was submitted for the coding question, so nothing is graded for it');
  check(done2.percentage === 0 && !(await prisma.topicMastery.findFirst({ where: { userId: s2.u.id } })), 'unanswered coding + unanswered MCQs: 0 %, no mastery');
  check(B.errors.length === 0, 'student 2: no page errors', B.errors.join('|'));

  // ===== non-disclosure over every response the pages ever received =====
  check(allApi.every((t) => !/HIDDEN_(IN|OUT)_\d/.test(t)), `none of the ${allApi.length} API responses the browsers received contains a hidden test case`);

  await browser.close();
  setFakeScript(null);
  server.close();
  console.log(`\n${passed} passed, ${failed} failed (coding end to end: real Chromium + real backend + local fake provider; navigation retries: ${navRetries})`);
  await prisma.$disconnect();
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
