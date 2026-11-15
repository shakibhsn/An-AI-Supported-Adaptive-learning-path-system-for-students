/**
 * DAY 1 / PHASE 4: COURSE-AGNOSTIC LEARNING EXPERIENCE, real Chromium + the BUILT frontend-react/dist + the real Express app + `minova_test`
 * (no AI provider is contacted; the tutor is mocked in the browser, server grading uses a fake Groq host and anything else throws).
 *
 * A course the code has never heard of ("ZQX - Quantum Basics Zeta", topics Alpha Wave / Beta Spin / Gamma Entangle) is created with materials, diagnostic,
 * practice and Easy / Medium / Hard banks, and every screen is driven for it. Nothing about it is known to the frontend, so if all of this works, a
 * future course needs no frontend change.
 *  - STATIC: no course code (dsa / oop / spl / dbms) is named in the frontend source outside the colour configuration and the quick-prompt content;
 *  - ENROLLMENT: a new signup is enrolled in nothing (no row in any learner table), sees every course, and choosing courses in first-time setup
 *    changes no server data;
 *  - SCREENS for the unknown course: dashboard card, My Courses, Course page, Materials (topic order = the student's learning path), Learning Gaps,
 *    Diagnostic, Practice, Assessments hub, Progress, Profile, onboarding;
 *  - TOPIC ORDER: the Materials topic cards follow the active learning path; without a path they keep the backend (alphabetical) order;
 *  - ASK AI: the course and topic sent to the tutor are the real ones (never another course's topic), generic quick prompts exist for a course with
 *    none written, history survives close / reopen;
 *  - STUDYGUARD: opening a material of the new course is recorded against the new course;
 *  - RULES (unchanged): Easy >= 80% unlocks Medium, Medium >= 85% unlocks Hard, each topic has its own Final Test.
 * Run (after `npm run build` in frontend-react): npx tsx tests/v2/day1CourseAgnosticBrowser.minovaTest.ts
 */
import '../integration/testEnv';
process.env.COURSE_EXAM_V2_ENABLED = 'true'; process.env.V2_RATE_MUTATE = '5000'; process.env.V2_RATE_SAVE = '5000';
process.env.API_PER_USER_PER_MIN = '100000'; process.env.GROQ_BREAKER_FAILURES = '100000'; process.env.AI_RATE_PER_USER_PER_MIN = '1000'; process.env.AUTH_PER_IP_15MIN = '100000';
process.env.FINAL_TEST_SOURCE = 'legacy'; process.env.FINAL_TEST_DURATION_MODE = 'fixed';
delete process.env.FINAL_TEST_GRADING_PROVIDER; delete process.env.GEMINI_FALLBACK_ENABLED; delete process.env.GEMINI_FALLBACK_TASKS;

const calls = { other: [] as string[] };
const jres = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;
(globalThis as any).fetch = async (url: any, init?: RequestInit) => {
  const u = String(url);
  if (u.startsWith('https://groq.mock/')) { let mx = 1; try { mx = JSON.parse(JSON.parse(String(init?.body)).messages.find((m: any) => m.role === 'user').content).maxScore || 1; } catch { /* default */ } return jres(200, { choices: [{ message: { content: JSON.stringify({ earnedScore: mx, matchedConcepts: [], feedback: 'ok' }) }, finish_reason: 'stop' }] }); }
  if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u)) return realFetch(url, init);
  calls.other.push(u); throw new Error('REAL NETWORK BLOCKED IN TESTS: ' + u);
};

import http from 'http';
import fs from 'fs';
import path from 'path';
import type { AddressInfo } from 'net';
import { Page } from 'playwright';
import { DIST, kit, launchBrowser, openApp } from './reactTestKit';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { hashPassword, signToken } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const rt = require('../../src/services/v2/runtime') as typeof import('../../src/services/v2/runtime');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const C = require('../../src/services/examConfig.service') as typeof import('../../src/services/examConfig.service');

declare const document: any; declare const location: any; declare const window: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PASSWORD = 'LearnSight-Courses-2026!';
const ROOT = path.join(__dirname, '..', '..', '..');
const text = async (page: Page, sel: string) => (await page.textContent(sel).catch(() => '')) || '';
const urlOf = (page: Page) => page.evaluate(() => location.pathname + location.search);
async function login(page: Page, email: string) { await page.waitForSelector('#loginEmail'); await page.fill('#loginEmail', email); await page.fill('#loginPassword', PASSWORD); await page.click('button[type=submit]'); }
const go = async (page: Page, p: string) => { await page.goto('http://app.test' + p, { waitUntil: 'domcontentloaded' }); };
const waitFor = (page: Page, fn: () => boolean, ms = 15000) => page.waitForFunction(fn, null, { timeout: ms }).then(() => true).catch(() => false);
const PALETTE_BORDER_L = ['border-l-brand-500', 'border-l-amber-500', 'border-l-emerald-500', 'border-l-sky-500', 'border-l-rose-500', 'border-l-indigo-500'];

async function main() {
  if (!fs.existsSync(DIST + '/index.html')) throw new Error('frontend-react/dist is missing: run "npm run build" in frontend-react first');
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);

  // ================================================================================================ STATIC: no course is named in the frontend code
  {
    const allowed = [/config[\\/]courseTheme\.ts$/, /ai-assistant[\\/]utils[\\/]prompts\.ts$/, /\.test\.tsx?$/];
    const hits: string[] = [];
    const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(e.name) && !allowed.some((a) => a.test(p))) { fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => { const code = line.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, '').replace(/^\s*\*.*$/, ''); if (/\b(dsa|oop|spl|dbms)\b/i.test(code)) hits.push(`${path.relative(ROOT, p)}:${i + 1}: ${code.trim().slice(0, 80)}`); }); } } };
    walk(path.join(ROOT, 'frontend-react', 'src'));
    check(hits.length === 0, 'STATIC: no course code (DSA, OOP, SPL, DBMS) is named in the frontend source outside the colour configuration and the quick-prompt content', hits.slice(0, 4).join(' | '));
    check(!/'Linked Lists'/.test(fs.readFileSync(path.join(ROOT, 'frontend-react', 'src', 'features', 'ai-assistant', 'components', 'FloatingAssistant.tsx'), 'utf8')), 'STATIC: the assistant has no built-in fallback topic from one particular course');
  }

  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  C.resetExamInfrastructureCache(); rt.resetV2Ready(); if (!(await rt.v2Ready(true))) throw new Error('v2 tables missing in minova_test');
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); kit.realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const apiAs = async (token: string | null, method: string, p: string, body?: unknown) => { const r = await fetch(`${kit.realBase}/api${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); let json: any = null; try { json = await r.json(); } catch { /* empty */ } return { status: r.status, json }; };

  // ------------------------------------------------------------------------------------------------ data: a known course and a course nobody coded for
  const known = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures and Algorithms', description: 'Known course.' } });
  const kt = await prisma.topic.create({ data: { courseId: known.id, name: 'Linked List' } });
  const zqx = await prisma.course.create({ data: { code: 'ZQX', name: 'Quantum Basics Zeta', description: 'A course the frontend has never heard of.' } });
  const T: Record<string, any> = {};
  for (const n of ['Alpha Wave', 'Beta Spin', 'Gamma Entangle', 'Delta Drift']) T[n] = await prisma.topic.create({ data: { courseId: zqx.id, name: n } });
  const opts = (id: string) => [{ letter: 'A', text: `${id} right` }, { letter: 'B', text: `${id} wrong 1` }, { letter: 'C', text: `${id} wrong 2` }, { letter: 'D', text: `${id} wrong 3` }];
  const dq = (topic: any, id: string) => prisma.diagnosticQuestion.create({ data: { courseId: zqx.id, topicId: topic.id, question: `${id}: which one is right?`, optionA: `${id} right`, optionB: `${id} wrong 1`, optionC: `${id} wrong 2`, optionD: `${id} wrong 3`, correctAnswer: 'A' } });
  for (const n of ['Alpha Wave', 'Beta Spin', 'Gamma Entangle']) for (let i = 1; i <= 4; i++) await dq(T[n], `${n[0]}${i}`);
  await prisma.learningMaterial.create({ data: { courseId: zqx.id, topicId: T['Alpha Wave'].id, title: 'Alpha Wave notes', type: 'ARTICLE', url: 'https://example.edu/alpha', difficulty: 'EASY', sortOrder: 1 } as any });
  await prisma.learningMaterial.create({ data: { courseId: zqx.id, topicId: T['Beta Spin'].id, title: 'Beta Spin notes', type: 'ARTICLE', url: 'https://example.edu/beta', difficulty: 'EASY', sortOrder: 1 } as any });
  await prisma.learningMaterial.create({ data: { courseId: zqx.id, topicId: T['Gamma Entangle'].id, title: 'Gamma Entangle notes', type: 'ARTICLE', url: 'https://example.edu/gamma', difficulty: 'EASY', sortOrder: 1 } as any });
  const pq = (data: any) => prisma.practiceQuestion.create({ data: { courseId: zqx.id, options: [], correctAnswer: '', ...data } as any });
  for (let i = 1; i <= 5; i++) await pq({ topicId: T['Gamma Entangle'].id, question: `GP${i}: which one is right?`, options: opts(`GP${i}`), correctAnswer: 'A', explanation: 'x', difficulty: 'MEDIUM' });
  const bank = async (topic: any, diff: string, mcq: number, sa: number, ps: number) => {
    for (let i = 1; i <= mcq; i++) await pq({ topicId: topic.id, question: `${diff[0]}${topic.name[0]}${i}: which one is right?`, options: opts(`${diff[0]}${topic.name[0]}${i}`), correctAnswer: 'A', explanation: `Explained ${i}.`, difficulty: diff, subtopic: i % 2 ? 'Odd' : 'Even', questionType: 'MCQ', maxScore: 1 });
    for (let i = 1; i <= sa; i++) await pq({ topicId: topic.id, question: `${diff[0]}SA${i}: explain.`, difficulty: diff, subtopic: 'Text', questionType: 'SHORT_ANSWER', maxScore: 2, expectedConcepts: ['wave', 'state'], explanation: 'Model.' });
    for (let i = 1; i <= ps; i++) await pq({ topicId: topic.id, question: `${diff[0]}PS${i}: solve.`, difficulty: diff, subtopic: 'Text', questionType: 'PROBLEM_SOLVING', maxScore: 2, expectedConcepts: ['wave', 'state'] });
  };
  // Beta and Alpha: pure multiple choice, so a score is exact (7 right of 10 = 70%); Gamma also has written questions, for its Final Test
  for (const n of ['Alpha Wave', 'Beta Spin', 'Gamma Entangle']) { for (const d of ['EASY', 'MEDIUM', 'HARD']) await bank(T[n], d, 10, d === 'EASY' && n === 'Gamma Entangle' ? 2 : 0, d === 'EASY' && n === 'Gamma Entangle' ? 2 : 0); }
  await prisma.examConfig.create({ data: { topicId: T['Gamma Entangle'].id, durationSeconds: 1800, passPercentage: 50, distribution: { MCQ: 4, SHORT_ANSWER: 1, PROBLEM_SOLVING: 1, CODING: 0 }, maxAttempts: 3, cooldownHours: 0 } });
  await prisma.examConfig.create({ data: { topicId: T['Alpha Wave'].id, durationSeconds: 1800, passPercentage: 50, distribution: { MCQ: 4, SHORT_ANSWER: 1, PROBLEM_SOLVING: 1, CODING: 0 }, maxAttempts: 3, cooldownHours: 0 } });
  const mk = async (name: string, email: string, sid: string) => { const u = await prisma.user.create({ data: { name, email, studentId: sid, passwordHash: await hashPassword(PASSWORD) } }); return { ...u, token: signToken({ userId: u.id, email }) }; };
  const stu = await mk('Zed Learner', 'zed@example.test', '0112310101');     // takes the ZQX diagnostic: has a learning path
  const fresh = await mk('Fresh Face', 'fresh@example.test', '0112310102');  // nothing at all (ordering without a path)

  // ================================================================================================ ENROLLMENT (a real signup through the real API)
  const reg = await apiAs(null, 'POST', '/auth/register', { name: 'New Signup', studentId: '0112310999', universityEmail: 'new.signup@bscse.uiu.ac.bd', password: PASSWORD, confirmPassword: PASSWORD });
  check(reg.status === 201 || reg.status === 200, 'ENROLLMENT: a new student can sign up through the real API', `${reg.status} ${JSON.stringify(reg.json).slice(0, 100)}`);
  const newId = reg.json?.user?.id as string;
  const learnerTables = ['TopicMastery', 'DiagnosticAttempt', 'LearningPath', 'PracticeAttempt', 'FollowUpAttempt', 'AIInteraction', 'PracticeQuestionAttempt', 'LearningActivity', 'MaterialCompletion', 'AssessmentAttempt', 'ExamAttempt', 'TopicExamResult', 'UserRole'];
  const counts = async (uid: string) => { let n = 0; for (const t of learnerTables) n += Number(((await prisma.$queryRawUnsafe(`SELECT count(*)::int c FROM "${t}" WHERE "userId" = $1`, uid)) as any[])[0].c); return n; };
  check((await counts(newId)) === 0, 'ENROLLMENT: a new signup has no row in any learner table (enrolled in nothing, no role, no progress)');
  const courseList = await apiAs(reg.json.token, 'GET', '/courses');
  check(courseList.status === 200 && courseList.json.length === 2 && courseList.json.some((c: any) => c.code === 'ZQX'), 'ENROLLMENT: the new student is offered every course, including one nobody coded for');
  const prog = await apiAs(reg.json.token, 'GET', '/progress');
  check(prog.status === 200 && prog.json.every((p: any) => (p.topicsAssessed || 0) === 0 && (p.topicsCompleted || 0) === 0), 'ENROLLMENT: and has no progress in any of them');

  // a learning history for `stu` in ZQX through the real API: Gamma weakest (0%), Beta 50%, Alpha 100%
  const dqs = (await apiAs(stu.token, 'GET', `/courses/${zqx.id}/diagnostic`)).json as any[];
  const pick = (q: any, i: number) => (/^A/.test(q.question) ? 'A' : /^B/.test(q.question) ? (i % 2 ? 'A' : 'B') : 'B');
  const sub = await apiAs(stu.token, 'POST', '/diagnostic/submit', { courseId: zqx.id, answers: dqs.map((q, i) => ({ questionId: q.id, selectedAnswer: pick(q, i) })) });
  const gen = await apiAs(stu.token, 'POST', '/learning-path/generate', { courseId: zqx.id });
  const lpath = (await apiAs(stu.token, 'GET', `/learning-path/${zqx.id}`)).json as any;
  const pathNames: string[] = (lpath?.items || []).map((i: any) => i.topic.name);
  const alphaOrder = (await apiAs(stu.token, 'GET', `/courses/${zqx.id}/materials`)).json.topics.map((t: any) => t.topicName) as string[];
  check(sub.status === 200 && gen.status < 300 && pathNames.length >= 2, 'SETUP: a diagnostic and an adaptive learning path (the weak topics) exist for the unknown course', `${sub.status} ${gen.status} ${pathNames.join(',')}`);
  check(JSON.stringify(pathNames.filter((n) => alphaOrder.includes(n))) !== JSON.stringify(alphaOrder.filter((n) => pathNames.includes(n))), 'SETUP: the path order differs from the backend order (so an ordering test can tell them apart)', `${pathNames.join(',')} vs ${alphaOrder.join(',')}`);

  const browser = await launchBrowser();
  try {
    // ------------------------------------------------------------------------------------------ the signup, in the browser
    {
      const { ctx, page } = await openApp(browser, { width: 1280, height: 900 });
      await go(page, '/login'); await page.waitForSelector('#loginEmail');
      await login(page, 'new.signup@bscse.uiu.ac.bd'); await page.fill('#loginPassword', PASSWORD).catch(() => undefined);
      await waitFor(page, () => !!document.querySelector('#dashGreeting, [data-testid=welcome]'));
      await sleep(900);
      const here = await urlOf(page);
      check(here === '/' || here === '/welcome', 'ENROLLMENT (browser): the new student lands on the dashboard or first-time setup', here);
      await go(page, '/'); await waitFor(page, () => document.querySelectorAll('#dashCourseGrid [data-course-code]').length === 2);
      const grid = await text(page, '#dashCourseGrid');
      check(/ZQX/.test(grid) && /Quantum Basics Zeta/.test(grid) && /DSA/.test(grid) && (grid.match(/Not started/g) || []).length === 2, 'DASHBOARD: both courses are listed as "Not started"; the unknown course shows its real name');
      check(!!(await page.$('#onboardingNotice')), 'DASHBOARD: a student with no diagnostic anywhere is invited to first-time setup');
      const before = await counts(newId);
      await go(page, '/onboarding/courses'); await page.waitForSelector('[data-testid=choose-courses]');
      const chooser = await text(page, '[data-testid=choose-courses]');
      check(/ZQX/.test(chooser) && /Quantum Basics Zeta/.test(chooser) && /DSA/.test(chooser), 'ONBOARDING: "Choose your courses" lists the real courses, including the unknown one');
      await page.locator('[data-testid=choose-courses] input[type=checkbox]').first().check().catch(() => undefined);
      await page.locator('[data-testid=choose-courses] button:has-text("Continue")').click().catch(() => undefined); await sleep(900);
      check((await counts(newId)) === before, 'ONBOARDING: choosing courses changes no server data (nothing enrolled, nothing deleted)');
      await go(page, '/courses'); await waitFor(page, () => document.querySelectorAll('#myCoursesGrid [data-course-code]').length === 2);
      check((await page.$$('#myCoursesGrid [data-course-code]')).length === 2 && !(await page.$('#availableCoursesGrid')), 'MY COURSES: every course is listed for a student who has not started any');
      await ctx.close();
    }

    // ------------------------------------------------------------------------------------------ every screen for the unknown course
    {
      const { ctx, page } = await openApp(browser, { width: 1280, height: 900 });
      await go(page, '/login'); await login(page, stu.email); await waitFor(page, () => !!document.querySelector('#dashGreeting')); await sleep(800);
      const card = await page.evaluate(() => { const c = document.querySelector('#dashCourseGrid [data-course-code=zqx]') as any; return c ? { text: c.textContent, cls: c.querySelector('[class*="text-"]')?.className || '' } : null; });
      check(!!card && /ZQX/.test(card.text) && /Quantum Basics Zeta/.test(card.text), 'DASHBOARD: a course nobody coded for gets a card with its own name');
      check(await page.evaluate(() => { const c = document.querySelector('#dashCourseGrid [data-course-code=zqx]') as any; return !!c && /(brand|amber|emerald|sky|rose|indigo)-\d+/.test(c.innerHTML); }), 'DASHBOARD: it is given one of the course accent colours automatically');
      await go(page, '/courses/zqx'); await waitFor(page, () => /Topics/.test(document.querySelector('main')?.textContent || ''));
      const head = await text(page, 'main');
      check(/Quantum Basics Zeta/.test(head) && /Alpha Wave/.test(head) && /Beta Spin/.test(head) && /Gamma Entangle/.test(head), 'COURSE PAGE: the unknown course shows its name and every real topic');
      check(await page.evaluate((cls: string[]) => !!document.querySelector('main h1')?.closest(cls.map((c) => '.' + c).join(',')), PALETTE_BORDER_L), 'COURSE PAGE: the header card uses an accent from the course palette');
      check(await page.evaluate(() => Array.from(document.querySelectorAll('main a')).some((a: any) => /materials\?course=zqx/.test(a.getAttribute('href') || ''))), 'COURSE PAGE: links carry the course code in the address');

      // topic order on Materials follows the learning path
      await go(page, '/materials?course=zqx'); await waitFor(page, () => document.querySelectorAll('[id^=mat-topic-]').length === 3); await sleep(500);
      const order = await page.evaluate(() => Array.from(document.querySelectorAll('[id^=mat-topic-]')).map((c: any) => c.querySelector('h2')?.textContent?.trim()));
      const expected = pathNames.filter((n) => order.includes(n));
      check(JSON.stringify(order.filter((n: string) => expected.includes(n))) === JSON.stringify(expected), 'MATERIALS: the topic cards follow the student\'s learning path', `${order.join(',')} vs ${expected.join(',')}`);
      // search + current-topic selector on the unknown course
      await page.fill('#currentTopicSearch', 'beta').catch(() => undefined); await sleep(300);
      const opt = page.locator('[role=option]:has-text("Beta Spin")').first(); if (await opt.count()) { await opt.click(); await sleep(500); }
      check((await urlOf(page)).includes('topic=') && /Beta Spin/.test(await text(page, '#currentTopicName')), 'MATERIALS: searching and choosing a topic sets the Current Topic and the address');

      await go(page, '/gaps?course=zqx'); await waitFor(page, () => /Priority #1/.test(document.querySelector('#gapsList')?.textContent || ''));
      check(/Gamma Entangle/.test(await text(page, '#gapsList')), 'LEARNING GAPS: the weakest topic of the unknown course is ranked first');
      await go(page, '/diagnostic/zqx?start=1'); await waitFor(page, () => !!document.querySelector('#diagQuestionText'));
      check(/Question 1 of 12/.test(await text(page, '#diagCounter')) && /ZQX Diagnostic/.test(await text(page, '[data-testid=diag-quiz]')), 'DIAGNOSTIC: the unknown course\'s questions load and the quiz names the course');
      await go(page, `/practice/${T['Gamma Entangle'].id}?course=zqx`); await waitFor(page, () => !!document.querySelector('[data-testid=practice-quiz]'));
      check(/Gamma Entangle|GP1/.test(await text(page, 'main')), 'PRACTICE: adaptive practice runs for a topic of the unknown course');
      await go(page, '/assessments?course=zqx'); await waitFor(page, () => document.querySelectorAll('[data-topic-row]').length === 4);
      check((await page.$$('[data-topic-row]')).length === 4, 'ASSESSMENTS HUB: all four topics of the unknown course are listed');
      await go(page, '/progress?course=zqx'); await waitFor(page, () => /Proficiency|Gamma/.test(document.querySelector('main')?.textContent || ''));
      check(/Gamma Entangle/.test(await text(page, 'main')) && /Alpha Wave/.test(await text(page, 'main')), 'PROGRESS: the unknown course shows its topics and mastery');
      await go(page, '/profile'); await waitFor(page, () => !!document.querySelector('main h1')); await sleep(600);
      check(/ZQX/.test(await text(page, 'main')) && /Quantum Basics Zeta|ZQX/.test(await text(page, 'main')), 'PROFILE: course-wise progress includes the unknown course');

      // ------------------------------------------------------------------------------------ Ask AI
      kit.chatBodies.length = 0; kit.chatReply = 'Reply about the course.';
      await go(page, '/materials?course=zqx'); await page.waitForSelector('.ls-ai-fab'); await sleep(700); await page.click('.ls-ai-fab'); await page.waitForSelector('#aiCustomInput');
      const prompts = await page.evaluate(() => Array.from(document.querySelectorAll('#aiAssistantPanel button')).map((b: any) => b.textContent.trim()).filter((t: string) => /\?$|^Explain .* in simple terms$|worked example|check my understanding/.test(t)));
      check(prompts.some((p: string) => /Explain .* in simple terms/.test(p)) && prompts.some((p: string) => /common mistakes/.test(p)), 'ASK AI: a course with no written quick prompts gets generic ones built from its topic', prompts.slice(0, 4).join(' | '));
      await page.fill('#aiCustomInput', 'What should I revise?'); await page.click('#aiAssistantPanel button[type=submit]');
      await waitFor(page, () => /Reply about the course/.test(document.querySelector('#aiChatLog')?.textContent || ''));
      const body = kit.chatBodies.at(-1) || {};
      check(body.courseId === zqx.id && ['Alpha Wave', 'Beta Spin', 'Gamma Entangle', 'Delta Drift'].includes(body.topic), 'ASK AI: the course and topic sent to the tutor are the real ones (never another course\'s topic)', JSON.stringify(body).slice(0, 160));
      await page.click('button[aria-label="Close the AI Assistant"]'); await sleep(700); await page.click('.ls-ai-fab'); await page.waitForSelector('#aiAssistantPanel', { state: 'visible' });
      check(/What should I revise/.test(await text(page, '#aiChatLog')) && /Reply about the course/.test(await text(page, '#aiChatLog')), 'ASK AI: the conversation history survives closing and reopening');
      // no topic published by any screen: the dashboard uses the first course's own first topic
      await go(page, '/'); await page.waitForSelector('#askAiChip'); await page.click('#askAiChip'); await page.waitForSelector('#aiCustomInput'); await sleep(800);
      kit.chatBodies.length = 0; await page.fill('#aiCustomInput', 'Hello from the dashboard'); await page.click('#aiAssistantPanel button[type=submit]');
      await waitFor(page, () => /Reply about the course/.test(document.querySelector('#aiChatLog')?.textContent || ''), 10000);
      const b2 = kit.chatBodies.at(-1) || {}; const owner = [known, zqx].find((c) => c.id === b2.courseId);
      const topicsOf = owner ? (await apiAs(stu.token, 'GET', `/courses/${owner.id}/topics`)).json.map((t: any) => t.name) : [];
      check(!!owner && topicsOf.includes(b2.topic), 'ASK AI: with no topic chosen, the topic sent belongs to the course sent', JSON.stringify(b2).slice(0, 160));
      kit.chatReply = '';

      // ------------------------------------------------------------------------------------ StudyGuard
      await go(page, '/materials?course=zqx'); await waitFor(page, () => document.querySelectorAll('[data-mat-id]').length >= 1);
      const before = await prisma.learningActivity.count({ where: { userId: stu.id, courseId: zqx.id } });
      await page.locator('a.mat-link').first().click({ modifiers: [] }).catch(() => undefined); await sleep(1500);
      const after = await prisma.learningActivity.count({ where: { userId: stu.id, courseId: zqx.id } });
      check(after > before, 'STUDYGUARD: opening a material of the unknown course is recorded against that course', `${before} -> ${after}`);
      await ctx.close();
    }

    // ------------------------------------------------------------------------------------------ topic order without a learning path
    {
      const { ctx, page } = await openApp(browser, { width: 1280, height: 900 });
      await go(page, '/login'); await login(page, fresh.email); await waitFor(page, () => !!document.querySelector('#dashGreeting, [data-testid=welcome]')); await sleep(600);
      await go(page, '/materials?course=zqx'); await waitFor(page, () => document.querySelectorAll('[id^=mat-topic-]').length === 3); await sleep(400);
      const order = await page.evaluate(() => Array.from(document.querySelectorAll('[id^=mat-topic-]')).map((c: any) => c.querySelector('h2')?.textContent?.trim()));
      check(JSON.stringify(order) === JSON.stringify(alphaOrder), 'MATERIALS: with no learning path, the topics keep the backend order', `${order.join(',')} vs ${alphaOrder.join(',')}`);
      await ctx.close();
    }
  } finally { await browser.close(); }

  // ================================================================================================ RULES: unchanged thresholds, per-topic Final Test (real API)
  const answerAll = (qs: any[], rightCount: number) => qs.map((q, i) => (q.questionType === 'MCQ' ? { questionId: q.id, selectedAnswer: i < rightCount ? (q.options.find((o: any) => /right$/.test(o.text)) || q.options[0]).letter : (q.options.find((o: any) => /wrong/.test(o.text)) || q.options[1]).letter } : { questionId: q.id, answerText: 'The wave state evolves.' }));
  const run = async (topic: any, d: string, right: number) => { const s = await apiAs(stu.token, 'POST', `/topics/${topic.id}/assessment/start`, { difficulty: d }); if (!s.json?.questions) return { err: `${s.status} ${JSON.stringify(s.json).slice(0, 100)}` } as any; const r = await apiAs(stu.token, 'POST', `/assessment-attempts/${s.json.attemptId}/submit`, { answers: answerAll(s.json.questions, right) }); return { status: r.status, pct: r.json?.percentage ?? r.json?.result?.percentage, passed: r.json?.passed, unlocked: r.json?.unlockedNextDifficulty } as any; };
  const state = async (topic: any) => (await apiAs(stu.token, 'GET', `/topics/${topic.id}/assessment/state`)).json?.difficulties as any;
  const Beta = T['Beta Spin'], Alpha = T['Alpha Wave'], Gamma = T['Gamma Entangle'];
  const e1 = await run(Beta, 'EASY', 7);
  const sB = await state(Beta);
  check(!e1.err && Math.round(e1.pct) === 70 && sB.MEDIUM.unlocked === false, 'RULES: Easy 70% does not unlock Medium', JSON.stringify({ e1, m: sB?.MEDIUM }));
  const e2 = await run(Beta, 'EASY', 8);
  const sB2 = await state(Beta);
  check(!e2.err && Math.round(e2.pct) === 80 && sB2.MEDIUM.unlocked === true, 'RULES: Easy exactly 80% unlocks Medium', JSON.stringify({ e2, m: sB2?.MEDIUM }));
  const m1 = await run(Beta, 'MEDIUM', 8);
  const sB3 = await state(Beta);
  check(!m1.err && Math.round(m1.pct) === 80 && sB3.HARD.unlocked === false, 'RULES: Medium 80% does not unlock Hard (it needs 85%)', JSON.stringify({ m1, h: sB3?.HARD }));
  const m2 = await run(Beta, 'MEDIUM', 9);
  const sB4 = await state(Beta);
  check(!m2.err && Math.round(m2.pct) === 90 && sB4.HARD.unlocked === true, 'RULES: Medium 90% (above 85%) unlocks Hard', JSON.stringify({ m2, h: sB4?.HARD }));
  const thresholds = { easy: sB2.EASY?.passThreshold ?? sB.EASY?.passThreshold, medium: sB3.MEDIUM?.passThreshold ?? sB2.MEDIUM?.passThreshold };
  check(thresholds.easy === 80 && thresholds.medium === 85, 'RULES: the thresholds the server reports are 80 (Easy) and 85 (Medium)', JSON.stringify(thresholds));
  // a second topic: nothing carries over, and its own Final Test unlocks only when ITS three levels are done
  const gE = await run(Gamma, 'EASY', 10); const gM = await run(Gamma, 'MEDIUM', 10); const gH = await run(Gamma, 'HARD', 10);
  const exG = await apiAs(stu.token, 'GET', `/topics/${Gamma.id}/exam/state`); const exA = await apiAs(stu.token, 'GET', `/topics/${Alpha.id}/exam/state`);
  const sA = await state(Alpha);
  check(!gE.err && !gM.err && !gH.err && sA.MEDIUM.unlocked === false && sA.HARD.unlocked === false, 'RULES: another topic of the same course starts with Medium and Hard locked (levels are per topic)', JSON.stringify({ gE, gM, gH, a: sA }));
  const unlockedKey = (j: any) => j?.unlocked ?? j?.eligible ?? j?.canStart ?? j?.state;
  check(exG.status === 200 && exA.status === 200 && JSON.stringify(unlockedKey(exG.json)) !== JSON.stringify(unlockedKey(exA.json)), 'RULES: each topic has its own Final Test (one topic\'s is open, another topic\'s is not)', JSON.stringify({ g: exG.json && Object.keys(exG.json), ga: unlockedKey(exG.json), aa: unlockedKey(exA.json) }));

  check(calls.other.length === 0, 'NETWORK (server): no real host was contacted', calls.other.slice(0, 3).join(' '));
  check(kit.pageErrors.length === 0, 'no uncaught JavaScript error in the whole run', kit.pageErrors.slice(0, 2).join(' | '));
  check(kit.external.every((u) => /fonts\.(googleapis|gstatic)\.com/.test(u) || /example\.edu/.test(u)), 'NETWORK (browser): nothing but the (blocked) web-font host and the material links was contacted', kit.external.slice(0, 3).join(' '));
  server.close();
  console.log(`\n${passed} passed, ${failed} failed (Day 1 Phase 4: course-agnostic learning experience; real Chromium + real app + minova_test; no AI provider contacted)`);
  await prisma.$disconnect(); process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
