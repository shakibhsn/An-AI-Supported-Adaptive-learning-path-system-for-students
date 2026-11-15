/**
 * LEARNSIGHT REACT, BATCH 5a (Assessments hub + Topic Assessments Easy / Medium / Hard), real Chromium + the BUILT frontend-react/dist + the real
 * Express app + `minova_test`. Question selection, option shuffling, unlock rules (Easy 80% -> Medium, Medium 85% -> Hard), grading, mastery and the
 * answer review are the REAL backend. Written answers are graded through the REAL Groq code path against a FAKE Groq host answered by a fetch stub
 * in this process (every other outside URL throws), so no provider is contacted and nothing is billed.
 *  - hub: diagnostic, every topic's best Easy / Medium / Hard, follow-up; course tabs; links from the nav, the Course page and Adaptive Learning;
 *  - levels: locked / unlocked with the real thresholds, resume of an attempt in progress (same questions; unsent answers kept on this device);
 *  - quiz: answers never in the browser, MCQ + written answers, chips, unanswered note, StudyGuard QUIZ span, no assistant, one submit only;
 *  - result: below threshold (next level stays locked) and pass (next level unlocked), subtopic breakdown, answer review (statuses, correct answer,
 *    explanation, marks, AI feedback, keyword-fallback label, key points, mastery before -> after, next step), "Review last attempt", refresh;
 *  - errors: a topic without assessment questions, a locked level; 1280 / 820 / 390 layout; contrast light and dark.
 * Run (after `npm run build` in frontend-react): npx tsx tests/v2/reactBatch5aBrowser.minovaTest.ts
 */
import '../integration/testEnv';
import '../helpers/mockGradingProvider';   // AI marking is mocked (a keyword estimate is only provisional now)
process.env.API_PER_USER_PER_MIN = '100000';     // this suite loads many screens per minute; the app's own limiter is NOT changed, only this test process
process.env.GROQ_BREAKER_FAILURES = '100000';    // the forced Groq failures below must not open the breaker for the later attempts
process.env.AI_RATE_PER_USER_PER_MIN = '1000';
delete process.env.GEMINI_FALLBACK_ENABLED; delete process.env.GEMINI_FALLBACK_TASKS;

// ---- provider stub: Groq / Gemini are fake hosts; the real Express app is reached on 127.0.0.1; anything else is blocked ----
const calls = { groq: [] as any[], gemini: [] as any[], other: [] as string[] };
let groqMode: 'ok' | 'failProblem' = 'ok';
const jres = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;
(globalThis as any).fetch = async (url: any, init?: RequestInit) => {
  const u = String(url);
  if (u.startsWith('https://groq.mock/')) {
    const b = JSON.parse(String(init?.body ?? '{}')); calls.groq.push(b);
    let input: any = {}; try { input = JSON.parse(b.messages?.find((m: any) => m.role === 'user')?.content || '{}'); } catch { /* not a grading call */ }
    if (groqMode === 'failProblem' && /^PS/.test(String(input.question || ''))) return jres(500, { error: { message: 'mock outage' } });
    const good = /pointer/i.test(String(input.studentAnswer || '')) && /node/i.test(String(input.studentAnswer || ''));
    const earned = good ? input.maxScore : 0;
    return jres(200, { choices: [{ message: { content: JSON.stringify({ earnedScore: earned, matchedConcepts: good ? ['pointer', 'node'] : [], feedback: good ? 'Good: you explained the pointer and the node.' : 'Mention the pointer and the node.' }) }, finish_reason: 'stop' }] });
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

declare const document: any; declare const location: any; declare const window: any; declare const sessionStorage: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PASSWORD = 'LearnSight-Batch5a-2026!';
const waitText = (page: Page, sel: string, re: RegExp, ms = 15000) => page.waitForFunction(([s, src]: [string, string]) => { const e = document.querySelector(s); return !!e && new RegExp(src).test(e.textContent || ''); }, [sel, re.source] as [string, string], { timeout: ms }).then(() => true).catch(() => false);
const text = async (page: Page, sel: string) => (await page.textContent(sel).catch(() => '')) || '';
const urlOf = (page: Page) => page.evaluate(() => location.pathname + location.search);
const overflowX = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
async function login(page: Page, email: string) { await page.waitForSelector('#loginEmail'); await page.fill('#loginEmail', email); await page.fill('#loginPassword', PASSWORD); await page.click('button[type=submit]'); }
const go = async (page: Page, path: string) => { await page.goto('http://app.test' + path, { waitUntil: 'domcontentloaded' }); };
const qid = async (page: Page) => (await text(page, '#assessQuestionText')).split(':')[0].trim();
const noAssistant = async (page: Page) => !(await page.$('button[aria-controls=aiAssistantPanel]')) && !(await page.$('#askAiChip'));

/** Answers every question by its id: mode 'all' = everything right; 'partial' = 3 MCQ right, 1 MCQ wrong, one short answer and one problem answered, the rest blank. */
async function answerAll(page: Page, mode: 'all' | 'partial') {
  const seen: string[] = [];
  for (let i = 1; i <= 10; i++) {
    await page.click(`#assessChips button:nth-child(${i})`);
    const id = await qid(page); seen.push(id);
    if (id.startsWith('E') || id.startsWith('M')) {
      const mcqIndex = seen.filter((x) => x.startsWith('E') || x.startsWith('M')).length;
      if (mode === 'all' || mcqIndex <= 3) await page.click(`[role=radio]:has-text("${id} right")`);
      else if (mcqIndex === 4) await page.click(`[role=radio]:has-text("${id} wrong 1")`);
    } else {
      // partial: the first short answer (AI-marked) and the first problem (its AI call is forced to fail -> keyword fallback); the others blank
      const sameType = seen.filter((x) => x.slice(0, 2) === id.slice(0, 2)).length;
      if (mode === 'all' || sameType === 1) await page.fill('#assessText', 'Each node keeps a pointer to the next node.');
      else await page.fill('#assessText', '');
    }
  }
  return seen;
}

async function main() {
  if (!fs.existsSync(DIST + '/index.html')) throw new Error('frontend-react/dist is missing: run "npm run build" in frontend-react first');
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); kit.realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const dsa = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures and Algorithms' } });
  const oop = await prisma.course.create({ data: { code: 'OOP', name: 'Object Oriented Programming' } });
  const LL = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Linked List' } });
  const ST = await prisma.topic.create({ data: { courseId: dsa.id, name: 'Stack' } });                  // no assessment questions
  await prisma.topic.create({ data: { courseId: oop.id, name: 'Inheritance' } });
  await prisma.learningMaterial.create({ data: { courseId: dsa.id, topicId: LL.id, title: 'Linked List notes', type: 'ARTICLE', url: 'https://example.edu/ll', difficulty: 'EASY', sortOrder: 1 } as any });
  const opts = (id: string) => [{ letter: 'A', text: `${id} right` }, { letter: 'B', text: `${id} wrong 1` }, { letter: 'C', text: `${id} wrong 2` }, { letter: 'D', text: `${id} wrong 3` }];
  const mcq = (id: string, difficulty: string, subtopic: string) => prisma.practiceQuestion.create({ data: { courseId: dsa.id, topicId: LL.id, question: `${id}: which one is right?`, options: opts(id), correctAnswer: 'A', explanation: `${id} explained.`, difficulty, subtopic, questionType: 'MCQ', maxScore: 1 } as any });
  const written = (id: string, type: string, maxScore: number) => prisma.practiceQuestion.create({ data: { courseId: dsa.id, topicId: LL.id, question: `${id}: explain how a linked list links its nodes.`, options: [], correctAnswer: '', explanation: type === 'SHORT_ANSWER' ? `${id} model explanation.` : null, difficulty: 'EASY', subtopic: 'Traversal', questionType: type, maxScore, expectedConcepts: ['pointer', 'node'] } as any });
  for (let i = 1; i <= 6; i++) await mcq(`E${i}`, 'EASY', i <= 3 ? 'Insertion' : 'Deletion');
  await written('SA1', 'SHORT_ANSWER', 2); await written('SA2', 'SHORT_ANSWER', 2); await written('PS1', 'PROBLEM_SOLVING', 2); await written('PS2', 'PROBLEM_SOLVING', 2);
  for (let i = 1; i <= 10; i++) await mcq(`M${i}`, 'MEDIUM', 'Insertion');

  const email = 'batch5a.student@example.test';
  const stu = await prisma.user.create({ data: { name: 'Tania Islam', studentId: '0112310005', email, passwordHash: await hashPassword(PASSWORD) } });
  await prisma.topicMastery.create({ data: { userId: stu.id, courseId: dsa.id, topicId: LL.id, masteryPercentage: 30, status: 'Weak/Critical', attempts: 1 } });
  const auth = { Authorization: `Bearer ${signToken({ userId: stu.id, email })}`, 'Content-Type': 'application/json' };

  const browser = await launchBrowser();
  try {
    const A = await openApp(browser, { width: 1280, height: 900 }); const p = A.page;
    await login(p, email); await waitText(p, '#dashGreeting', /Tania/);

    // ================================================================ hub
    await p.click('nav[aria-label=Main] >> #navAssessments');
    await p.waitForSelector('[data-topic-row="Linked List"]');
    const hub = await text(p, '[data-testid=assessments-hub]');
    check((await urlOf(p)) === '/assessments' && /Diagnostic Assessment/.test(hub) && /Topic Assessments/.test(hub) && /Follow-up Assessment/.test(hub), 'HUB: the nav opens Assessments (diagnostic, topic assessments, follow-up) for the first course');
    check(!!(await p.$('[data-topic-row="Linked List"]')) && !!(await p.$('[data-topic-row="Stack"]')) && /Easy[\s\S]*Medium[\s\S]*Hard/.test(await text(p, '[data-topic-row="Linked List"]')) && !/%/.test(await text(p, '[data-topic-row="Linked List"]')), 'HUB: every real topic is listed with its Easy / Medium / Hard (no result yet)');
    check((await p.getAttribute('a:has-text("Take Diagnostic"), a:has-text("Retake Diagnostic")', 'href')) === '/diagnostic/dsa' && (await p.getAttribute('a:has-text("Start Follow-up")', 'href')) === '/follow-up/dsa', 'HUB: the diagnostic and follow-up open the migrated screens');
    await p.click('[role=tab]:has-text("OOP")');
    check(await waitText(p, '#topicAssessList', /Inheritance/) && (await urlOf(p)) === '/assessments?course=oop', 'HUB: the course tabs switch course (in the address)');
    await p.click('[role=tab]:has-text("DSA")'); await p.waitForSelector('[data-topic-row="Linked List"]');

    // ================================================================ levels
    await p.click('[data-topic-row="Linked List"] >> text=Open Assessment →');
    await p.waitForSelector('[data-testid=assess-levels]');
    check((await urlOf(p)) === `/assessments/${LL.id}?course=dsa` && /Linked List - DSA/.test(await text(p, '#assessHubTitle')), 'LEVELS: "Open Assessment" opens the topic\'s levels');
    const lv = async (d: string) => text(p, `[data-level=${d}]`);
    check(/10 questions/.test(await lv('EASY')) && /Locked - requires ≥ 80% on EASY/.test(await lv('MEDIUM')) && /Locked - requires ≥ 85% on MEDIUM/.test(await lv('HARD')), 'LEVELS: Easy open; Medium needs 80% on Easy; Hard needs 85% on Medium (the server\'s thresholds)');
    check(await p.isDisabled('[data-level=MEDIUM] button') && await p.isDisabled('[data-level=HARD] button') && !(await p.isDisabled('[data-level=EASY] button')), 'LEVELS: locked levels cannot be started');
    const locked = await (await fetch(`${kit.realBase}/api/topics/${LL.id}/assessment/start`, { method: 'POST', headers: auth, body: JSON.stringify({ difficulty: 'MEDIUM' }) })).json() as any;
    check(/MEDIUM is locked/.test(locked.error || ''), 'LEVELS: the server refuses a locked level as well', JSON.stringify(locked).slice(0, 120));

    // ================================================================ attempt 1 (with a resume in the middle), below the threshold
    await p.click('[data-level=EASY] button');
    await p.waitForSelector('[data-testid=assess-quiz]');
    check(/Question 1 of 10/.test(await text(p, '#assessCounter')) && /DSA · EASY Assessment/.test(await text(p, '[data-testid=assess-quiz]')), 'QUIZ: ten questions of the Easy level');
    const att1 = await prisma.assessmentAttempt.findFirst({ where: { userId: stu.id, difficulty: 'EASY' } });
    const served = (att1!.servedQuestions as any[]);
    check(served.length === 10 && served.filter((q) => q.questionType === 'MCQ').length === 6, 'QUIZ: the server served its type mix (6 multiple choice, 4 written)');
    const viaApi = await (await fetch(`${kit.realBase}/api/topics/${LL.id}/assessment/start`, { method: 'POST', headers: auth, body: JSON.stringify({ difficulty: 'EASY' }) })).json() as any;
    check(viaApi.attemptId === att1!.id && viaApi.questions.every((q: any) => !('correctAnswer' in q)), 'QUIZ: the questions sent to the browser never include the answer (and the same attempt is resumed)');
    await sleep(500);
    check(await noAssistant(p), 'ASSISTANT: not offered while an assessment is open');
    const span = await prisma.learningActivity.findFirst({ where: { userId: stu.id, activityType: 'QUIZ', topicId: LL.id, endedAt: null } });
    check(!!span, 'STUDYGUARD: a QUIZ span for the topic runs during the assessment');
    // two answers, then a refresh: the attempt resumes with the same questions and the answers kept on this device
    await p.click('#assessChips button:nth-child(1)'); const first = await qid(p);
    if (first.startsWith('E')) await p.click(`[role=radio]:has-text("${first} right")`); else await p.fill('#assessText', 'Each node keeps a pointer to the next node.');
    check(/Answered 1 · Unanswered 9/.test(await text(p, '#assessCounts')), 'QUIZ: the answered / unanswered counts follow the answers');
    await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('[data-testid=assess-levels]');
    check(/In progress - resume/.test(await lv('EASY')) && /Resume →/.test(await lv('EASY')), 'RESUME: after a refresh the level shows the attempt in progress');
    await p.click('[data-level=EASY] button'); await p.waitForSelector('[data-testid=assess-quiz]');
    check((await qid(p)) === first && /Answered 1/.test(await text(p, '#assessCounts')) && /continuing the attempt you started earlier/.test(await text(p, '[data-testid=assess-quiz]')), 'RESUME: the same questions come back and the unsent answer is kept on this device');
    groqMode = 'failProblem';
    const order1 = await answerAll(p, 'partial');
    await p.click('#assessChips button:nth-child(10)');
    check(/questions are not answered and will score 0/.test(await text(p, '[data-testid=assess-quiz]')), 'QUIZ: the last question warns that unanswered questions score 0');
    const g0 = calls.groq.length;
    await Promise.all([p.click('button:has-text("Submit Assessment →")'), p.click('button:has-text("Submit Assessment →")', { timeout: 500 }).catch(() => undefined)]);
    await p.waitForSelector('[data-testid=assess-review]', { timeout: 30000 });
    const a1 = await prisma.assessmentAttempt.findUnique({ where: { id: att1!.id } });
    const res1 = await text(p, '[data-testid=assess-result]');
    check(a1!.status === 'pending_review' && (await prisma.assessmentAttempt.count({ where: { userId: stu.id, status: { in: ['completed', 'pending_review'] } } })) === 1, 'SUBMIT: saved once as PROVISIONAL because the AI could not mark one written answer (a second click does not grade again)', String(a1!.status));
    check(new RegExp(`${a1!.score}/${a1!.maxScore}`).test(await text(p, '#assessScore')) && (await text(p, '#assessPercent')) === `${a1!.percentage}%`, 'RESULT: score and percentage are the server\'s', `${a1!.score}/${a1!.maxScore} ${a1!.percentage}`);
    check(/Provisional - Not Official Yet/.test(res1) && /Marking Pending/.test(res1) && /does not unlock the next level or change your mastery/.test(await text(p, '#assessProvisional')) && !!(await p.$('#assessProvisional button:has-text("Re-check marking")')) && !(await p.$('#assessUnlock')), 'RESULT: provisional - "Not Official Yet", an estimate only, no unlock message, a "Re-check marking" button');
    check(/Insertion/.test(await text(p, '#assessBreakdown')) && /Traversal/.test(await text(p, '#assessBreakdown')) && /weak area/.test(await text(p, '#assessBreakdown')), 'RESULT: the subtopic breakdown marks the weak areas');
    const rv1 = await text(p, '[data-testid=assess-review]');
    check(/Answer review/.test(rv1) && /Not answered/.test(rv1) && /Correct answer/.test(rv1) && /Your answer/.test(rv1) && /Incorrect/.test(rv1) && /E\d explained\./.test(rv1), 'REVIEW: per-question status, the correct answer, the student\'s answer and the explanation');
    check(/scored by keyword match - AI marking was unavailable/.test(rv1) && /A complete answer covers[\s\S]*pointer/.test(rv1) && /You did not answer this question\./.test(rv1), 'REVIEW: a written answer the AI could not mark is labelled as keyword-scored; key points and unanswered questions are shown');
    const masteryNow = await prisma.topicMastery.findUnique({ where: { userId_topicId: { userId: stu.id, topicId: LL.id } } });
    check(masteryNow?.masteryPercentage === 30 && (await prisma.assessmentAttempt.count({ where: { userId: stu.id, status: 'completed' } })) === 0, 'PROVISIONAL: mastery is untouched (30%, no attempt counted) and no attempt is completed', JSON.stringify(masteryNow));
    await p.click('#assessProvisional button:has-text("Re-check marking")');
    check(await waitText(p, '#assessProvisional', /AI marking is still unavailable/) && (await prisma.assessmentAttempt.findUnique({ where: { id: att1!.id } }))?.status === 'pending_review', 'RE-CHECK while the AI is still down: stays provisional, says so, answers kept');
    const gradingCalls = calls.groq.slice(g0);
    const graded = gradingCalls.map((b) => { try { return JSON.parse(b.messages.find((m: any) => m.role === 'user').content); } catch { return null; } }).filter(Boolean);
    check(graded.length >= 2 && graded.every((x: any) => Array.isArray(x.expectedConcepts) && typeof x.studentAnswer === 'string' && x.studentAnswer.length > 0) && gradingCalls.every((b) => b.model === 'mock-groq'), 'GRADING: only answered written questions go to the (fake) Groq host, with the question, answer and key points', String(graded.length));
    check(order1.length === 10, 'QUIZ: every chip opens its question');
    await sleep(500);
    // The refresh's own span is closed by StudyGuard's keepalive unload flush. Playwright's request ROUTING (used by this kit for every /api call)
    // does not deliver keepalive requests sent during unload (probe: 0 of 2 routed vs 2 of 2 sent straight to a server), so that one span cannot be
    // observed here; its time is still recorded by the 20-second heartbeats. What CAN be checked: the resumed quiz's span is closed on submit and
    // nothing else is left open.
    const resumed = await prisma.learningActivity.findMany({ where: { userId: stu.id, activityType: 'QUIZ', topicId: LL.id, NOT: { id: span!.id } } });
    for (let t = 0; t < 20 && resumed.length && !(await prisma.learningActivity.findUnique({ where: { id: resumed[0].id } }))?.endedAt; t++) await sleep(250);
    const openOthers = await prisma.learningActivity.count({ where: { userId: stu.id, endedAt: null, NOT: { id: span!.id } } });
    check(resumed.length === 1 && !!(await prisma.learningActivity.findUnique({ where: { id: resumed[0].id } }))?.endedAt && openOthers === 0, 'STUDYGUARD: the resumed quiz had its own QUIZ span, closed on submit; no other span is left open', `${resumed.length} resumed, ${openOthers} other open`);
    check(!!(await p.$('button[aria-controls=aiAssistantPanel]')), 'ASSISTANT: offered again on the result');
    check(await p.evaluate((id: string) => sessionStorage.getItem('learnsight_assess_' + id) === null, att1!.id), 'DRAFT: the device copy of the answers is removed once submitted');

    // ================================================================ attempt 2: pass, Medium unlocks
    await p.click('button:has-text("← Back to Levels")'); await p.waitForSelector('[data-testid=assess-levels]');
    check(!/Best:/.test(await lv('EASY')) && await p.isDisabled('[data-level=MEDIUM] button') && /Review last attempt/.test(await lv('EASY')), 'LEVELS: a provisional result is not a "best" result, Medium is still locked, the last attempt can be opened');
    groqMode = 'ok';
    await p.click('[data-level=EASY] button'); await p.waitForSelector('[data-testid=assess-quiz]');
    check(/Answered 0/.test(await text(p, '#assessCounts')), 'QUIZ: a new attempt starts empty');
    await answerAll(p, 'all');
    await p.click('#assessChips button:nth-child(10)'); await p.click('button:has-text("Submit Assessment →")');
    await p.waitForSelector('[data-testid=assess-review]', { timeout: 30000 });
    const a2 = await prisma.assessmentAttempt.findFirst({ where: { userId: stu.id, status: 'completed' }, orderBy: { completedAt: 'desc' } });
    check(a2!.percentage === 100 && /Assessment Complete/.test(await text(p, '[data-testid=assess-result]')) && /Medium Unlocked ✓/.test(await text(p, '#assessUnlock')), 'RESULT: 100%: "Medium Unlocked"', String(a2!.percentage));
    const rv2 = await text(p, '[data-testid=assess-review]');
    check(/Marks: 2 of 2/.test(rv2) && /Feedback: Good: you explained the pointer and the node\./.test(rv2) && !/keyword match/.test(rv2) && /Level result: passed \(threshold 80%\)/.test(rv2) && /The Medium level is available/.test(rv2), 'REVIEW: AI-marked written answers show marks and feedback; level passed; next step names Medium');
    check(/attempt=/.test(await urlOf(p)), 'RESULT: the finished attempt is in the address');
    await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('[data-testid=assess-review]');
    check(/Easy Assessment Completed/.test(await text(p, '[data-testid=assess-result]')) && /Medium Unlocked ✓/.test(await text(p, '#assessUnlock')) && /mastery for Linked List: /.test(await text(p, '[data-testid=review-mastery]')), 'REFRESH: the result and its review survive a refresh');
    await p.click('button:has-text("← Back to Levels")'); await p.waitForSelector('[data-testid=assess-levels]');
    check(/Best: 100%/.test(await lv('EASY')) && !(await p.isDisabled('[data-level=MEDIUM] button')) && /Locked - requires ≥ 85% on MEDIUM/.test(await lv('HARD')), 'LEVELS: Medium unlocked; Hard still needs 85% on Medium');
    await p.click('[data-level=MEDIUM] button'); await p.waitForSelector('[data-testid=assess-quiz]');
    check(/DSA · MEDIUM Assessment/.test(await text(p, '[data-testid=assess-quiz]')) && /^M\d+$/.test(await qid(p)), 'QUIZ: Medium serves Medium questions');
    await p.click('text=Back to the levels'); await p.waitForSelector('[data-testid=assess-levels]');
    // review the first attempt from the levels list
    await go(p, `/assessments/${LL.id}?course=dsa&attempt=${att1!.id}`); await p.waitForSelector('[data-testid=assess-review]');
    check(/Provisional - Not Official Yet/.test(await text(p, '[data-testid=assess-result]')) && !!(await p.$('#assessProvisional button:has-text("Re-check marking")')), 'REVIEW LINK: an older attempt is rebuilt from its saved review (mastery labelled "current", as the classic app does)', await text(p, '[data-testid=review-mastery]'));
    await p.click('a:has-text("Go to Materials for weak areas")');
    check(await waitText(p, 'main', /Linked List notes/) && (await urlOf(p)) === `/materials?course=dsa&topic=${LL.id}`, 'RESULT: "Go to Materials for weak areas" opens the topic\'s materials');

    // ================================================================ errors, links
    await go(p, `/assessments/${ST.id}?course=dsa`); await p.waitForSelector('[data-testid=assess-levels]');
    await p.click('[data-level=EASY] button');
    check(await waitText(p, '[role=alert]', /Could not start the assessment: No EASY assessment questions are available for Stack yet\./), 'ERROR: a topic without questions shows the server\'s message');
    await go(p, '/assessments'); await waitText(p, '[data-topic-row="Linked List"]', /Easy: 100%/);
    check(/Easy: 100%/.test(await text(p, '[data-topic-row="Linked List"]')) && /Medium/.test(await text(p, '[data-topic-row="Linked List"]')), 'HUB: the best results appear on the hub');
    await go(p, `/assessments/${LL.id}`); check(await waitText(p, '[role=alert]', /open from a topic on the Assessments page/), 'ERROR: without a course the page explains where assessments start');
    await go(p, '/courses/dsa'); await waitText(p, 'main', /Learning Path & Gaps/);
    check((await p.getAttribute('main a:has-text("Assessments")', 'href')) === '/assessments?course=dsa', 'COURSE: "Assessments" opens the migrated hub');
    await A.ctx.close();

    // ================================================================ layout and contrast
    for (const vp of [{ n: 'desktop', width: 1280, height: 900 }, { n: 'tablet', width: 820, height: 1000 }, { n: 'mobile', width: 390, height: 844 }]) {
      const { ctx, page } = await openApp(browser, vp);
      await login(page, email); await waitText(page, '#dashGreeting', /Tania/);
      const screens: [string, string, () => Promise<void>][] = [
        ['hub', '/assessments?course=dsa', async () => { await page.waitForSelector('[data-topic-row="Linked List"]'); }],
        ['levels', `/assessments/${LL.id}?course=dsa`, async () => { await page.waitForSelector('[data-testid=assess-levels]'); }],
        ['quiz', `/assessments/${LL.id}?course=dsa`, async () => { await page.waitForSelector('[data-testid=assess-levels]'); await page.click('[data-level=MEDIUM] button'); await page.waitForSelector('[data-testid=assess-quiz]'); const id = await qid(page); await page.click(`[role=radio]:has-text("${id} right")`); }],
        ['result', `/assessments/${LL.id}?course=dsa&attempt=${att1!.id}`, async () => { await page.waitForSelector('[data-testid=assess-review]'); }],
      ];
      for (const dark of vp.n === 'desktop' ? [false, true] : [false]) {
        if (dark) { await page.click('#themeToggle'); await sleep(700); }
        for (const [name, path, ready] of screens) {
          await go(page, path); await ready(); await sleep(600);
          if (!dark) check((await overflowX(page)) <= 1, `${vp.n} LAYOUT: ${name} has no horizontal scroll`);
          if (vp.n === 'desktop') { const c = await page.evaluate(CONTRAST_JS) as { bad: string[] }; check(c.bad.length === 0, `CONTRAST (${dark ? 'dark' : 'light'}) ${name}: text meets WCAG AA`, c.bad.slice(0, 4).join(' | ')); }
          if (process.env.LS_SHOTS && vp.n !== 'tablet' && !dark) await page.screenshot({ path: `${process.env.LS_SHOTS}/b5a-${vp.n}-${name}.png`, fullPage: true });
        }
      }
      await ctx.close();
    }

    check(kit.pageErrors.length === 0, 'no uncaught JavaScript errors', kit.pageErrors.slice(0, 3).join(' | '));
    check(kit.external.every((u) => /fonts\.(googleapis|gstatic)\.com/.test(u)), 'NETWORK (browser): nothing but the (blocked) web-font host was contacted', kit.external.filter((u) => !/fonts\./.test(u)).slice(0, 3).join(' '));
    check(calls.other.length === 0 && calls.gemini.length === 0, 'NETWORK (server): no real host and no Gemini call; written answers went only to the fake Groq host', calls.other.slice(0, 3).join(' '));
  } finally {
    await browser.close(); server.close(); await prisma.$disconnect();
  }
  console.log(`\n${passed} passed, ${failed} failed (LearnSight React Batch 5a: Assessments hub, Easy / Medium / Hard; real Chromium + real app + minova_test; AI mocked)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
