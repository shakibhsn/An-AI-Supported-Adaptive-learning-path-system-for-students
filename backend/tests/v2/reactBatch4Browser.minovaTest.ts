/**
 * LEARNSIGHT REACT, BATCH 4 (practice: adaptive practice, follow-up verification quiz, before / after), real Chromium + the BUILT frontend-react/dist
 * + the real Express app + `minova_test`. No AI endpoint is involved in these screens; the adaptive difficulty, scoring, mastery blending, follow-up
 * scoring and learning-path regeneration are the REAL backend.
 *  - practice: opened from Learning Materials; the server's difficulty and reason; A-D labels by position over shuffled options; answers lock with
 *    instant right / wrong feedback and the explanation; every answer recorded EXACTLY ONCE (quick clicks, a failed save retried with the next
 *    answer); StudyGuard PRACTICE span; no assistant; a second session adapts (demoted to EASY); empty pool; missing course;
 *  - follow-up: reached by "Complete Practice Session", no answers in the browser, per-course answers kept across course tabs, nothing-answered rule,
 *    QUIZ span, no assistant; a course without follow-up questions;
 *  - before / after: averages and per-topic lines from the real response, bands of the real averages, no false "remediated" claim, path update
 *    message, links; survives a refresh, not carried into a new session;
 *  - 1280 / 820 / 390 layout; contrast light and dark.
 * Run (after `npm run build` in frontend-react): npx tsx tests/v2/reactBatch4Browser.minovaTest.ts
 */
import '../integration/testEnv';
process.env.API_PER_USER_PER_MIN = '100000';     // this suite loads many screens per minute; the app's own limiter is NOT changed, only this test process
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

declare const document: any; declare const location: any; declare const window: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PASSWORD = 'LearnSight-Batch4-2026!';
const waitText = (page: Page, sel: string, re: RegExp, ms = 10000) => page.waitForFunction(([s, src]: [string, string]) => { const e = document.querySelector(s); return !!e && new RegExp(src).test(e.textContent || ''); }, [sel, re.source] as [string, string], { timeout: ms }).then(() => true).catch(() => false);
const text = async (page: Page, sel: string) => (await page.textContent(sel).catch(() => '')) || '';
const urlOf = (page: Page) => page.evaluate(() => location.pathname + location.search);
const overflowX = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
async function login(page: Page, email: string) { await page.waitForSelector('#loginEmail'); await page.fill('#loginEmail', email); await page.fill('#loginPassword', PASSWORD); await page.click('button[type=submit]'); }
const go = async (page: Page, path: string) => { await page.goto('http://app.test' + path, { waitUntil: 'domcontentloaded' }); };
const choose = (page: Page, optionText: string) => page.click(`[role=radio]:has-text("${optionText}")`);
const qid = async (page: Page, sel: string) => (await text(page, sel)).split(':')[0].trim();
const noAssistant = async (page: Page) => !(await page.$('button[aria-controls=aiAssistantPanel]')) && !(await page.$('#askAiChip'));

async function main() {
  if (!fs.existsSync(DIST + '/index.html')) throw new Error('frontend-react/dist is missing: run "npm run build" in frontend-react first');
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); kit.realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const dsa = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures and Algorithms' } });
  const oop = await prisma.course.create({ data: { code: 'OOP', name: 'Object Oriented Programming' } });
  const spl = await prisma.course.create({ data: { code: 'SPL', name: 'Structured Programming' } });   // no follow-up questions
  const T: Record<string, any> = {};
  for (const n of ['Linked List', 'Stack', 'Arrays']) T[n] = await prisma.topic.create({ data: { courseId: dsa.id, name: n } });
  T.Inheritance = await prisma.topic.create({ data: { courseId: oop.id, name: 'Inheritance' } });
  await prisma.topic.create({ data: { courseId: spl.id, name: 'Pointers' } });
  for (const n of ['Linked List', 'Arrays']) await prisma.learningMaterial.create({ data: { courseId: dsa.id, topicId: T[n].id, title: `${n} notes`, type: 'ARTICLE', url: `https://example.edu/${n.replace(' ', '')}`, difficulty: 'EASY', sortOrder: 1 } as any });
  // every question: letter A = "<id> right" (the server shuffles the order), B..D = "<id> wrong 1..3"
  const opts = (id: string) => [{ letter: 'A', text: `${id} right` }, { letter: 'B', text: `${id} wrong 1` }, { letter: 'C', text: `${id} wrong 2` }, { letter: 'D', text: `${id} wrong 3` }];
  const pq = (course: any, topic: string, id: string, extra: Record<string, unknown>) => prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: T[topic].id, question: `${id}: which one is right?`, options: opts(id), correctAnswer: 'A', explanation: `${id} explained: the right one is "${id} right".`, ...extra } as any });
  for (const id of ['P1', 'P2', 'P3', 'P4', 'P5']) await pq(dsa, 'Linked List', id, { difficulty: 'MEDIUM' });
  for (const id of ['E1', 'E2', 'E3']) await pq(dsa, 'Linked List', id, { difficulty: 'EASY' });
  await pq(dsa, 'Linked List', 'X1', { difficulty: 'MEDIUM', subtopic: 'pointers' });        // the Easy / Medium / Hard assessment bank: never served as practice
  await pq(dsa, 'Linked List', 'F1', { isFollowUp: true }); await pq(dsa, 'Linked List', 'F2', { isFollowUp: true }); await pq(dsa, 'Stack', 'F3', { isFollowUp: true });
  await pq(oop, 'Inheritance', 'G1', { isFollowUp: true });

  const email = 'batch4.student@example.test';
  const stu = await prisma.user.create({ data: { name: 'Rafi Ahmed', studentId: '0112310004', email, passwordHash: await hashPassword(PASSWORD) } });
  for (const [n, m, s] of [['Linked List', 30, 'Weak/Critical'], ['Stack', 70, 'Developing'], ['Arrays', 90, 'Mastered']] as const) {
    await prisma.topicMastery.create({ data: { userId: stu.id, courseId: dsa.id, topicId: T[n].id, masteryPercentage: m, status: s, attempts: 1 } });
  }
  const auth = { Authorization: `Bearer ${signToken({ userId: stu.id, email })}` };
  const fu = await (await fetch(`${kit.realBase}/api/courses/${dsa.id}/follow-up`, { headers: auth })).json() as any[];
  check(fu.length === 3 && fu.every((x) => !('correctAnswer' in x)), 'FOLLOW-UP: the verification questions sent to the browser never include the correct answer');

  const browser = await launchBrowser();
  try {
    const A = await openApp(browser, { width: 1280, height: 900 }); const p = A.page;
    await login(p, email); await waitText(p, '#dashGreeting', /Rafi/);

    // ================================================================ practice, opened from Learning Materials
    await go(p, '/materials?course=dsa'); await p.waitForSelector('[data-mat-id]');
    const href = await p.getAttribute(`a[href^="/practice/${T['Linked List'].id}"]`, 'href');
    check(href === `/practice/${T['Linked List'].id}?course=dsa` && !/classic/.test(await text(p, `a[href^="/practice/${T['Linked List'].id}"]`)),'MATERIALS: "Practice <topic>" now opens the migrated practice (not the classic app)', String(href));
    await p.click(`a[href^="/practice/${T['Linked List'].id}"]`);
    await p.waitForSelector('[data-testid=practice-quiz]');
    check(/Practice Question 1 of 5/.test(await text(p, '#practiceCounter')) && /DSA Practice Session/.test(await text(p, '[data-testid=practice-quiz]')), 'PRACTICE: five questions for the topic (Practice Question 1 of 5)');
    check((await text(p, '#practiceDifficulty')) === 'MEDIUM' && /Only 0 recent MEDIUM attempts on record/.test(await text(p, '[data-testid=adaptive-banner]')), 'PRACTICE: the server\'s difficulty and its reason are shown (first visit holds MEDIUM)');
    const ids = new Set<string>();
    for (let i = 1; i <= 5; i++) { await p.click(`#practiceChips button:nth-child(${i})`); ids.add(await qid(p, '#practiceQuestionText')); }
    check([...ids].every((x) => /^P[1-5]$/.test(x)) && ids.size === 5, 'PRACTICE: only MEDIUM practice questions of the topic are served (no follow-up or assessment-bank question)', [...ids].join(','));
    await p.click('#practiceChips button:nth-child(1)');
    const labels = await p.$$eval('[role=radio] > span:first-child', (s: any[]) => s.map((x) => x.textContent));
    check(labels.join('') === 'ABCD', 'PRACTICE: options are labelled A-D by position (the server shuffles them)', labels.join(''));
    await sleep(500);
    check(await noAssistant(p), 'ASSISTANT: not offered during practice (as in the classic app)');
    const span = await prisma.learningActivity.findFirst({ where: { userId: stu.id, activityType: 'PRACTICE', courseId: dsa.id, topicId: T['Linked List'].id } });
    check(!!span && !span.endedAt, 'STUDYGUARD: a PRACTICE span for the topic runs while practising');

    // question 1 wrong: locked, feedback with explanation, the right option marked
    const q1 = await qid(p, '#practiceQuestionText');
    await choose(p, `${q1} wrong 1`);
    check(await waitText(p, '[data-testid=practice-feedback]', /✗ Needs Revision/) && new RegExp(`${q1} explained`).test(await text(p, '[data-testid=practice-feedback]')), 'PRACTICE: a wrong answer shows "Needs Revision" and the explanation at once');
    const right = await p.getAttribute(`[role=radio]:has-text("${q1} right")`, 'class');
    check(/border-emerald-500/.test(right || '') && /border-red-500/.test((await p.getAttribute(`[role=radio]:has-text("${q1} wrong 1")`, 'class')) || ''), 'PRACTICE: the right option and the wrong choice are coloured');
    await p.click(`[role=radio]:has-text("${q1} right")`, { force: true });   // a click on a locked option changes nothing
    check((await p.getAttribute(`[role=radio]:has-text("${q1} wrong 1")`, 'aria-checked')) === 'true' && (await p.getAttribute(`[role=radio]:has-text("${q1} right")`, 'aria-disabled')) === 'true', 'PRACTICE: the answer is locked once chosen');
    check(await p.isDisabled('button:has-text("← Previous Question")'), 'PRACTICE: "Previous" is disabled on the first question');
    // questions 2..5 answered as fast as possible (one right, three wrong): quick clicks must be queued, not dropped or sent twice
    for (let i = 2; i <= 5; i++) {
      await p.click('button:has-text("Next Practice Question →")');
      const id = await qid(p, '#practiceQuestionText');
      await choose(p, i === 2 ? `${id} right` : `${id} wrong 2`);
    }
    check(await waitText(p, '[data-testid=practice-feedback]', /✗ Needs Revision/), 'PRACTICE: feedback on the last question');
    await waitText(p, '[data-testid=practice-save]', /saved to your learning record/);
    for (let t = 0; t < 40 && (await prisma.practiceQuestionAttempt.count({ where: { userId: stu.id } })) < 5; t++) await sleep(250);
    await sleep(1000);                                                     // any duplicate would arrive in this time
    const atts = await prisma.practiceQuestionAttempt.findMany({ where: { userId: stu.id } });
    check(atts.length === 5 && new Set(atts.map((a) => a.questionId)).size === 5 && atts.filter((a) => a.isCorrect).length === 1, 'PRACTICE: every answer is recorded exactly once (5 attempts, 5 questions, 1 correct)', `${atts.length}`);
    check((await p.$$eval('#practiceChips button', (b: any[]) => b.filter((x) => /answered/.test(x.getAttribute('aria-label'))).length)) === 5, 'PRACTICE: the chips mark every answered question');
    const llAfterPractice = (await prisma.topicMastery.findFirst({ where: { userId: stu.id, topicId: T['Linked List'].id } }))!.masteryPercentage;
    check(llAfterPractice !== 30, 'PRACTICE: the backend blended the answers into the topic mastery', String(llAfterPractice));

    // ================================================================ follow-up
    await p.click('button:has-text("Complete Practice Session →")');
    await p.waitForSelector('[data-testid=followup-quiz]');
    check((await urlOf(p)) === '/follow-up/dsa' && /Follow-Up Question 1 of 3/.test(await text(p, '#followupCounter')) && /3 Questions Total/.test(await text(p, '[data-testid=followup-quiz]')) && /DSA Verification Assessment/.test(await text(p, '[data-testid=followup-quiz]')), '"Complete Practice Session" opens the DSA verification quiz (real question count)');
    await sleep(600);
    check(!!(await prisma.learningActivity.findUnique({ where: { id: span!.id } }))?.endedAt, 'STUDYGUARD: leaving practice closes the PRACTICE span');
    check(!!(await prisma.learningActivity.findFirst({ where: { userId: stu.id, activityType: 'QUIZ', courseId: dsa.id, endedAt: null } })) && await noAssistant(p), 'FOLLOW-UP: a QUIZ span runs and the assistant is not offered');
    await p.click('#followupChips button:nth-child(3)');
    check(await p.isDisabled('button:has-text("Verification Quiz & View Mastery")') && /Answer at least one question/.test(await text(p, '[data-testid=followup-quiz]')), 'FOLLOW-UP: nothing answered: submit is disabled and says why');
    await p.click('#followupChips button:nth-child(1)');
    const fAns: Record<string, string> = {};
    for (let i = 0; i < 3; i++) {
      const id = await qid(p, '#followupQuestionText'); fAns[id] = id === 'F3' ? 'F3 wrong 1' : `${id} right`; await choose(p, fAns[id]);
      if (i < 2) await p.click('button:has-text("Next Question →")');
    }
    check(!(await p.$('[data-testid=followup-feedback]')) && !/Correct/.test(await text(p, '[role=radiogroup]')), 'FOLLOW-UP: no right / wrong is revealed before submitting');
    await p.click('[role=tab]:has-text("OOP")');
    check(await waitText(p, '#followupCounter', /Follow-Up Question 1 of 1/) && (await urlOf(p)) === '/follow-up/oop', 'FOLLOW-UP: the course tabs switch to that course\'s quiz');
    await choose(p, 'G1 wrong 3');
    await p.click('[role=tab]:has-text("DSA")'); await waitText(p, '#followupCounter', /of 3/);
    check(/3 of 3 answered/.test(await text(p, '[data-testid=followup-quiz]')), 'FOLLOW-UP: each course keeps its own answers when switching tabs');
    await p.click('#followupChips button:nth-child(3)');
    await p.click('button:has-text("Submit DSA Verification Quiz & View Mastery →")');
    await p.waitForSelector('[data-testid=followup-result]', { timeout: 15000 });
    const res = await text(p, '[data-testid=followup-result]');
    const llPrev = Math.round(llAfterPractice * 10) / 10;
    check((await urlOf(p)) === '/follow-up/dsa/result' && /Learning Progress Verified: DSA/.test(res) && /understanding of Linked List, Stack/.test(res), 'RESULT: title and the topics the quiz measured', res.slice(0, 200));
    const before = await text(p, '[data-testid=before-card]'); const after = await text(p, '[data-testid=after-card]');
    const avgB = Math.round((llPrev + 70) / 2);
    check(new RegExp(`${avgB}% Mastery`).test(before) && new RegExp(`Linked List: was ${llPrev}% \\(now mastered\\)`).test(before) && /Stack: was 70% \(needed work\)/.test(before), 'RESULT: "before" is the real average and each topic\'s previous mastery', before);
    check(/50% Mastery/.test(after) && /Needs Improvement/.test(after) && /Linked List: now 100% \(Mastered\)/.test(after) && /Stack: now 0% \(Weak\/Critical\)/.test(after) && /-70 points/.test(after), 'RESULT: "after" is the real average with its band, each topic\'s new mastery, status and change', after);
    check(/Verification Recorded/.test(res) && !/Gap Successfully Remediated/.test(res), 'RESULT: no "Gap Successfully Remediated" claim while a topic is not mastered');
    check(/Adaptive Path Update:\s*Your learning path has been updated because your mastery changed\./.test(await text(p, '[data-testid=impact]')), 'RESULT: the server\'s learning-path update message');
    const fuAtt = await prisma.followUpAttempt.findMany({ where: { userId: stu.id, courseId: dsa.id } });
    const stackNow = await prisma.topicMastery.findFirst({ where: { userId: stu.id, topicId: T.Stack.id } });
    check(fuAtt.length === 2 && stackNow?.masteryPercentage === 0 && !(await prisma.followUpAttempt.findFirst({ where: { userId: stu.id, courseId: oop.id } })), 'RESULT: the follow-up attempts are stored and the mastery replaced (OOP\'s unsent answers were not submitted)');
    check((await p.getAttribute('a:has-text("View Course Progress Hub →")', 'href')) === '/progress?course=dsa' && (await p.getAttribute('a:has-text("Return to Dashboard")', 'href')) === '/', 'RESULT: "View Course Progress Hub" and "Return to Dashboard" links');
    await p.reload({ waitUntil: 'domcontentloaded' });
    check(await waitText(p, '[data-testid=after-card]', /50% Mastery/), 'RESULT: survives a browser refresh (this session)');
    check(!!(await p.$('button[aria-controls=aiAssistantPanel]')), 'ASSISTANT: offered again on the result screen');
    await p.click('a:has-text("View Course Progress Hub →")');
    check(await waitText(p, 'main', /Stack/) && (await urlOf(p)) === '/progress?course=dsa', 'RESULT: opens the DSA progress hub');

    // ================================================================ second session adapts; a failed save is retried; edge cases
    await go(p, `/practice/${T['Linked List'].id}?course=dsa`); await p.waitForSelector('[data-testid=practice-quiz]');
    check((await text(p, '#practiceDifficulty')) === 'EASY' && /stepping back to EASY/.test(await text(p, '[data-testid=adaptive-banner]')) && /of 3/.test(await text(p, '#practiceCounter')) && /^E[1-3]$/.test(await qid(p, '#practiceQuestionText')), 'ADAPTIVE: after 20% on MEDIUM the next session is EASY, with the server\'s reason');
    await p.route('**/api/practice/submit', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'database unavailable' }) }));
    const e1 = await qid(p, '#practiceQuestionText'); await choose(p, `${e1} right`);
    check(await waitText(p, '[data-testid=practice-save]', /could not be saved yet; it will be sent again with your next answer/) && await waitText(p, '[data-testid=practice-feedback]', /✓ Correct Answer!/), 'SAVE: a failed save is reported in plain words and the feedback still shows');
    await p.unroute('**/api/practice/submit');
    await p.click('button:has-text("Next Practice Question →")'); const e2 = await qid(p, '#practiceQuestionText'); await choose(p, `${e2} right`);
    await waitText(p, '[data-testid=practice-save]', /saved to your learning record/);
    const easy = await prisma.practiceQuestionAttempt.findMany({ where: { userId: stu.id, difficulty: 'EASY' } });
    check(easy.length === 2 && new Set(easy.map((a) => a.questionId)).size === 2, 'SAVE: the failed answer is sent with the next one, each exactly once', String(easy.length));
    await p.click('button:has-text("Next Practice Question →")'); const e3 = await qid(p, '#practiceQuestionText');
    await p.route('**/api/practice/submit', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"down"}' }));
    await choose(p, `${e3} right`); await waitText(p, '[data-testid=practice-save]', /could not be saved/);
    await p.click('button:has-text("Complete Practice Session →")'); await sleep(800);
    check((await urlOf(p)).startsWith('/practice/') && /could not be saved/.test(await text(p, '[data-testid=practice-save]')), 'SAVE: "Complete" does not leave while an answer is unsaved');
    await p.unroute('**/api/practice/submit');
    await p.click('button:has-text("Complete Practice Session →")');
    check(await p.waitForSelector('[data-testid=followup-quiz]').then(() => true).catch(() => false) && (await prisma.practiceQuestionAttempt.count({ where: { userId: stu.id, difficulty: 'EASY' } })) === 3, 'SAVE: the next "Complete" saves the answer and continues');
    await go(p, `/practice/${T.Arrays.id}?course=dsa`);
    check(await waitText(p, 'main', /No MEDIUM practice questions are available for this topic yet/) && !!(await p.$('a:has-text("Back to Learning Materials")')), 'PRACTICE: a topic without practice questions says so and leads back');
    await go(p, `/practice/${T['Linked List'].id}`);
    check(await waitText(p, '[role=alert]', /Practice opens from a topic on Learning Materials/), 'PRACTICE: without a course the page explains where practice starts');
    await go(p, '/follow-up/spl'); check(await waitText(p, 'main', /No follow-up questions are available for SPL yet/), 'FOLLOW-UP: a course without verification questions says so');
    await go(p, '/follow-up'); await p.waitForSelector('[data-testid=followup-quiz]'); check((await urlOf(p)) === '/follow-up/dsa', 'FOLLOW-UP: /follow-up opens the first course');
    await go(p, '/follow-up/oop/result'); check(await waitText(p, 'main', /No verification result for OOP in this session/), 'RESULT: a course without a result in this session offers the quiz');
    await p.click('header >> button[aria-label=Logout]'); await p.waitForSelector('#loginEmail');
    await login(p, email); await p.waitForFunction(() => location.pathname !== '/login', null, { timeout: 10000 });
    await go(p, '/follow-up/dsa/result'); check(await waitText(p, 'main', /No verification result for DSA in this session/), 'SESSION: a new session does not show the previous session\'s result');
    await A.ctx.close();

    // ================================================================ layout and contrast
    for (const vp of [{ n: 'desktop', width: 1280, height: 900 }, { n: 'tablet', width: 820, height: 1000 }, { n: 'mobile', width: 390, height: 844 }]) {
      const { ctx, page } = await openApp(browser, vp);
      await login(page, email); await waitText(page, '#dashGreeting', /Rafi/);
      await go(page, `/practice/${T['Linked List'].id}?course=dsa`); await page.waitForSelector('[data-testid=practice-quiz]');
      const id = await qid(page, '#practiceQuestionText'); await choose(page, `${id} wrong 3`); await waitText(page, '[data-testid=practice-save]', /saved/);
      check((await overflowX(page)) <= 1, `${vp.n} LAYOUT: practice (with feedback) has no horizontal scroll`);
      if (process.env.LS_SHOTS && vp.n !== 'tablet') await page.screenshot({ path: `${process.env.LS_SHOTS}/b4-${vp.n}-practice.png`, fullPage: true });
      const darkPractice = vp.n === 'desktop' ? [false, true] : [];
      for (const dark of darkPractice) {
        if (dark) { await page.click('#themeToggle'); await sleep(700); }
        const c = await page.evaluate(CONTRAST_JS) as { bad: string[] }; check(c.bad.length === 0, `CONTRAST (${dark ? 'dark' : 'light'}) practice: text meets WCAG AA`, c.bad.slice(0, 4).join(' | '));
      }
      await go(page, '/follow-up/oop'); await page.waitForSelector('[data-testid=followup-quiz]'); await choose(page, 'G1 right'); await sleep(300);
      check((await overflowX(page)) <= 1, `${vp.n} LAYOUT: the follow-up quiz has no horizontal scroll`);
      if (vp.n === 'desktop') { const c = await page.evaluate(CONTRAST_JS) as { bad: string[] }; check(c.bad.length === 0, 'CONTRAST (dark) follow-up: text meets WCAG AA', c.bad.slice(0, 4).join(' | ')); }
      if (process.env.LS_SHOTS && vp.n !== 'tablet') await page.screenshot({ path: `${process.env.LS_SHOTS}/b4-${vp.n}-followup.png`, fullPage: true });
      await page.click('button:has-text("Submit OOP Verification Quiz & View Mastery →")'); await page.waitForSelector('[data-testid=followup-result]'); await sleep(500);
      check((await overflowX(page)) <= 1, `${vp.n} LAYOUT: the before / after screen has no horizontal scroll`);
      if (vp.n === 'desktop') {
        check(/Gap Successfully Remediated/.test(await text(page, '[data-testid=followup-result]')) && /No prior data/.test(await text(page, '[data-testid=before-card]')), 'RESULT: every topic mastered: "Gap Successfully Remediated"; no earlier mastery: "No prior data"');
        const c = await page.evaluate(CONTRAST_JS) as { bad: string[] }; check(c.bad.length === 0, 'CONTRAST (dark) before / after: text meets WCAG AA', c.bad.slice(0, 4).join(' | '));
        await page.click('#themeToggle'); await sleep(700);
        const l = await page.evaluate(CONTRAST_JS) as { bad: string[] }; check(l.bad.length === 0, 'CONTRAST (light) before / after: text meets WCAG AA', l.bad.slice(0, 4).join(' | '));
        await go(page, '/follow-up/oop'); await page.waitForSelector('[data-testid=followup-quiz]'); await sleep(500);
        const f = await page.evaluate(CONTRAST_JS) as { bad: string[] }; check(f.bad.length === 0, 'CONTRAST (light) follow-up: text meets WCAG AA', f.bad.slice(0, 4).join(' | '));
      }
      if (process.env.LS_SHOTS && vp.n !== 'tablet') await page.screenshot({ path: `${process.env.LS_SHOTS}/b4-${vp.n}-result.png`, fullPage: true });
      await ctx.close();
    }

    check(kit.pageErrors.length === 0, 'no uncaught JavaScript errors', kit.pageErrors.slice(0, 3).join(' | '));
    check(kit.external.every((u) => /fonts\.(googleapis|gstatic)\.com/.test(u)), 'NETWORK: nothing but the (blocked) web-font host was contacted', kit.external.filter((u) => !/fonts\./.test(u)).slice(0, 3).join(' '));
  } finally {
    await browser.close(); server.close(); await prisma.$disconnect();
  }
  console.log(`\n${passed} passed, ${failed} failed (LearnSight React Batch 4: practice, follow-up, before / after; real Chromium + real app + minova_test)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
