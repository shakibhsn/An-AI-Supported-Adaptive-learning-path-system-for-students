/**
 * LEARNSIGHT REACT, BATCH 3 (learning intelligence: onboarding, diagnostic, learning gaps, AI study plan), real Chromium + the BUILT frontend-react/dist
 * + the real Express app + `minova_test`. The AI study plan (/ai/personalize) is answered by a mock in the browser; the diagnostic, scoring, mastery,
 * gaps and learning-path generation are the REAL backend.
 *  - first-time setup: sign-in -> Welcome -> choose courses -> one diagnostic per course (queue survives a refresh) -> path ready -> dashboard;
 *  - diagnostic: questions without answers in the browser, chips, previous/next, mark for review, unanswered note, submit, server scoring, StudyGuard
 *    QUIZ span, error states (course without questions, nothing answered);
 *  - results: score, accuracy, summary, per-topic breakdown, retake, course link, "View Learning Gap Analysis" vs onboarding "Continue / Finish Setup";
 *  - gaps: ranked weak topics, none, no diagnostic yet; study plan: real path first, request contract, session cache, regenerate, fallback, failure,
 *    no gaps; "AI pick" badge on Learning Materials;
 *  - navigation, direct URLs, refresh, logout clears the session; 1280 / 820 / 390 layout; contrast light and dark.
 * Run (after `npm run build` in frontend-react): npx tsx tests/v2/reactBatch3Browser.minovaTest.ts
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

declare const window: any; declare const document: any; declare const location: any; declare const sessionStorage: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PASSWORD = 'LearnSight-Batch3-2026!';
const waitText = (page: Page, sel: string, re: RegExp, ms = 10000) => page.waitForFunction(([s, src]: [string, string]) => { const e = document.querySelector(s); return !!e && new RegExp(src).test(e.textContent || ''); }, [sel, re.source] as [string, string], { timeout: ms }).then(() => true).catch(() => false);
const text = async (page: Page, sel: string) => (await page.textContent(sel).catch(() => '')) || '';
const urlOf = (page: Page) => page.evaluate(() => location.pathname + location.search);
const overflowX = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
async function login(page: Page, email: string) { await page.waitForSelector('#loginEmail'); await page.fill('#loginEmail', email); await page.fill('#loginPassword', PASSWORD); await page.click('button[type=submit]'); }
const go = async (page: Page, path: string) => { await page.goto('http://app.test' + path, { waitUntil: 'domcontentloaded' }); };

// answer the current question by its option text (the page never knows which one is right)
async function choose(page: Page, optionText: string) { await page.click(`[role=radio]:has-text("${optionText}")`); }

async function main() {
  if (!fs.existsSync(DIST + '/index.html')) throw new Error('frontend-react/dist is missing: run "npm run build" in frontend-react first');
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); kit.realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const dsa = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures and Algorithms', description: 'Core data structures.' } });
  const oop = await prisma.course.create({ data: { code: 'OOP', name: 'Object Oriented Programming' } });
  const spl = await prisma.course.create({ data: { code: 'SPL', name: 'Structured Programming' } });   // no diagnostic questions
  const T: Record<string, any> = {};
  for (const n of ['Arrays', 'Linked List', 'Stack']) T[n] = await prisma.topic.create({ data: { courseId: dsa.id, name: n } });
  T.Inheritance = await prisma.topic.create({ data: { courseId: oop.id, name: 'Inheritance' } });
  await prisma.topic.create({ data: { courseId: spl.id, name: 'Pointers' } });
  // every question: option A = "<id> right" is correct, the others "<id> wrong 1..3"
  const q = (course: any, topic: string, id: string) => prisma.diagnosticQuestion.create({ data: { courseId: course.id, topicId: T[topic].id, question: `${id}: which one is right?`, optionA: `${id} right`, optionB: `${id} wrong 1`, optionC: `${id} wrong 2`, optionD: `${id} wrong 3`, correctAnswer: 'A' } });
  const DQ = ['A1', 'A2', 'L1', 'L2', 'S1', 'S2'];
  for (const id of DQ) await q(dsa, id[0] === 'A' ? 'Arrays' : id[0] === 'L' ? 'Linked List' : 'Stack', id);
  await q(oop, 'Inheritance', 'I1'); await q(oop, 'Inheritance', 'I2');
  await prisma.learningMaterial.create({ data: { courseId: dsa.id, topicId: T['Linked List'].id, title: 'Linked List playlist', type: 'PLAYLIST', url: 'https://www.youtube.com/playlist?list=PLx', difficulty: 'EASY', sortOrder: 1, language: 'EN' } as any });
  await prisma.learningMaterial.create({ data: { courseId: dsa.id, topicId: T.Arrays.id, title: 'Arrays notes', type: 'ARTICLE', url: 'https://example.edu/arrays', difficulty: 'EASY', sortOrder: 1 } as any });
  kit.personalizeRecTitles = ['Linked List playlist'];

  const email = 'batch3.new@example.test';
  const stu = await prisma.user.create({ data: { name: 'Nadia Rahman', studentId: '0112310001', email, passwordHash: await hashPassword(PASSWORD) } });

  // the question list never carries the answer
  const qs = await (await fetch(`${kit.realBase}/api/courses/${dsa.id}/diagnostic`, { headers: { Authorization: `Bearer ${signToken({ userId: stu.id, email })}` } })).json() as any[];
  check(qs.length === 6 && qs.every((x) => !('correctAnswer' in x)), 'DIAGNOSTIC: the questions sent to the browser never include the correct answer');

  const browser = await launchBrowser();
  try {
    // ================================================================ first-time setup (desktop)
    const A = await openApp(browser, { width: 1280, height: 900 }); const p = A.page;
    await login(p, email);
    // First-time setup is the personalized onboarding (course, self-reported topics, initial path). No diagnostic is required; it stays optional.
    check(await p.waitForSelector('[data-testid=onb-step-course]', { timeout: 10000 }).then(() => true).catch(() => false), 'ONBOARDING: a brand-new student is taken to the first-time setup (choose a course) after signing in');
    check(!(await p.$("button[aria-controls=aiAssistantPanel]")) && !(await p.$("#askAiChip")), "ASSISTANT: not offered during first-time setup (as in the classic app)");
    const radios = await p.$$eval('[data-testid=onb-step-course] input[type=radio]', (b: any[]) => b.map((x) => x.checked));
    check(radios.length === 3 && radios.every((x) => !x) && await p.isDisabled('#onbContinue'), 'ONBOARDING: every real course is listed and NONE is chosen by default (no automatic enrollment)');
    await p.click('[data-course-code=dsa]'); await p.click('#onbContinue');
    await p.waitForSelector('[data-testid=onb-step-topics] [data-topic-name="Linked List"]', { timeout: 10000 });
    await p.click('[data-topic-name="Linked List"] input'); await p.click('#onbContinue');
    check(await waitText(p, '[data-testid=onb-step-path]', /Your Personalized DSA Learning Path/) && /Linked List/.test(await text(p, '#onbSelfReported')), 'ONBOARDING: the initial path is shown with the self-reported topic');
    await p.reload({ waitUntil: 'domcontentloaded' });
    check(await waitText(p, '[data-testid=onb-step-path]', /Your Personalized DSA Learning Path/), 'ONBOARDING: the setup survives a browser refresh');
    await p.click('#onbSave');
    check(await waitText(p, '[data-testid=onb-step-done]', /Your learning path is ready/), 'ONBOARDING: saving the path finishes the setup');
    check(!!(await prisma.learningPath.findFirst({ where: { userId: stu.id, courseId: dsa.id, status: 'active' } })) && (await prisma.diagnosticAttempt.count({ where: { userId: stu.id } })) === 0, 'ONBOARDING: the initial DSA learning path is saved and no diagnostic was needed');
    await go(p, '/');
    check(await waitText(p, '#dashGreeting', /Nadia/) && !(await p.$('#onboardingNotice')), 'ONBOARDING: after setup the dashboard has no onboarding notice');
    await p.reload({ waitUntil: 'domcontentloaded' }); await waitText(p, '#dashGreeting', /Nadia/); await sleep(800);
    check((await urlOf(p)) === '/', 'ONBOARDING: once set up, a refresh stays on the dashboard');

    // ================================================================ the optional diagnostic
    await go(p, '/diagnostic/dsa'); await p.waitForSelector('[data-testid=diag-intro]');
    await p.click('text=Start Diagnostic →');
    await p.waitForSelector('[data-testid=diag-quiz]');
    check(/Question 1 of 6/.test(await text(p, '#diagCounter')), 'DIAGNOSTIC: the optional diagnostic is still available after setup (Question 1 of 6)');
    await sleep(600);
    check(!(await p.$('button[aria-controls=aiAssistantPanel]')) && !(await p.$('#askAiChip')), 'ASSISTANT: not offered while the diagnostic questions are open (integrity, as in the classic app)');
    const quizSpan = await prisma.learningActivity.findFirst({ where: { userId: stu.id, activityType: 'QUIZ', courseId: dsa.id } });
    check(!!quizSpan && !quizSpan.endedAt, 'STUDYGUARD: a QUIZ span runs while the diagnostic is open');
    // answer in a mixed order, using chips and previous/next
    const answerOf: Record<string, string> = {};
    for (let i = 0; i < 6; i++) {
      const qt = await text(p, '#diagQuestionText'); const id = qt.split(':')[0];
      if (id === 'S2') { await p.click('button:has-text("Mark for Review")'); }                // leave S2 unanswered, flagged
      else { const pick = id[0] === 'L' ? `${id} wrong 1` : `${id} right`; await choose(p, pick); answerOf[id] = pick; }
      if (i < 5) await p.click('button:has-text("Next Question →")');
    }
    check(/1 question is not answered/.test(await text(p, '[data-testid=diag-quiz]')), 'DIAGNOSTIC: the last question warns that unanswered questions are not counted');
    const s2chip = await p.getAttribute('#diagChips button:nth-child(6)', 'aria-label');
    check(/marked for review/.test(s2chip || '') && !/answered/.test(s2chip || ''), 'DIAGNOSTIC: "Mark for Review" flags the question on its chip', String(s2chip));
    await p.click('#diagChips button:nth-child(1)');
    check(/Question 1 of 6/.test(await text(p, '#diagCounter')) && (await p.getAttribute('[role=radio][aria-checked=true]', 'role')) === 'radio', 'DIAGNOSTIC: chips jump between questions and keep the chosen answer');
    await p.click('button:has-text("← Previous Question")').catch(() => undefined);
    check(await p.isDisabled('button:has-text("← Previous Question")'), 'DIAGNOSTIC: "Previous" is disabled on the first question');
    await p.click('#diagChips button:nth-child(6)');
    await p.click('button:has-text("Submit Diagnostic Assessment →")');
    await p.waitForSelector('[data-testid=diag-result]', { timeout: 15000 });
    const r = await text(p, '[data-testid=diag-result]');
    check((await urlOf(p)) === '/diagnostic/dsa/result' && /DSA Diagnostic Results/.test(r) && /3 \/ 5/.test(r) && /60% Accuracy/.test(r) && /5 Questions Evaluated/.test(r), 'RESULT: the server\'s score of the 5 answered questions (3 / 5, 60%)', r.slice(0, 200));
    check(await p.waitForSelector('button[aria-controls=aiAssistantPanel]', { timeout: 3000 }).then(() => true).catch(() => false), 'ASSISTANT: offered again on the results screen');   // measured in WebKit: it reappears 16-55 ms after the results render
    const br = await text(p, '#diagResultBreakdown');
    check(/Arrays[\s\S]*2\/2 Correct[\s\S]*100% Mastered/.test(br) && /Linked List[\s\S]*0\/2 Correct[\s\S]*0% Weak\/Critical/.test(br) && /Stack[\s\S]*1\/1 Correct/.test(br), 'RESULT: per-topic breakdown (correct / total, score, status)', br);
    check(/most urgent areas to address are[\s\S]*Linked List \(0%\)/.test(r), 'RESULT: the summary names the weakest topic');
    const att = await prisma.diagnosticAttempt.findFirst({ where: { userId: stu.id, courseId: dsa.id } });
    const mastery = await prisma.topicMastery.findMany({ where: { userId: stu.id, courseId: dsa.id } });
    check(!!att && mastery.length === 3, 'RESULT: the attempt and the topic mastery are stored by the backend');
    await sleep(500);
    const ended = await prisma.learningActivity.findUnique({ where: { id: quizSpan!.id } });
    check(!!ended?.endedAt, 'STUDYGUARD: leaving the questions closes the QUIZ span');
    check(/View Learning Gap Analysis/.test(r) && !/Continue Setup|Finish Setup/.test(r), 'RESULT: the optional diagnostic is not part of setup - the result leads to the gap analysis');
    // a second course's optional diagnostic (OOP), perfect score
    await go(p, '/diagnostic/oop'); await p.waitForSelector('[data-testid=diag-intro]');
    await p.click('text=Start Diagnostic →'); await p.waitForSelector('[data-testid=diag-quiz]');
    await choose(p, 'I1 right'); await p.click('button:has-text("Next Question →")'); await choose(p, 'I2 right');
    await p.click('button:has-text("Submit Diagnostic Assessment →")'); await p.waitForSelector('[data-testid=diag-result]');
    check(/2 \/ 2/.test(await text(p, '[data-testid=diag-result]')) && /Great work - no critical weak areas/.test(await text(p, '[data-testid=diag-result]')), 'RESULT: a perfect score shows the no-weak-areas summary');
    await go(p, '/');
    check(await waitText(p, '#dashGreeting', /Nadia/) && await waitText(p, '[data-testid=focus-card]', /DSA|Linked List|Arrays|Stack/) && !(await p.$('#onboardingNotice')), 'DASHBOARD: shows a real learning target and no onboarding notice');

    // ================================================================ gaps
    await go(p, '/gaps?course=dsa');
    check(await waitText(p, '#gapsList', /Priority #1/) && /Linked List \(0% Mastery\)/.test(await text(p, '#gapsList')) && /1 Gap Identified/.test(await text(p, '#gapsBody')) && !/Arrays/.test(await text(p, '#gapsList')), 'GAPS: only the real weak topic is ranked (Linked List, 0%)');
    check(/LearnSight Adaptive Learning Engine will prioritize it/.test(await text(p, '#gapsList')), 'GAPS: the explanation text is kept');
    await p.click('text=← Back to Results');
    check(await waitText(p, '[data-testid=diag-result]', /3 \/ 5/), 'GAPS: "Back to Results" shows this session\'s result');
    await p.click('text=View Learning Gap Analysis (Next Step) →');
    check(await waitText(p, '#gapsList', /Priority #1/), 'RESULT: outside setup the result leads to the gap analysis');
    await p.click('[role=tab]:has-text("OOP Gaps")'); check(await waitText(p, '#gapsList', /No weak topics identified - great work!/) && (await urlOf(p)) === '/gaps?course=oop', 'GAPS: a course without weak topics says so; the course is in the address');
    await p.click('[role=tab]:has-text("SPL Gaps")'); check(await waitText(p, '#gapsList', /No diagnostic results found for SPL/) && !!(await p.$('#gapsList a[href="/diagnostic/spl"]')), 'GAPS: a course without a diagnostic offers it instead of showing an error');

    // ================================================================ study plan
    kit.personalizeMode = 'ok'; const before = kit.personalizeBodies.length;
    await go(p, '/gaps?course=dsa'); await waitText(p, '#gapsList', /Priority/);
    await p.click('text=Generate AI Study Plan →');
    await p.waitForSelector('#planGenerate'); await sleep(600);
    check(kit.personalizeBodies.length === before && !!(await p.$('#planIdle')), 'PLAN: opening the page asks the AI for nothing - the student presses "Generate my study plan"', String(kit.personalizeBodies.length - before));
    await p.click('#planGenerate');
    check(await waitText(p, '#planSummary', /Focus on Linked List before Stack/) && /Watch the Linked List playlist/.test(await text(p, '#planSteps')) && /Why it matters:[\s\S]*Stacks build on it/.test(await text(p, '#planSteps')) && /Recommended materials:[\s\S]*Linked List playlist/.test(await text(p, '#planSteps')) && /You can do this!/.test(await text(p, '#planSteps')) && /45 Minutes Total/.test(await text(p, '#planDuration')), 'PLAN: summary, steps with minutes, topic guidance, recommended materials, encouragement and total duration');
    const pb = kit.personalizeBodies.at(-1);
    check(kit.personalizeBodies.length === before + 1 && pb.courseId === dsa.id && pb.weakTopics?.[0]?.name === 'Linked List' && pb.weakTopics?.[0]?.mastery === 0 && Array.isArray(pb.learningPath) && pb.learningPath.includes('Linked List') && pb.studyTimeMinutes === 60 && pb.learningPreference === 'Video + Practice' && pb.goal === 'Understand DSA fundamentals', 'PLAN: the request keeps the classic contract (real weak topics, the generated path order, 60 minutes)', JSON.stringify(pb));
    check(!(await p.$('#planFallbackNotice')), 'PLAN: a real plan has no fallback notice');
    await go(p, '/'); await go(p, '/study-plan?course=dsa'); await p.waitForSelector('#planGenerate'); await p.click('#planGenerate'); await waitText(p, '#planSummary', /Focus on Linked List/);
    await p.click('nav[aria-label=Main] >> #navDashboard'); await p.click('nav[aria-label=Main] >> #navAiPlan'); await waitText(p, '#planSummary', /Focus on Linked List/);
    check(kit.personalizeBodies.length === before + 2, 'PLAN: moving between screens reuses the plan of this session (a hard refresh asks again)', String(kit.personalizeBodies.length - before));
    await p.click('text=Regenerate plan'); await waitText(p, '#planSummary', /Focus on Linked List/);
    check(kit.personalizeBodies.length === before + 3, 'PLAN: "Regenerate plan" asks for a new one');
    kit.personalizeMode = 'fallback'; await p.click('text=Regenerate plan');
    check(await waitText(p, '#planContent', /AI personalization is temporarily unavailable - showing a fallback plan/), 'PLAN: a fallback plan is labelled as such');
    kit.personalizeMode = 'fail'; await p.click('text=Regenerate plan');
    check(await waitText(p, '#planContent', /We couldn't generate your plan\. Please try again\./), 'PLAN: a failure shows a readable message');
    kit.personalizeMode = 'ok'; await p.click('#planContent >> text=Try again');
    check(await waitText(p, '#planSummary', /Focus on Linked List/), 'PLAN: "Try again" recovers');
    const n0 = kit.personalizeBodies.length;
    await p.click('[role=tab]:has-text("OOP Plan (60m)")'); await p.waitForSelector('#planGenerate'); await p.click('#planGenerate');
    check(await waitText(p, '#planContent', /No weak topics identified for this course yet/) && kit.personalizeBodies.length === n0, 'PLAN: a course without weak topics asks the AI nothing');
    await go(p, '/study-plan?course=dsa'); await p.waitForSelector('#planGenerate'); await p.click('#planGenerate'); await waitText(p, '#planSummary', /Focus/);
    await p.click('text=Start DSA Plan Now →');
    await p.waitForSelector('[data-mat-id]');
    const pick = await p.evaluate(() => Array.from(document.querySelectorAll('[data-mat-id]')).map((li: any) => [li.querySelector('a.mat-link')?.textContent?.replace('(opens in a new tab)', '').trim(), /AI pick/.test(li.textContent)]));
    check((await urlOf(p)) === '/materials?course=dsa' && pick.some(([t, ai]: any) => /Linked List playlist/.test(t) && ai) && pick.some(([t, ai]: any) => /Arrays notes/.test(t) && !ai), 'PLAN: "Start Plan Now" opens the materials, where the plan\'s picks carry "AI pick"', JSON.stringify(pick));

    // ================================================================ navigation, error states, deep links
    await p.click('nav[aria-label=Main] >> #navDiagQuiz');
    await p.waitForSelector('[data-testid=diag-intro]');
    check((await urlOf(p)) === '/diagnostic/dsa' && !!(await p.$('[role=tab]:has-text("DSA")')), 'NAV: "Diagnostic Quiz" opens the diagnostic intro for the first course, with course tabs');
    await p.click('[role=tab]:has-text("SPL")'); await p.click('text=Start Diagnostic →');
    check(await waitText(p, 'main', /Could not load the diagnostic quiz: No diagnostic questions found for this course\./), 'DIAGNOSTIC: a course without questions shows the server\'s message');
    await p.click('[role=tab]:has-text("DSA")'); await p.click('text=Start Diagnostic →'); await p.waitForSelector('[data-testid=diag-quiz]');
    await p.click('button:has-text("Submit Quiz Early")');
    check(await waitText(p, '[data-testid=diag-quiz]', /Could not submit your diagnostic: courseId and at least one answer are required/), 'DIAGNOSTIC: submitting with nothing answered shows the server\'s rule and keeps the quiz');
    await go(p, '/courses/dsa'); await waitText(p, 'main', /Learning Path & Gaps/);
    check((await p.getAttribute('a:has-text("Learning Path & Gaps")', 'href')) === '/gaps?course=dsa', 'COURSE: "Learning Path & Gaps" now opens the migrated gap analysis');
    await go(p, '/diagnostic/dsa/result'); check(await waitText(p, '[data-testid=diag-result]', /3 \/ 5/), 'DEEP LINK: the result page reloads from this session');
    await go(p, '/diagnostic/nope'); check(await waitText(p, '[role=alert]', /does not exist/), 'DEEP LINK: an unknown course is reported');
    // logout clears the session state
    await p.click('header >> button[aria-label=Logout]'); await p.waitForSelector('#loginEmail');
    check(await p.evaluate(() => sessionStorage.getItem('learnsight_session_v1') === null), 'SESSION: logout clears the setup queue and session results');
    // signing in again returns to the page the student was on (here the unknown-course page) and never to the welcome step
    await login(p, email); await p.waitForFunction(() => location.pathname !== '/login', null, { timeout: 10000 }); await sleep(1200);
    check((await urlOf(p)) === '/diagnostic/nope', 'SESSION: signing in again returns to the page the student was on', await urlOf(p));
    await go(p, '/'); await waitText(p, '#dashGreeting', /Nadia/); await sleep(800);
    check((await urlOf(p)) === '/', 'SESSION: a student who has set up is not sent to the first-time setup again');
    await go(p, '/diagnostic/dsa/result'); check(await waitText(p, 'main', /No recent DSA diagnostic result/), 'SESSION: a new session does not show the previous session\'s result');
    await A.ctx.close();

    // ================================================================ layout and contrast
    for (const vp of [{ n: 'desktop', width: 1280, height: 900 }, { n: 'tablet', width: 820, height: 1000 }, { n: 'mobile', width: 390, height: 844 }]) {
      const { ctx, page } = await openApp(browser, vp);
      await login(page, email); await waitText(page, '#dashGreeting', /Nadia/);
      await go(page, '/diagnostic/oop'); await page.click('text=Start Diagnostic →'); await page.waitForSelector('[data-testid=diag-quiz]');
      check((await overflowX(page)) <= 1, `${vp.n} LAYOUT: the diagnostic has no horizontal scroll`);
      if (process.env.LS_SHOTS && vp.n !== 'tablet') await page.screenshot({ path: `${process.env.LS_SHOTS}/b3-${vp.n}-quiz.png`, fullPage: true });
      await choose(page, 'I1 right'); await page.click('button:has-text("Next Question →")'); await choose(page, 'I2 wrong 1');
      const pages: [string, string][] = [['quiz', '[data-testid=diag-quiz]']];
      if (vp.n === 'desktop') {
        const c = await page.evaluate(CONTRAST_JS) as { bad: string[] }; check(c.bad.length === 0, 'CONTRAST (light) diagnostic: text meets WCAG AA', c.bad.slice(0, 4).join(' | '));
      }
      await page.click('button:has-text("Submit Diagnostic Assessment →")'); await page.waitForSelector('[data-testid=diag-result]');
      pages.push(['result', '[data-testid=diag-result]']);
      check((await overflowX(page)) <= 1, `${vp.n} LAYOUT: the result has no horizontal scroll`);
      if (process.env.LS_SHOTS && vp.n !== 'tablet') await page.screenshot({ path: `${process.env.LS_SHOTS}/b3-${vp.n}-result.png`, fullPage: true });
      for (const [path, sel] of [['/gaps?course=oop', '#gapsList'], ['/study-plan?course=oop', '#planContent'], ['/onboarding', '[data-testid=onb-step-course] input']] as const) {
        await go(page, path); await page.waitForSelector(sel, { timeout: 10000, state: 'attached' }); await sleep(400);
        check((await overflowX(page)) <= 1, `${vp.n} LAYOUT: ${path} has no horizontal scroll`);
        if (process.env.LS_SHOTS && vp.n !== 'tablet') await page.screenshot({ path: `${process.env.LS_SHOTS}/b3-${vp.n}-${path.replace(/[^a-z]/g, '')}.png`, fullPage: true });
      }
      if (vp.n === 'desktop') {
        for (const dark of [false, true]) {
          if (dark) { await page.click('#themeToggle'); await sleep(700); }
          for (const [path, sel] of [['/diagnostic/oop/result', '[data-testid=diag-result]'], ['/gaps?course=oop', '#gapsList'], ['/study-plan?course=oop', '#planContent'], ['/onboarding', '[data-testid=onb-step-course] input']] as const) {
            await go(page, path); await page.waitForSelector(sel, { timeout: 10000, state: 'attached' }); await sleep(800);
            const c = await page.evaluate(CONTRAST_JS) as { bad: string[] };
            check(c.bad.length === 0, `CONTRAST (${dark ? 'dark' : 'light'}) ${path}: text meets WCAG AA`, c.bad.slice(0, 4).join(' | '));
          }
        }
      }
      await ctx.close();
    }

    check(kit.pageErrors.length === 0, 'no uncaught JavaScript errors', kit.pageErrors.slice(0, 3).join(' | '));
    check(kit.external.every((u) => /fonts\.(googleapis|gstatic)\.com/.test(u)), 'NETWORK: nothing but the (blocked) web-font host was contacted', kit.external.filter((u) => !/fonts\./.test(u)).slice(0, 3).join(' '));
  } finally {
    await browser.close(); server.close(); await prisma.$disconnect();
  }
  console.log(`\n${passed} passed, ${failed} failed (LearnSight React Batch 3: onboarding, diagnostic, gaps, study plan; real Chromium + real app + minova_test)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
