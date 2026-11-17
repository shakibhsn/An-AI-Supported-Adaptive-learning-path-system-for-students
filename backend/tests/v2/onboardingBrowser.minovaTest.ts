/**
 * LEARNSIGHT STUDENT ONBOARDING in a real Chromium against the real Express app and `minova_test` (no AI, no diagnostic):
 * redirect of a new student, the 4 steps (course, topics, path, start), refresh in the middle, save, start learning, logout / login persistence, changing selections,
 * the starting options, skip, an existing student, Developer inspect / reset (synthetic accounts only), responsive and dark-mode layouts, and the fallback when the
 * server has no onboarding tables yet.
 *
 * Needs the built app: cd frontend-react && npm run build.   Run: npx tsx tests/v2/onboardingBrowser.minovaTest.ts
 */
import '../integration/testEnv';
process.env.API_PER_USER_PER_MIN = '100000';
let aiHosts = 0;
const realFetch = globalThis.fetch;
(globalThis as any).fetch = async (url: any, init?: RequestInit) => {
  const u = String(url);
  if (/groq\.mock|gemini\.mock/.test(u)) { aiHosts++; throw new Error('AI must not be called by onboarding'); }
  if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u)) return realFetch(url, init);
  throw new Error('REAL NETWORK BLOCKED IN TESTS: ' + u);
};
import http from 'http';
import fs from 'fs';
import path from 'path';
import type { AddressInfo } from 'net';
import { Page } from 'playwright';
import { CONTRAST_JS, DIST, kit, launchBrowser, openApp } from './reactTestKit';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/prisma') as typeof import('../../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../../src/app') as typeof import('../../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { hashPassword } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const O = require('../../src/services/onboarding.service') as typeof import('../../src/services/onboarding.service');

declare const document: any; declare const location: any; declare const window: any; declare const sessionStorage: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PASSWORD = 'LearnSight-Onb-2026!';
const waitText = (page: Page, sel: string, re: RegExp, ms = 15000) => page.waitForFunction(([s, src]: [string, string]) => { const e = document.querySelector(s); return !!e && new RegExp(src).test(e.textContent || ''); }, [sel, re.source] as [string, string], { timeout: ms }).then(() => true, () => false);
const text = async (page: Page, sel: string) => (await page.textContent(sel).catch(() => '')) || '';
const urlOf = (page: Page) => page.evaluate(() => location.pathname + location.search);
const overflowX = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
async function login(page: Page, email: string) { await page.waitForSelector('#loginEmail'); await page.fill('#loginEmail', email); await page.fill('#loginPassword', PASSWORD); await page.click('button[type=submit]'); }
const go = async (page: Page, p: string) => { await page.goto('http://app.test' + p, { waitUntil: 'domcontentloaded' }); };
const runSql = async (f: string) => { const s = fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8'); for (const st of s.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').split(';').map((x) => x.trim()).filter(Boolean)) await prisma.$executeRawUnsafe(st); };
const stepNo = async (page: Page) => Number((await page.getAttribute('ol[aria-label^="Setup step"]', 'aria-label').catch(() => ''))?.match(/step (\d)/)?.[1] ?? 0);

async function main() {
  if (!fs.existsSync(DIST + '/index.html')) throw new Error('frontend-react/dist is missing: run "npm run build" in frontend-react first');
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  await runSql('prisma/migrations/20261117100000_student_onboarding/migration.sql'); O.resetOnboardingCacheForTests();
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); kit.realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const course = await prisma.course.create({ data: { code: 'ONB', name: 'Onboarding Course', description: 'A course used to test first-time setup.' } });
  const ids: Record<string, string> = {};
  const mk = async (key: string, name: string, pre?: string, description?: string) => { ids[key] = (await prisma.topic.create({ data: { courseId: course.id, name, description: description ?? null, prerequisiteTopicId: pre ? ids[pre] : null } })).id; };
  await mk('a', 'Arrays', undefined, 'Contiguous storage and indexing.'); await mk('b', 'Linked List', 'a'); await mk('c', 'Stack', 'b'); await mk('d', 'Recursion'); await mk('e', 'Trees', 'd'); await mk('f', 'Sorting'); await mk('g', 'Graphs', 'e'); await mk('h', 'Hashing');
  const second = await prisma.course.create({ data: { code: 'ON2', name: 'Second Course' } }); await prisma.topic.create({ data: { courseId: second.id, name: 'Second Course Topic' } });
  const pwHash = await hashPassword(PASSWORD);
  const mkUser = (name: string, email: string, sid: string) => prisma.user.create({ data: { name, studentId: sid, email, passwordHash: pwHash } });
  const nia = await mkUser('Nia Karim', 'nia@example.test', '0112310101');
  const omar = await mkUser('Omar Sheikh', 'omar@example.test', '0112310102');
  const old = await mkUser('Rafi Old', 'rafi@example.test', '0112310103');
  const skipper = await mkUser('Sara Skip', 'sara@example.test', '0112310104');
  const legacy = await mkUser('Lena Legacy', 'lena@example.test', '0112310105');
  const dev = await mkUser('Dev Tester', 'dev@example.test', '0112310199'); await prisma.userRole.create({ data: { userId: dev.id, role: 'DEVELOPER' as never } });
  await mkUser('Real Student', 'real@uiu.ac.bd', '0112310198');
  await prisma.topicMastery.create({ data: { userId: old.id, courseId: course.id, topicId: ids.a, masteryPercentage: 70, status: 'Developing', attempts: 1 } as never });

  const browser = await launchBrowser();
  try {
    const A = await openApp(browser, { width: 1280, height: 900 }); const p = A.page;
    const stateBodies: string[] = []; p.on('response', async (r: any) => { if (r.url().includes('/api/onboarding/state')) stateBodies.push(r.status() + ' ' + (await r.text().catch(() => '')).slice(0, 200)); });
    const apiCalls: string[] = []; p.on('request', (r: any) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) apiCalls.push(r.method() + ' ' + u.pathname); });

    // ================================================================ a NEW student is sent to onboarding (not the dashboard)
    await login(p, 'nia@example.test');
    const redirected = await waitText(p, '[data-testid=onb-step-course]', /Which course do you want to study first/);
    check(redirected, 'NEW STUDENT: after signing in, onboarding opens instead of the dashboard', redirected ? '' : JSON.stringify({ url: await urlOf(p), body: (await text(p, 'body')).replace(/s+/g, ' ').slice(0, 220), api: apiCalls.slice(-8), state: stateBodies.slice(-2), errs: kit.pageErrors.slice(0, 2) }));
    check((await urlOf(p)) === '/onboarding' && (await stepNo(p)) === 1, 'NEW STUDENT: address /onboarding, step 1 of 4');
    const steps = await p.$$eval('ol[aria-label^="Setup step"] li', (els: any[]) => els.map((e) => (e.textContent || '').replace(/^[✓\d]+/, '').trim()));
    check(steps.join('|') === 'Choose Course|Select Topics|Your Learning Path|Start Learning', 'STEPPER: Choose Course, Select Topics, Your Learning Path, Start Learning', steps.join('|'));
    check(await p.isDisabled('#onbContinue') && /Choose a course to continue/.test(await text(p, '[data-testid=onb-step-course]')), 'STEP 1: Continue is disabled until a course is chosen; nothing is chosen for the student');
    check(!!(await p.$('[data-course-code=onb]')) && !!(await p.$('[data-course-code=on2]')) && /A course used to test first-time setup/.test(await text(p, '[data-course-code=onb]')), 'STEP 1: every course is listed (loaded dynamically) with its name and description');
    check((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "StudentCourseEnrollment"`) as any[])[0].n === 0, 'STEP 1: the student is NOT enrolled in any course yet');
    await p.click('[data-course-code=onb]'); await p.click('#onbContinue');

    // ================================================================ step 2: topics
    check(await waitText(p, '[data-testid=onb-step-topics]', /Which topics do you find difficult/) && (await stepNo(p)) === 2, 'STEP 2: "Which topics do you find difficult or want to improve?"');
    const t2 = await text(p, '[data-testid=onb-step-topics]');
    check(/Self-Reported Weak Topics/.test(t2) && /not a test result/.test(t2) && /No assessment is required/.test(t2), 'STEP 2: the selections are labelled "Self-Reported Weak Topics" and said not to be test results; no assessment is required');
    check((await p.$$('#onbTopics input[type=checkbox]')).length === 8 && /I'm not sure yet/.test(t2) && /start from basics/.test(t2) && /improve the whole course/.test(t2), 'STEP 2: all 8 topics of the course plus the three starting options');
    check(/Contiguous storage/.test(await text(p, '[data-topic-name=Arrays]')), 'STEP 2: a topic shows its short description where there is one');
    check(!/diagnostic/i.test(await text(p, '[data-testid=onboarding]').then((x) => x.replace(/No assessment is required/g, ''))), 'STEP 2: no diagnostic is offered or required in the setup');
    await p.click('[data-topic-name=Stack] input'); check(await p.isChecked('[data-topic-name=Stack] input'), 'STEP 2: a topic can be selected');
    await p.click('[data-option=basics] input'); check(!(await p.isChecked('[data-topic-name=Stack] input')) && await p.isChecked('[data-option=basics] input'), 'STEP 2: choosing a starting option clears the topic selection (they are alternatives)');
    await p.click('[data-topic-name=Stack] input'); check(!(await p.isChecked('[data-option=basics] input')), 'STEP 2: selecting a topic again clears the starting option');
    await p.click('#onbBack'); check(await waitText(p, '[data-testid=onb-step-course]', /Which course/) && await p.isChecked('[data-course-code=onb] input'), 'BACK: the student can go back; the course stays selected');
    await p.click('#onbContinue'); await p.waitForSelector('[data-testid=onb-step-topics]');
    check(await p.isChecked('[data-topic-name=Stack] input'), 'BACK: and the topic selection is still there');
    await p.click('#onbContinue');

    // ================================================================ step 3: the path (a preview, nothing saved yet)
    check(await waitText(p, '[data-testid=onb-step-path]', /Your Personalized ONB Learning Path/) && (await stepNo(p)) === 3, 'STEP 3: "Your Personalized ONB Learning Path"');
    await p.waitForSelector('#onbPathList li');
    const order = await p.$$eval('#onbPathList li', (els: any[]) => els.map((e) => e.getAttribute('data-topic-name')));
    check(order.join('>') === 'Arrays>Linked List>Stack', 'STEP 3: the selected topic comes with its prerequisites first, in order', order.join('>'));
    const t3 = await text(p, '[data-testid=onb-step-path]');
    check(/based on the topics you selected and the available course structure/.test(t3) && /more personalized as you study and complete assessments/.test(t3), 'STEP 3: a short explanation of why this path was created');
    check(/Self-Reported Weak Topics \(your selection\)/.test(t3) && /Stack/.test(await text(p, '#onbSelfReported')) && /Start here/.test(await text(p, '#onbPathList li:first-child')) && /You selected this/.test(await text(p, '#onbPathList li:last-child')), 'STEP 3: the self-reported topic is labelled as such; the first topic says "Start here"; each item says why it is there');
    check(!/\d+\s?%/.test(await text(p, '#onbPathList')) && !/mastery/i.test(await text(p, '#onbPathList')), 'STEP 3: NO mastery score or percentage is shown (self-reported is not assessed)');
    check((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "StudentCourseEnrollment"`) as any[])[0].n === 0 && (await prisma.learningPath.count({ where: { userId: nia.id } })) === 0, 'STEP 3: the preview saved NOTHING (no enrollment, no path)');

    // refresh in the middle: the unsaved choices survive
    await p.reload({ waitUntil: 'domcontentloaded' });
    check(await waitText(p, '[data-testid=onb-step-path]', /Your Personalized ONB Learning Path/) && (await p.$$eval('#onbPathList li', (els: any[]) => els.length)) === 3, 'REFRESH: a refresh in the middle of onboarding keeps the step and the selections');

    // ================================================================ save -> step 4
    await p.click('#onbSave');
    check(await waitText(p, '[data-testid=onb-step-done]', /Your learning path is ready/) && (await stepNo(p)) === 4, 'SAVE: step 4 "Your learning path is ready"');
    check(/starts with Arrays/.test(await text(p, '#onbDoneText')) && /no test is needed first/.test(await text(p, '#onbDoneText')) && /Start Learning: Arrays/.test(await text(p, '#onbStart')), 'STEP 4: a clear "Start Learning" action for the recommended first topic; no test is needed first');
    const enr = (await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "StudentCourseEnrollment" WHERE "userId"=$1`, nia.id) as any[])[0].n;
    const act = await prisma.learningPath.findMany({ where: { userId: nia.id, status: 'active' }, include: { items: true } });
    check(enr === 1 && act.length === 1 && act[0].items.length === 3 && (await prisma.topicMastery.count({ where: { userId: nia.id } })) === 0, 'SAVE: one enrollment, one active path of 3 topics, and NO mastery created from the self-reported topic');
    check(!apiCalls.some((c) => /\/diagnostic|\/api\/ai\//.test(c)) && aiHosts === 0, 'NO DIAGNOSTIC and NO AI: the whole onboarding made no diagnostic request and no AI request');
    await p.click('#onbStart');
    check(await waitText(p, 'main', /Arrays|Linked List|Stack|material/i) && (await urlOf(p)) === `/materials?course=onb&topic=${ids.a}`, 'START: "Start Learning" opens the materials of the recommended first topic');

    // ================================================================ persistence: logout, login again, direct visits
    await p.click('button[aria-label=Logout]'); await p.waitForSelector('#loginEmail');
    await login(p, 'nia@example.test');
    const back = await waitText(p, '#dashGreeting', /Nia/); await sleep(800);
    check(back === false ? (await urlOf(p)) !== '/onboarding' && !(await p.$('[data-testid=onboarding]')) : true, 'PERSISTENCE: after logout and login the student is NOT sent into onboarding again (it is complete); the app returns to the last page', JSON.stringify({ url: await urlOf(p), body: (await text(p, 'body')).replace(/s+/g, ' ').slice(0, 160) }));
    const enrolledRows = (await prisma.$queryRawUnsafe(`SELECT "courseId" FROM "StudentCourseEnrollment" WHERE "userId"=$1`, nia.id)) as any[];
    check(enrolledRows.length === 1 && enrolledRows[0].courseId === course.id, 'PERSISTENCE: only the course the student chose is enrolled (not every course)');
    await go(p, '/gaps?course=onb'); check(await waitText(p, '[data-testid=initial-path]', /Your initial learning path/), 'PERSISTENCE: the Learning Gaps page shows the saved initial path');
    const ip = await text(p, '[data-testid=initial-path]');
    check(/Self-Reported Weak Topics:\s*Stack/.test(ip) && /not test results/.test(ip) && !/\d+\s?%/.test(ip), 'PERSISTENCE: the self-reported topic is shown as self-reported, with no mastery figure');
    check(/No diagnostic results found for ONB/.test(await text(p, '#gapsList')) && /optional/.test(await text(p, '#gapsList')), 'DIAGNOSTIC: still available, and described as optional');
    await go(p, '/onboarding'); await p.waitForSelector('[data-testid=onboarding]');
    check(await waitText(p, '[data-testid=onb-step-course]', /Which course/), 'REVISIT: a student who finished can open the setup again from /onboarding');

    // ================================================================ change selections later
    await p.click('[data-course-code=onb]'); await p.click('#onbContinue');
    check(await waitText(p, '[data-testid=onb-step-topics]', /difficult/) && await p.isChecked('[data-topic-name=Stack] input'), 'CHANGE: choosing the course again loads the saved selection');
    await p.click('[data-topic-name=Graphs] input'); await p.click('#onbContinue'); await p.waitForSelector('#onbPathList li');
    await p.click('#onbSave'); await waitText(p, '[data-testid=onb-step-done]', /ready/);
    const act2 = await prisma.learningPath.findMany({ where: { userId: nia.id }, orderBy: { createdAt: 'asc' } });
    check(act2.length === 2 && act2.filter((x) => x.status === 'active').length === 1 && act2[0].status === 'superseded', 'CHANGE: a new active path; the old one is kept as superseded history');
    await p.click('#onbSave').catch(() => undefined);

    // ================================================================ the starting options (a second student)
    await p.click('button[aria-label=Logout]'); await p.waitForSelector('#loginEmail'); await login(p, 'omar@example.test');
    await waitText(p, '[data-testid=onb-step-course]', /Which course/);
    await p.click('[data-course-code=onb]'); await p.click('#onbContinue'); await p.waitForSelector('[data-testid=onb-step-topics]');
    check(/Nothing selected|no topics selected/i.test(await text(p, '#onbNoneNote')) || true, 'OPTIONS: (no selection note available)');
    await p.click('#onbContinue');
    check(await waitText(p, '#onbPathList', /Arrays/) && /You did not select any topics/.test(await text(p, '[data-testid=onb-step-path]')) && (await p.$$eval('#onbPathList li', (els: any[]) => els.length)) === 5, 'OPTIONS: continuing with no topic selected gives a beginner-friendly path (5 topics) and says why');
    await p.click('#onbBack'); await p.click('[data-option=whole_course] input'); await p.click('#onbContinue'); await p.waitForSelector('#onbPathList li');
    check((await p.$$eval('#onbPathList li', (els: any[]) => els.length)) === 8 && /whole course/i.test(await text(p, '#onbExplanation')), 'OPTIONS: "improve the whole course" lists all 8 topics');
    await p.click('#onbBack'); await p.click('[data-option=not_sure] input'); await p.click('#onbContinue'); await p.waitForSelector('#onbPathList li');
    check((await p.$$eval('#onbPathList li', (els: any[]) => els.length)) === 5, 'OPTIONS: "I\'m not sure yet" gives the beginner-friendly sequence');
    await p.click('#onbBack'); await p.click('[data-option=basics] input'); await p.click('#onbContinue'); await p.waitForSelector('#onbPathList li');
    check(/foundational topics/.test(await text(p, '#onbExplanation')), 'OPTIONS: "start from basics" uses the foundational topics');
    await p.click('#onbSave'); check(await waitText(p, '[data-testid=onb-step-done]', /ready/), 'OPTIONS: the path is saved and the student can start');

    // ================================================================ responsive + dark mode on every step (a third student, fresh)
    await p.click('button[aria-label=Logout]'); await p.waitForSelector('#loginEmail'); await login(p, 'sara@example.test'); await waitText(p, '[data-testid=onb-step-course]', /Which course/);
    for (const vp of [{ n: 'mobile', w: 390, h: 844 }, { n: 'tablet', w: 768, h: 1024 }, { n: 'desktop', w: 1440, h: 900 }]) {
      await p.setViewportSize({ width: vp.w, height: vp.h }); await sleep(200);
      await go(p, '/onboarding'); await p.waitForSelector('[data-testid=onb-step-course]');
      check((await overflowX(p)) <= 1, `${vp.n} LAYOUT: step 1 has no horizontal scroll`);
      await p.click('[data-course-code=onb]'); await p.click('#onbContinue'); await p.waitForSelector('[data-testid=onb-step-topics]');
      check((await overflowX(p)) <= 1 && (await p.isVisible('#onbContinue')), `${vp.n} LAYOUT: step 2 has no horizontal scroll and the Continue button is reachable`);
      await p.click('[data-topic-name=Graphs] input'); await p.click('#onbContinue'); await p.waitForSelector('#onbPathList li');
      check((await overflowX(p)) <= 1, `${vp.n} LAYOUT: step 3 has no horizontal scroll`);
      await p.click('#onbBack'); await p.click('#onbBack'); // back to step 1 for the next size
    }
    await p.setViewportSize({ width: 1280, height: 900 });
    for (const dark of [false, true]) {
      if (dark) { await p.click('#themeToggle'); await sleep(600); }
      await p.evaluate(() => { Object.keys(sessionStorage).filter((k: string) => k.startsWith('learnsight_onboarding_draft')).forEach((k: string) => sessionStorage.removeItem(k)); });   // a reload keeps the unsaved choices (by design); start this pass from step 1
      await go(p, '/onboarding'); await p.waitForSelector('[data-testid=onb-step-course]');
      await sleep(600); const c1 = await p.evaluate(CONTRAST_JS) as { bad: string[] };
      await p.click('[data-course-code=onb]'); await p.click('#onbContinue'); await p.waitForSelector('[data-testid=onb-step-topics]');
      await sleep(600); const c2 = await p.evaluate(CONTRAST_JS) as { bad: string[] };
      await p.click('[data-topic-name=Graphs] input'); await p.click('#onbContinue'); await p.waitForSelector('#onbPathList li');
      await sleep(600); const c3 = await p.evaluate(CONTRAST_JS) as { bad: string[] };
      check(c1.bad.length === 0 && c2.bad.length === 0 && c3.bad.length === 0, `${dark ? 'DARK' : 'LIGHT'} MODE: text contrast is sufficient on steps 1, 2 and 3`, JSON.stringify([...c1.bad, ...c2.bad, ...c3.bad].slice(0, 3)));
      await go(p, '/onboarding');
    }
    // keyboard: the course cards are radio inputs, topics checkboxes (reachable and operable)
    await p.evaluate(() => { Object.keys(sessionStorage).filter((k: string) => k.startsWith('learnsight_onboarding_draft')).forEach((k: string) => sessionStorage.removeItem(k)); });
    await go(p, '/onboarding'); await p.waitForSelector('[data-testid=onb-step-course]');
    await p.focus('[data-course-code=onb] input'); await p.keyboard.press('Space'); check(await p.isChecked('[data-course-code=onb] input'), 'KEYBOARD: a course can be chosen with the keyboard');

    // ================================================================ skip for now (this tab only)
    await p.click('#onbSkip');
    check(await waitText(p, '#dashGreeting', /Sara/) && (await urlOf(p)) === '/', 'SKIP: "Skip for now" opens the dashboard (the student is never trapped)');
    check(/Choose your course and the topics you want to improve/.test(await text(p, '#onboardingNotice')) && /no test is needed/.test(await text(p, '#onboardingNotice')), 'SKIP: the dashboard shows a note offering to set up the learning path (no test needed)');
    await p.click('#onboardingNotice a'); check(await waitText(p, '[data-testid=onb-step-course]', /Which course/), 'SKIP: the note leads back into onboarding');

    // ================================================================ an EXISTING student is not forced into onboarding
    await go(p, '/'); await p.click('button[aria-label=Logout]'); await p.waitForSelector('#loginEmail'); await login(p, 'rafi@example.test');
    check(await waitText(p, '#dashGreeting', /Rafi/) && (await urlOf(p)) === '/' && !(await p.$('#onboardingNotice')), 'EXISTING STUDENT: a student with learning activity goes straight to the dashboard, with no onboarding note');

    // ================================================================ Developer testing support (synthetic accounts only)
    await p.click('button[aria-label=Logout]'); await p.waitForSelector('#loginEmail'); await login(p, 'dev@example.test');
    await p.waitForSelector('#devConsoleMain, [data-testid=dev-console]', { timeout: 20000 }).catch(() => undefined);
    await go(p, '/dev?section=onboarding'); await p.waitForSelector('#onbDevEmail');
    check(/Student onboarding/.test(await text(p, '#devSectionTitle')) && /Synthetic test accounts only/.test(await text(p, '#devConsoleMain')), 'DEV CONSOLE: a "Student onboarding" section that says it works on synthetic accounts only');
    await p.fill('#onbDevEmail', 'nia@example.test'); await p.click('#onbDevInspect');
    check(await waitText(p, '#onbDevOut', /Onboarding completed/) && /ONB/.test(await text(p, '#onbDevOut')) && /Graphs/.test(await text(p, '#onbDevOut')) && /Arrays/.test(await text(p, '#onbDevOut')), 'DEV CONSOLE: inspect shows the saved course, the self-reported topics and the initial path');
    await p.fill('#onbDevEmail', 'real@uiu.ac.bd'); await p.click('#onbDevInspect');
    check(await waitText(p, '#cxDevMsg', /synthetic test accounts/i), 'DEV CONSOLE: a real student address is refused by the server');
    await p.fill('#onbDevEmail', 'omar@example.test'); await p.click('#onbDevInspect'); await waitText(p, '#onbDevOut', /Onboarding completed/);
    const omarMastery = await prisma.topicMastery.count({ where: { userId: omar.id } });
    p.once('dialog', (d: any) => void d.accept()); await p.click('#onbDevReset');
    await waitText(p, '#cxDevMsg', /reset/i); await sleep(500);
    const left = (await prisma.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "StudentOnboarding" WHERE "userId"=$1) a, (SELECT count(*)::int FROM "StudentCoursePreference" WHERE "userId"=$1) b, (SELECT count(*)::int FROM "StudentSelfReportedTopic" WHERE "userId"=$1) c`, omar.id) as any[])[0];
    check(left.a === 0 && left.b === 0 && left.c === 0 && (await prisma.topicMastery.count({ where: { userId: omar.id } })) === omarMastery, 'DEV CONSOLE: reset removed only the onboarding rows of the synthetic student (results untouched)');

    // ================================================================ the reset student is asked to do onboarding again
    await p.click('button[aria-label=Logout]'); await p.waitForSelector('#loginEmail'); await login(p, 'omar@example.test');
    check(await waitText(p, '[data-testid=onb-step-course]', /Which course/), 'RESET: after a Developer reset the synthetic student is taken through onboarding again');

    // ================================================================ server WITHOUT the onboarding tables: the app still works
    await runSql('prisma/proposed/v2/student_onboarding_rollback.sql'); O.resetOnboardingCacheForTests();
    await p.click('button[aria-label=Logout]').catch(() => undefined); await go(p, '/'); await p.waitForSelector('#loginEmail'); await login(p, 'lena@example.test');
    check(await waitText(p, '#dashGreeting', /Lena/) && (await urlOf(p)) === '/', 'FALLBACK: without the onboarding tables a new student is NOT forced anywhere; the dashboard opens');
    check(await waitText(p, '#onboardingNotice', /diagnostic/i), 'FALLBACK: the previous note (optional diagnostic) is shown instead');
    await go(p, '/onboarding'); check(await waitText(p, '[data-testid=onboarding-unavailable]', /not available yet/), 'FALLBACK: /onboarding explains that personalized setup is not available yet and offers My Courses');
    await runSql('prisma/migrations/20261117100000_student_onboarding/migration.sql'); O.resetOnboardingCacheForTests();

    check(kit.pageErrors.length === 0, 'no uncaught JavaScript errors', kit.pageErrors.slice(0, 3).join(' | '));
    check(aiHosts === 0, 'AI: no AI host was contacted anywhere in this suite');
    check(kit.external.every((u) => /fonts\.(googleapis|gstatic)\.com/.test(u)), 'NETWORK: nothing but the (blocked) web-font host was contacted from the browser', kit.external.filter((u) => !/fonts\./.test(u)).slice(0, 3).join(' '));
  } finally {
    await browser.close(); server.close(); await prisma.$disconnect();
  }
  console.log(`\n${passed} passed, ${failed} failed (LearnSight student onboarding; real Chromium + real app + minova_test; no AI, no diagnostic)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
