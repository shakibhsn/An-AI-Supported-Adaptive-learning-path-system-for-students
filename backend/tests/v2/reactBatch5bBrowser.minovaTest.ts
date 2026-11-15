/**
 * LEARNSIGHT REACT, BATCH 5b (Topic Final Test), real Chromium + the BUILT frontend-react/dist + the real Express app + `minova_test`.
 * The server owns everything that matters: unlock, question set, deadline, saved answers, tab-switch rule, grading, pass mark, attempts and review
 * gating. The page is checked against the database at each step. Written answers go through the REAL grading code: in the production default
 * (FINAL_TEST_GRADING_PROVIDER unset = synchronous) the tutor-AI path is answered by a FAKE Groq host in this process; in review_only mode they wait
 * for a teacher. Gemini is never reached and no other host is contacted.
 *  - card: locked with prerequisites; unlocked with planned questions / minutes / attempts; rules dialog needs the acknowledgement;
 *  - exam: answers never sent to the browser, server timer, autosave (MCQ at once, text debounced; clear), refresh resumes the same attempt and is
 *    NOT a tab switch, first leave -> "continue?" question that cannot be dismissed and blocks saves, second leave -> submitted at once;
 *  - submit confirmation; result NOT PASSED (tips, attempts left, review gated) and PASSED (achievement, review opens, retake blocked);
 *  - deadline (server clock moved on): the page stops and shows the server's timeout result; review_only: "Waiting for a teacher" and the card's
 *    pending state; 1280 / 820 / 390 layout; contrast light and dark.
 * Run (after `npm run build` in frontend-react): npx tsx tests/v2/reactBatch5bBrowser.minovaTest.ts
 */
import '../integration/testEnv';
process.env.API_PER_USER_PER_MIN = '100000';
process.env.GROQ_BREAKER_FAILURES = '100000';
process.env.AI_RATE_PER_USER_PER_MIN = '1000';
process.env.FINAL_TEST_SOURCE = 'legacy';          // the practice-question pool (MCQ + written); the bank source is covered by finalTestBrowser.minovaTest.ts
process.env.FINAL_TEST_DURATION_MODE = 'fixed';
delete process.env.FINAL_TEST_GRADING_PROVIDER;      // production default: synchronous grading
delete process.env.GEMINI_FALLBACK_ENABLED; delete process.env.GEMINI_FALLBACK_TASKS;

const calls = { groq: [] as any[], gemini: [] as string[], other: [] as string[] };
const jres = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;
(globalThis as any).fetch = async (url: any, init?: RequestInit) => {
  const u = String(url);
  if (u.startsWith('https://groq.mock/')) {
    const b = JSON.parse(String(init?.body ?? '{}')); calls.groq.push(b);
    let input: any = {}; try { input = JSON.parse(b.messages?.find((m: any) => m.role === 'user')?.content || '{}'); } catch { /* not grading */ }
    const good = /pointer/i.test(String(input.studentAnswer || '')) && /node/i.test(String(input.studentAnswer || ''));
    return jres(200, { choices: [{ message: { content: JSON.stringify({ earnedScore: good ? input.maxScore : 0, matchedConcepts: [], feedback: good ? 'Covers the pointer and the node.' : 'Mention the pointer and the node.' }) }, finish_reason: 'stop' }] });
  }
  if (u.startsWith('https://gemini.mock/')) { calls.gemini.push(u); return jres(500, {}); }
  if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u)) return realFetch(url, init);
  calls.other.push(u); throw new Error('REAL NETWORK BLOCKED IN TESTS: ' + u);
};

import http from 'http';
import fs from 'fs';
import type { AddressInfo } from 'net';
import { Page } from 'playwright';
import { CONTRAST_JS, DIST, kit, launchBrowser, openApp } from './reactTestKit';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { hashPassword, signToken } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { setClockForTests } = require('../../src/utils/clock') as typeof import('../../src/utils/clock');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const C = require('../../src/services/examConfig.service') as typeof import('../../src/services/examConfig.service');

declare const document: any; declare const location: any; declare const window: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PASSWORD = 'LearnSight-Batch5b-2026!';
const waitText = (page: Page, sel: string, re: RegExp, ms = 15000) => page.waitForFunction(([s, src]: [string, string]) => { const e = document.querySelector(s); return !!e && new RegExp(src).test(e.textContent || ''); }, [sel, re.source] as [string, string], { timeout: ms }).then(() => true).catch(() => false);
const text = async (page: Page, sel: string) => (await page.textContent(sel).catch(() => '')) || '';
const urlOf = (page: Page) => page.evaluate(() => location.pathname + location.search);
const overflowX = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
async function login(page: Page, email: string) { await page.waitForSelector('#loginEmail'); await page.fill('#loginEmail', email); await page.fill('#loginPassword', PASSWORD); await page.click('button[type=submit]'); }
const go = async (page: Page, path: string) => { await page.goto('http://app.test' + path, { waitUntil: 'domcontentloaded' }); };
const qid = async (page: Page) => (await text(page, '#ftQuestionText')).split(':')[0].trim();
const noAssistant = async (page: Page) => !(await page.$('button[aria-controls=aiAssistantPanel]')) && !(await page.$('#askAiChip'));
// a string, not a function: tsx would wrap named getters with a helper (__name) that does not exist in the page
const SET_VIS = (hidden: boolean, fire: boolean) => `Object.defineProperty(document, 'hidden', { configurable: true, get: function () { return ${hidden}; } }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: function () { return '${hidden ? 'hidden' : 'visible'}'; } });${fire ? ' document.dispatchEvent(new Event("visibilitychange"));' : ''}`;
/** A real tab switch as the page sees it: the document reports hidden, then visible again. */
async function leaveTab(page: Page, ms = 800, comeBack = true) {
  await page.evaluate(SET_VIS(true, true));
  await sleep(ms);
  if (comeBack) await page.evaluate(SET_VIS(false, true));
}
/** Answers every question of the running exam: 'all' = everything right; 'two' = two multiple-choice right, the rest left blank. */
async function answerExam(page: Page, mode: 'all' | 'two' | 'one') {
  const n = Number(((await text(page, '#ftCounter')).match(/of (\d+)/) || [])[1] || 0);
  let mcq = 0;
  for (let i = 1; i <= n; i++) {
    await page.click(`#ftChips button:nth-child(${i})`);
    const id = await qid(page);
    if (id.startsWith('X')) { mcq++; if (mode === 'all' || (mode === 'two' && mcq <= 2) || (mode === 'one' && mcq === 1)) await page.click(`[role=radio]:has-text("${id} right")`); }
    else if (mode === 'all') await page.fill('#ftTextAnswer', 'Each node keeps a pointer to the next node.');
  }
  return n;
}
const savedOf = async (attemptId: string) => ((await prisma.examAttempt.findUnique({ where: { id: attemptId } }))!.savedAnswers as any) || {};
async function waitSaved(attemptId: string, pred: (s: any) => boolean, ms = 6000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (pred(await savedOf(attemptId))) return true; await sleep(200); } return false; }

async function main() {
  if (!fs.existsSync(DIST + '/index.html')) throw new Error('frontend-react/dist is missing: run "npm run build" in frontend-react first');
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache();
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); kit.realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const dsa = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures and Algorithms' } });
  const mk = (name: string) => prisma.topic.create({ data: { courseId: dsa.id, name } });
  const LL = await mk('Linked List'), ST = await mk('Stack'), QU = await mk('Queue'), TR = await mk('Tree');
  const opts = (id: string) => [{ letter: 'A', text: `${id} right` }, { letter: 'B', text: `${id} wrong 1` }, { letter: 'C', text: `${id} wrong 2` }, { letter: 'D', text: `${id} wrong 3` }];
  const exam = { MCQ: 4, SHORT_ANSWER: 1, PROBLEM_SOLVING: 1, CODING: 0 };
  for (const t of [LL, QU, TR]) {
    for (let i = 1; i <= 6; i++) await prisma.practiceQuestion.create({ data: { courseId: dsa.id, topicId: t.id, question: `X${i}: which one is right?`, options: opts(`X${i}`), correctAnswer: 'A', explanation: `X${i} explained.`, difficulty: 'MEDIUM', subtopic: i % 2 ? 'Insertion' : 'Deletion', questionType: 'MCQ', maxScore: 1 } as any });
    for (const [id, type] of [['S1', 'SHORT_ANSWER'], ['S2', 'SHORT_ANSWER'], ['P1', 'PROBLEM_SOLVING'], ['P2', 'PROBLEM_SOLVING']] as const) await prisma.practiceQuestion.create({ data: { courseId: dsa.id, topicId: t.id, question: `${id}: explain how the list links its nodes.`, options: [], correctAnswer: '', difficulty: 'HARD', subtopic: 'Traversal', questionType: type, maxScore: 2, expectedConcepts: ['pointer', 'node'] } as any });
    await prisma.examConfig.create({ data: { topicId: t.id, durationSeconds: 1800, passPercentage: 70, distribution: exam, maxAttempts: 3, cooldownHours: 0, reviewMode: 'PASS_OR_EXHAUSTED' } });
  }
  const email = 'batch5b.student@example.test';
  const stu = await prisma.user.create({ data: { name: 'Sabbir Hossain', studentId: '0112310006', email, passwordHash: await hashPassword(PASSWORD) } });
  await prisma.topicMastery.create({ data: { userId: stu.id, courseId: dsa.id, topicId: LL.id, masteryPercentage: 60, status: 'Developing', attempts: 3 } });
  for (const t of [LL, QU, TR]) for (const [d, p] of [['EASY', 90], ['MEDIUM', 90], ['HARD', 50]] as const) {
    await prisma.assessmentAttempt.create({ data: { userId: stu.id, courseId: dsa.id, topicId: t.id, difficulty: d, questionIds: [], status: 'completed', completedAt: new Date(), score: p, maxScore: 100, percentage: p } });
  }
  await prisma.assessmentAttempt.create({ data: { userId: stu.id, courseId: dsa.id, topicId: ST.id, difficulty: 'EASY', questionIds: [], status: 'completed', completedAt: new Date(), score: 85, maxScore: 100, percentage: 85 } });
  const auth = { Authorization: `Bearer ${signToken({ userId: stu.id, email })}`, 'Content-Type': 'application/json' };

  const browser = await launchBrowser();
  try {
    const A = await openApp(browser, { width: 1280, height: 900 }); const p = A.page;
    await login(p, email); await waitText(p, '#dashGreeting', /Sabbir/);

    // ================================================================ cards
    await go(p, `/assessments/${ST.id}?course=dsa`); await waitText(p, '[data-testid=final-test-card]', /Final Test/);
    await waitText(p, '[data-testid=final-test-card]', /To do|Done/);
    const lockedCard = await text(p, '[data-testid=final-test-card]');
    check(/Stack Final Test/.test(lockedCard) && (await text(p, '[data-testid=ft-badge]')) === 'Locked' && /Done\s*Easy assessment: 80% or above \(your best: 85%\)/.test(await text(p, '#ftPrereqs')) && /To do\s*Medium assessment: 85% or above/.test(await text(p, '#ftPrereqs')) && /To do\s*Hard assessment: complete and submit one attempt/.test(await text(p, '#ftPrereqs')) && !(await p.$('#ftStartBtn')), 'CARD: locked, with the server\'s prerequisites (Easy done, Medium and Hard to do); no start button');
    await go(p, `/assessments/${LL.id}?course=dsa`); await waitText(p, '[data-testid=final-test-card]', /Attempts used/);
    const card = await text(p, '[data-testid=final-test-card]');
    check((await text(p, '[data-testid=ft-badge]')) === 'Unlocked' && /6 questions, about 30 minutes/.test(card) && /pass mark 70%/.test(card) && /Attempts used: 0 of 3/.test(card) && /Start exam/.test(await text(p, '#ftStartBtn')), 'CARD: unlocked with the server\'s plan (6 questions, 30 minutes, pass 70%, 0 of 3 attempts)');

    // ================================================================ rules dialog
    await p.click('#ftStartBtn'); await p.waitForSelector('#ftIntro');
    const intro = await text(p, '#ftIntro');
    check(/before you start/.test(intro) && /6 questions covering the whole topic/.test(intro) && /One 30-minute timer/.test(intro) && /Pass mark: 70%\. You have 3 attempts in total, with 0 hours between attempts\./.test(intro) && /the second time the exam is submitted immediately/.test(intro) && (await p.getAttribute('#ftIntro', 'role')) === 'dialog', 'RULES: the dialog states the server\'s rules (questions, timer, pass mark, attempts, tab rule)');
    check(await p.isDisabled('#ftIntroStart'), 'RULES: "Start exam" stays disabled until the rules are acknowledged');
    await p.keyboard.press('Escape'); await sleep(200);
    check(!(await p.$('#ftIntro')) && (await prisma.examAttempt.count()) === 0, 'RULES: Escape closes the dialog and nothing is started');
    await p.click('#ftStartBtn'); await p.check('#ftAck'); await p.click('#ftIntroStart');
    await p.waitForSelector('[data-testid=ft-exam]');
    const att1 = await prisma.examAttempt.findFirst({ where: { userId: stu.id, topicId: LL.id } });
    check(!!att1 && (await urlOf(p)) === `/final-test/${att1!.id}?course=dsa` && /Question 1 of 6/.test(await text(p, '#ftCounter')) && /Linked List - DSA/.test(await text(p, '[data-testid=ft-exam]')), 'EXAM: starting opens the attempt by its id (refresh-safe), 6 questions');
    const view = await (await fetch(`${kit.realBase}/api/exam-attempts/${att1!.id}`, { headers: auth })).json() as any;
    check(view.questions.length === 6 && view.questions.every((q: any) => !('correctAnswer' in q) && !('expectedConcepts' in q) && !('rubric' in q)), 'EXAM: the questions sent to the browser carry no answer key or key points');
    const t0 = await text(p, '#ftTimer');
    check(/^(29|30):\d\d$/.test(t0), 'EXAM: the timer shows the server\'s remaining time', t0);
    await sleep(400);
    check(await noAssistant(p), 'ASSISTANT: not offered during the Final Test');

    // ================================================================ autosave
    await p.click('#ftChips button:nth-child(1)'); const q1 = await qid(p);
    const firstIsMcq = q1.startsWith('X');
    let mcqIdx = 1;
    if (!firstIsMcq) { for (let i = 2; i <= 6; i++) { await p.click(`#ftChips button:nth-child(${i})`); if ((await qid(p)).startsWith('X')) { mcqIdx = i; break; } } }
    const mId = await qid(p);
    const mQ = view.questions.find((q: any) => q.question.startsWith(mId + ':'));
    await p.click(`[role=radio]:has-text("${mId} wrong 1")`);
    check(await waitSaved(att1!.id, (s) => !!s[mQ.id]?.selectedAnswer) && await waitText(p, '#ftSaveStatus', /All answers saved/), 'AUTOSAVE: a multiple-choice answer is saved on the server at once');
    await p.click('text=Clear my answer');
    check(await waitSaved(att1!.id, (s) => !s[mQ.id]), 'AUTOSAVE: "Clear my answer" removes it on the server');
    await p.click(`[role=radio]:has-text("${mId} right")`); await waitSaved(att1!.id, (s) => !!s[mQ.id]);
    let tIdx = 1; for (let i = 1; i <= 6; i++) { await p.click(`#ftChips button:nth-child(${i})`); if (!(await qid(p)).startsWith('X')) { tIdx = i; break; } }
    const tId = await qid(p); const tQ = view.questions.find((q: any) => q.question.startsWith(tId + ':'));
    await p.fill('#ftTextAnswer', 'Each node keeps a pointer to the next node.');
    check(/Saving/.test(await text(p, '#ftSaveStatus')) && await waitSaved(att1!.id, (s) => /pointer/.test(s[tQ.id]?.answerText || '')) && /\d+ \/ 5000/.test(await text(p, '[data-testid=ft-exam]')), 'AUTOSAVE: a written answer is saved shortly after typing (debounced), with a character count');
    check(/Answered 2 of 6/.test(await text(p, '#ftCounts')) && (await p.getAttribute(`#ftChips button:nth-child(${tIdx})`, 'aria-label'))?.includes('(answered)') === true, 'EXAM: chips and counts follow the answers');

    // ================================================================ refresh resumes and is not a tab switch
    await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('[data-testid=ft-exam]');
    await sleep(800);
    const afterReload = await prisma.examAttempt.findUnique({ where: { id: att1!.id } });
    check(afterReload!.tabSwitchCount === 0 && afterReload!.deadlineAt.getTime() === att1!.deadlineAt.getTime() && /Answered 2 of 6/.test(await text(p, '#ftCounts')) && !(await p.$('#ftTabDialog')), 'REFRESH: the same attempt resumes with its saved answers and deadline; a reload is not a tab switch');
    void mcqIdx;

    // ================================================================ first leave: the question on return
    await leaveTab(p);
    check(await p.waitForSelector('#ftTabDialog', { timeout: 8000 }).then(() => true).catch(() => false) && (await p.getAttribute('#ftTabDialog', 'role')) === 'alertdialog', 'TAB: after the first leave the "continue the exam?" question appears');
    const tab1 = await prisma.examAttempt.findUnique({ where: { id: att1!.id } });
    check(tab1!.tabSwitchCount === 1 && tab1!.warningState === 'PENDING', 'TAB: the server counted one switch and holds the question open', `${tab1!.tabSwitchCount} ${tab1!.warningState}`);
    await p.keyboard.press('Escape'); await sleep(200);
    check(!!(await p.$('#ftTabDialog')), 'TAB: the question cannot be dismissed without answering');
    const blocked = await fetch(`${kit.realBase}/api/exam-attempts/${att1!.id}/answer`, { method: 'PUT', headers: auth, body: JSON.stringify({ questionId: mQ.id, selectedAnswer: 'B', rev: Date.now() + 5e6 }) });
    check(blocked.status === 409 && (await blocked.json() as any).code === 'CONFIRMATION_REQUIRED', 'TAB: while the question is open the server refuses saves');
    await p.click('#ftTabYes'); await sleep(500);
    check(!(await p.$('#ftTabDialog')), 'TAB: "YES - Continue Exam" closes the question');

    // ================================================================ submit (attempt 1: not passed)
    await p.click('#ftSubmitBtn'); await p.waitForSelector('#ftSubmitDialog');
    check(/You have answered 2 of 6 questions\. The 4 unanswered questions will score 0\./.test(await text(p, '#ftSubmitBody')), 'SUBMIT: the confirmation states answered / unanswered');
    await p.click('text=Keep working'); await sleep(200);
    check(!(await p.$('#ftSubmitDialog')) && (await prisma.examAttempt.findUnique({ where: { id: att1!.id } }))!.status === 'in_progress', '"Keep working" returns to the exam');
    await p.click('#ftSubmitBtn'); await p.click('#ftSubmitNow');
    await p.waitForSelector('[data-testid=ft-result]', { timeout: 30000 });
    const r1 = await prisma.examAttempt.findUnique({ where: { id: att1!.id } });
    const res1 = await text(p, '[data-testid=ft-result]');
    check(r1!.status === 'completed' && r1!.passed === false && (await p.getAttribute('[data-testid=ft-result]', 'data-outcome')) === 'NOT_PASSED' && /Keep going - you are getting closer\./.test(res1), 'RESULT: not passed (the server\'s verdict and wording)', `${r1!.percentage}%`);
    check(new RegExp(`${r1!.score}/${r1!.maxScore}`).test(await text(p, '#ftStats')) && new RegExp(`${r1!.percentage}%`).test(await text(p, '#ftStats')) && /Pass mark: 70%\. You submitted the exam\. Tab switches recorded: 1\./.test(await text(p, '#ftReason')), 'RESULT: score, percentage, pass mark, how it ended and the tab switches');
    check(/Areas to improve/.test(await text(p, '#ftImprove')) && /Attempts used: 1\. Remaining: 2\. You can retake the exam now\./.test(await text(p, '#ftAttemptsLeft')) && /open after you pass, or after you have used all of your attempts/.test(await text(p, '#ftReviewNote')) && !(await p.$('#ftReviewBtn')), 'RESULT: tips, attempts left, and the review stays closed until a pass or the last attempt');
    const gradedCalls = calls.groq.length;
    check(gradedCalls >= 1, 'GRADING: the written answer went through the tutor-AI grading path (fake Groq host)', String(gradedCalls));
    await p.click('text=Back to topic'); await waitText(p, '#ftAttempts', /Attempts used: 1 of 3/);
    check(new RegExp(`Best score: ${r1!.percentage}%`).test(await text(p, '#ftAttempts')) && /Retake exam/.test(await text(p, '#ftStartBtn')) && !!(await p.$('#ftLastResult')), 'CARD: attempts used, best score, "Retake exam" and "View last result"');
    await p.click('#ftLastResult'); check(await waitText(p, '[data-testid=ft-result]', /Keep going/), 'CARD: "View last result" opens the stored result');

    // ================================================================ attempt 2: second leave submits at once (all answers right -> passed)
    await go(p, `/assessments/${LL.id}?course=dsa`); await p.waitForSelector('#ftStartBtn'); await p.click('#ftStartBtn'); await p.check('#ftAck'); await p.click('#ftIntroStart');
    await p.waitForSelector('[data-testid=ft-exam]');
    const att2 = await prisma.examAttempt.findFirst({ where: { userId: stu.id, topicId: LL.id, status: 'in_progress' } });
    const n2 = await answerExam(p, 'all');
    await waitSaved(att2!.id, (s) => Object.keys(s).length === n2, 8000);
    await leaveTab(p); await p.waitForSelector('#ftTabDialog', { timeout: 8000 }); await p.click('#ftTabYes'); await sleep(400);
    await leaveTab(p, 1200, false);
    check(await p.waitForSelector('[data-testid=ft-result]', { timeout: 20000 }).then(() => true).catch(() => false), 'TAB: leaving a second time submits the exam at once (no second question)');
    await p.evaluate(SET_VIS(false, false));
    const r2 = await prisma.examAttempt.findUnique({ where: { id: att2!.id } });
    check(r2!.submitReason === 'AUTO_SUBMITTED_TAB_SWITCH' && r2!.passed === true && (await p.getAttribute('[data-testid=ft-result]', 'data-outcome')) === 'PASSED', 'RESULT: the server submitted it for the tab switch and graded the saved answers (passed)', `${r2!.submitReason} ${r2!.percentage}`);
    check((await text(p, '#ftAchievement')) === 'Topic Master' && /Topic mastery exam passed/.test(await text(p, '[data-testid=ft-result]')) && /You left the exam tab a second time/.test(await text(p, '#ftReason')) && /Tab switches recorded: 2/.test(await text(p, '#ftReason')), 'RESULT: the achievement, why it ended and the two switches');
    check(!!(await p.$('#ftReviewBtn')), 'RESULT: after a pass the review opens');
    await p.click('#ftReviewBtn'); await p.waitForSelector('[data-testid=ft-review]');
    const rv = await text(p, '[data-testid=ft-review]');
    check(/Review Answers & Solutions/.test(rv) && /Marks: \d+ of \d+/.test(rv) && /Correct answer/.test(rv) && /Unverified/.test(rv) && /were not reviewed by an instructor/.test(rv), 'REVIEW: per-question marks, the correct answers, and the unverified-content note');
    await p.click('text=Back to result'); await p.waitForSelector('[data-testid=ft-result]');
    await go(p, `/assessments/${LL.id}?course=dsa`); await waitText(p, '[data-testid=final-test-card]', /already passed/);
    check((await text(p, '[data-testid=ft-badge]')) === 'Topic Master' && /You have already passed this exam\./.test(await text(p, '#ftBlocked')) && !(await p.$('#ftStartBtn')), 'CARD: passed: the achievement badge and no new start');

    // ================================================================ deadline: the server clock moves past the end
    await go(p, `/assessments/${QU.id}?course=dsa`); await p.waitForSelector('#ftStartBtn'); await p.click('#ftStartBtn'); await p.check('#ftAck'); await p.click('#ftIntroStart');
    await p.waitForSelector('[data-testid=ft-exam]');
    const att3 = await prisma.examAttempt.findFirst({ where: { userId: stu.id, topicId: QU.id, status: 'in_progress' } });
    await answerExam(p, 'one'); await waitSaved(att3!.id, (s) => Object.keys(s).length === 1);
    setClockForTests(() => Date.now() + 2 * 3600 * 1000);
    try {
      await p.click('#ftChips button:nth-child(1)'); const id3 = await qid(p);
      if (id3.startsWith('X')) await p.click(`[role=radio]:has-text("${id3} wrong 2")`); else await p.fill('#ftTextAnswer', 'late answer');
      check(await waitText(p, '#ftBanner', /Time is up - submitting your saved answers/, 8000), 'DEADLINE: a save after the end makes the page stop and wait for the server');
      check(await p.waitForSelector('[data-testid=ft-result]', { timeout: 20000 }).then(() => true).catch(() => false) && /The time limit ended, so your saved answers were submitted automatically\./.test(await text(p, '#ftReason')), 'DEADLINE: the server\'s timeout result is shown');
      const r3 = await prisma.examAttempt.findUnique({ where: { id: att3!.id } });
      check(r3!.submitReason === 'AUTO_SUBMITTED_TIMEOUT' && Object.keys((r3!.savedAnswers as any) || {}).length === 1, 'DEADLINE: graded from the answers saved before the end (the late one was refused)');
    } finally { setClockForTests(null); }

    // ================================================================ review_only: waiting for a teacher
    process.env.FINAL_TEST_GRADING_PROVIDER = 'review_only';
    try {
      await go(p, `/assessments/${TR.id}?course=dsa`); await p.waitForSelector('#ftStartBtn'); await p.click('#ftStartBtn'); await p.check('#ftAck'); await p.click('#ftIntroStart');
      await p.waitForSelector('[data-testid=ft-exam]');
      const att4 = await prisma.examAttempt.findFirst({ where: { userId: stu.id, topicId: TR.id, status: 'in_progress' } });
      const g4 = calls.groq.length;
      const n4 = await answerExam(p, 'all'); await waitSaved(att4!.id, (s) => Object.keys(s).length === n4, 8000);
      await p.click('#ftSubmitBtn'); await p.click('#ftSubmitNow');
      await p.waitForSelector('[data-testid=ft-result]', { timeout: 20000 });
      const pend = await text(p, '[data-testid=ft-result]');
      check((await p.getAttribute('[data-testid=ft-result]', 'data-outcome')) === 'PENDING' && /Waiting for a teacher/.test(pend) && /Confirmed so far/.test(pend) && /appear only when every answer is confirmed/.test(pend) && !/%\)?\s*$/.test(await text(p, '#ftStats').catch(() => '')) && !!(await p.$('#ftCheckAgain')), 'PENDING: written answers wait for a teacher; no percentage or pass / fail is shown; "Check again"');
      check(calls.groq.length === g4 && calls.gemini.length === 0, 'PENDING: no AI is asked in review-only mode');
      await p.click('#ftCheckAgain'); check(await waitText(p, '[data-testid=ft-result]', /Waiting for a teacher/), '"Check again" reloads the status');
      await p.click('text=Back to topic'); await waitText(p, '[data-testid=final-test-card]', /teacher is confirming/);
      check(!!(await p.$('#ftPendingBtn')) && !(await p.$('#ftStartBtn')), 'CARD: a pending result shows "View result status", never a second start');
    } finally { delete process.env.FINAL_TEST_GRADING_PROVIDER; }
    await A.ctx.close();

    // ================================================================ layout and contrast
    for (const vp of [{ n: 'desktop', width: 1280, height: 900 }, { n: 'tablet', width: 820, height: 1000 }, { n: 'mobile', width: 390, height: 844 }]) {
      const { ctx, page } = await openApp(browser, vp);
      await login(page, email); await waitText(page, '#dashGreeting', /Sabbir/);
      const screens: [string, string, string][] = [
        ['card unlocked', `/assessments/${QU.id}?course=dsa`, '#ftAttempts'], ['card locked', `/assessments/${ST.id}?course=dsa`, '#ftPrereqs'],
        ['result passed', `/final-test/${att2!.id}?course=dsa`, '#ftAchievement'], ['result not passed', `/final-test/${att1!.id}?course=dsa`, '#ftStats'],
        ['review', `/final-test/${att2!.id}/review?course=dsa`, '[data-testid=ft-review]'],
      ];
      for (const dark of vp.n === 'desktop' ? [false, true] : [false]) {
        if (dark) { await page.click('#themeToggle'); await sleep(700); }
        for (const [name, path, sel] of screens) {
          await go(page, path); await page.waitForSelector(sel, { timeout: 15000 }); await sleep(600);
          if (!dark) check((await overflowX(page)) <= 1, `${vp.n} LAYOUT: ${name} has no horizontal scroll`);
          if (vp.n === 'desktop') { const c = await page.evaluate(CONTRAST_JS) as { bad: string[] }; check(c.bad.length === 0, `CONTRAST (${dark ? 'dark' : 'light'}) ${name}: text meets WCAG AA`, c.bad.slice(0, 4).join(' | ')); }
          if (process.env.LS_SHOTS && vp.n !== 'tablet' && !dark) await page.screenshot({ path: `${process.env.LS_SHOTS}/b5b-${vp.n}-${name.replace(/ /g, '-')}.png`, fullPage: true });
        }
      }
      // the running exam with its dialogs
      await go(page, `/assessments/${QU.id}?course=dsa`); await page.waitForSelector('[data-testid=final-test-card]');
      await prisma.examAttempt.deleteMany({ where: { topicId: QU.id } });
      await go(page, `/assessments/${QU.id}?course=dsa`); await page.waitForSelector('#ftStartBtn'); await page.click('#ftStartBtn'); await page.waitForSelector('#ftIntro');
      check((await overflowX(page)) <= 1, `${vp.n} LAYOUT: the rules dialog has no horizontal scroll`);
      await page.check('#ftAck'); await page.click('#ftIntroStart'); await page.waitForSelector('[data-testid=ft-exam]');
      const id = await qid(page); if (id.startsWith('X')) await page.click(`[role=radio]:has-text("${id} right")`); else await page.fill('#ftTextAnswer', 'pointer node');
      await sleep(900);
      check((await overflowX(page)) <= 1, `${vp.n} LAYOUT: the running exam has no horizontal scroll`);
      if (vp.n === 'desktop') {
        for (const dark of [true, false]) {
          if (!dark) { await page.click('#themeToggle'); await sleep(700); }
          const c = await page.evaluate(CONTRAST_JS) as { bad: string[] }; check(c.bad.length === 0, `CONTRAST (${dark ? 'dark' : 'light'}) running exam: text meets WCAG AA`, c.bad.slice(0, 4).join(' | '));
        }
        await page.click('#ftSubmitBtn'); await page.waitForSelector('#ftSubmitDialog');
        const c = await page.evaluate(CONTRAST_JS) as { bad: string[] }; check(c.bad.length === 0, 'CONTRAST (light) submit dialog: text meets WCAG AA', c.bad.slice(0, 4).join(' | '));
        await page.click('text=Keep working');
      }
      if (process.env.LS_SHOTS && vp.n !== 'tablet') await page.screenshot({ path: `${process.env.LS_SHOTS}/b5b-${vp.n}-exam.png`, fullPage: true });
      await prisma.examAttempt.deleteMany({ where: { topicId: QU.id } });
      await ctx.close();
    }

    check(kit.pageErrors.length === 0, 'no uncaught JavaScript errors', kit.pageErrors.slice(0, 3).join(' | '));
    check(kit.external.every((u) => /fonts\.(googleapis|gstatic)\.com/.test(u)), 'NETWORK (browser): nothing but the (blocked) web-font host was contacted', kit.external.filter((u) => !/fonts\./.test(u)).slice(0, 3).join(' '));
    check(calls.other.length === 0 && calls.gemini.length === 0, 'NETWORK (server): no real host and no Gemini call', calls.other.slice(0, 3).join(' '));
  } finally {
    setClockForTests(null); await browser.close(); server.close(); await prisma.$disconnect();
  }
  console.log(`\n${passed} passed, ${failed} failed (LearnSight React Batch 5b: Topic Final Test; real Chromium + real app + minova_test; AI mocked)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
