/**
 * LEARNSIGHT REACT, BATCH 2 (My Courses, Course, Progress, Profile), real Chromium + the BUILT frontend-react/dist + the real Express app + `minova_test`.
 * The AI endpoints (Adaptive Learning advisor, AI progress analysis, chat) and Open Library are answered by mocks in the browser; nothing external is contacted.
 *  - My Courses: every course, search, status filter, empty result, the shared card;
 *  - Course: header, accent, quick links, Current Learning Target, Adaptive Learning (report / not enabled / unavailable / insufficient / error + retry,
 *    "Open material" opens the materials page at that material), topic list with real statuses, tabs, redirect, unknown course;
 *  - Progress: tabs, stats, proficiency bars, mastery map, improvement, path history, learning profile, insights, AI analysis (ok / fallback / failure), empty course;
 *  - Profile: account, edit name, change password (mismatch / wrong current password keeps the session / success), summary, course progress,
 *    topic mastery, focus, insights, learning time, improvement, day-grouped activity, logout;
 *  - direct URL + refresh on every screen, no horizontal scroll at 1280 / 820 / 390, contrast in light and dark, Batch 1 and Phase 2 flows still reachable.
 * Run (after `npm run build` in frontend-react): npx tsx tests/v2/reactBatch2Browser.minovaTest.ts
 */
import '../integration/testEnv';
process.env.API_PER_USER_PER_MIN = '100000';     // this suite loads many screens per minute; the app's own limiter (300 per user per minute) is NOT changed, only this test process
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
const { hashPassword } = require('../../src/utils/auth.utils') as typeof import('../../src/utils/auth.utils');

declare const window: any; declare const document: any; declare const location: any;
let passed = 0, failed = 0;
function check(c: boolean, label: string, extra = '') { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PASSWORD = 'LearnSight-Batch2-2026!';
const waitText = (page: Page, sel: string, re: RegExp, ms = 10000) => page.waitForFunction(([s, src]: [string, string]) => { const e = document.querySelector(s); return !!e && new RegExp(src).test(e.textContent || ''); }, [sel, re.source] as [string, string], { timeout: ms }).then(() => true).catch(() => false);
const text = async (page: Page, sel: string) => (await page.textContent(sel).catch(() => '')) || '';
const visible = (page: Page, sel: string) => page.evaluate((s: string) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }, sel);
const overflowX = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
const urlOf = (page: Page) => page.evaluate(() => location.pathname + location.search);
async function login(page: Page, email: string, password = PASSWORD) { await page.waitForSelector('#loginEmail'); await page.fill('#loginEmail', email); await page.fill('#loginPassword', password); await page.click('button[type=submit]'); }
const go = async (page: Page, path: string) => { await page.goto('http://app.test' + path, { waitUntil: 'domcontentloaded' }); };

async function main() {
  if (!fs.existsSync(DIST + '/index.html')) throw new Error('frontend-react/dist is missing: run "npm run build" in frontend-react first');
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  if (dbName !== 'minova_test') throw new Error(`REFUSING: connected to "${dbName}"`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); kit.realBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const dsa = await prisma.course.create({ data: { code: 'DSA', name: 'Data Structures and Algorithms', description: 'Core data structures.' } });
  const oop = await prisma.course.create({ data: { code: 'OOP', name: 'Object Oriented Programming', description: 'Objects and classes.' } });
  await prisma.course.create({ data: { code: 'SPL', name: 'Structured Programming' } });
  await prisma.course.create({ data: { code: 'OS', name: 'Operating Systems' } });
  const topics: any[] = []; for (const n of ['Arrays', 'Linked List', 'Stack']) topics.push(await prisma.topic.create({ data: { courseId: dsa.id, name: n } }));
  const oopTopic = await prisma.topic.create({ data: { courseId: oop.id, name: 'Inheritance' } });
  const mats: any[] = [];
  for (const [i, t] of topics.entries()) mats.push(await prisma.learningMaterial.create({ data: { courseId: dsa.id, topicId: t.id, title: `${t.name} playlist`, type: 'PLAYLIST', url: `https://www.youtube.com/playlist?list=PL${i}`, difficulty: 'EASY', sortOrder: 1, language: 'EN' } as any }));
  kit.advisorMaterialId = mats[1].id;

  const email = 'batch2.student@example.test'; const email2 = 'batch2.new@example.test';
  const stu = await prisma.user.create({ data: { name: 'Nadia Rahman', studentId: '0112310001', email, passwordHash: await hashPassword(PASSWORD) } });
  await prisma.user.create({ data: { name: 'Fresh Student', studentId: '0112310002', email: email2, passwordHash: await hashPassword(PASSWORD) } });
  await prisma.topicMastery.create({ data: { userId: stu.id, courseId: dsa.id, topicId: topics[0].id, masteryPercentage: 85, status: 'Mastered' } });
  await prisma.topicMastery.create({ data: { userId: stu.id, courseId: dsa.id, topicId: topics[1].id, masteryPercentage: 30, previousPercentage: 20, status: 'Weak/Critical' } });
  await prisma.topicExamResult.create({ data: { userId: stu.id, topicId: topics[0].id, passed: true, bestPercentage: 90, attemptsUsed: 1, passedAt: new Date() } });
  const prev = await prisma.learningPath.create({ data: { userId: stu.id, courseId: dsa.id, status: 'superseded', items: { create: [{ topicId: topics[0].id, sequenceOrder: 1, status: 'pending', estimatedMinutes: 20 }, { topicId: topics[1].id, sequenceOrder: 2, status: 'pending', estimatedMinutes: 30 }] } } });
  await prisma.learningPath.create({ data: { userId: stu.id, courseId: dsa.id, status: 'active', items: { create: [{ topicId: topics[1].id, sequenceOrder: 1, status: 'pending', estimatedMinutes: 30 }, { topicId: topics[2].id, sequenceOrder: 2, status: 'pending', estimatedMinutes: 30 }] } } });
  void prev;
  const attempt = (pct: number, daysAgo: number) => prisma.assessmentAttempt.create({ data: { userId: stu.id, courseId: dsa.id, topicId: topics[1].id, difficulty: 'EASY', questionIds: [], servedQuestions: [], status: 'completed', score: pct / 10, maxScore: 10, percentage: pct, completedAt: new Date(Date.now() - daysAgo * 86400000) } as any });
  await attempt(30, 3); await attempt(60, 1);
  await prisma.materialCompletion.create({ data: { userId: stu.id, materialId: mats[0].id } });
  const act = (type: string, seconds: number) => prisma.learningActivity.create({ data: { userId: stu.id, courseId: dsa.id, topicId: topics[1].id, activityType: type, source: 'in_app', endedAt: new Date(), durationSeconds: seconds } });
  await act('MATERIAL_VIEW', 1500); await act('QUIZ', 600);

  const browser = await launchBrowser();
  try {
    const A = await openApp(browser, { width: 1280, height: 900 }); const p = A.page;
    await login(p, email); await waitText(p, '#dashGreeting', /Nadia/);

    // ================================================================== dashboard -> screens
    await p.click('#dashIntro >> text=View Full Progress'); await waitText(p, 'h1', /Course Progress Hub/);
    check((await urlOf(p)) === '/progress', 'NAV: "View Full Progress" on the dashboard opens the Progress screen');
    await p.click('text=← Back to Dashboard'); await waitText(p, '#dashGreeting', /Nadia/);
    await p.click('#dashIntro >> text=View Full Profile'); await waitText(p, 'h1', /Student Profile/);
    check((await urlOf(p)) === '/profile', 'NAV: "View Full Profile" opens the Profile screen');
    await p.click('nav[aria-label=Main] >> #navDashboard');
    await p.click('text=View All Courses →'); await waitText(p, 'h1', /My Courses/);
    check((await urlOf(p)) === '/courses', 'NAV: "View All Courses" opens My Courses');
    await p.click('nav[aria-label=Main] >> #navDashboard');
    await p.click('text=View All Activity →'); await waitText(p, 'h1', /Student Profile/);
    check((await urlOf(p)) === '/profile', 'NAV: "View All Activity" opens the Profile screen');
    await A.ctx.close();

    for (const vp of [{ n: 'desktop', width: 1280, height: 900 }, { n: 'tablet', width: 820, height: 1000 }, { n: 'mobile', width: 390, height: 844 }]) {
      const { ctx, page } = await openApp(browser, vp);
      await login(page, email); await waitText(page, '#dashGreeting', /Nadia/);

      // ================================================================ My Courses
      await go(page, '/courses');
      await page.waitForFunction(() => document.querySelectorAll('#myCoursesGrid [data-course-code]').length === 4, null, { timeout: 10000 });
      check((await page.$$('#myCoursesGrid [data-course-code]')).length === 4 && !(await page.$('#availableCoursesGrid')), `${vp.n} MY COURSES: every course is listed, as in Classic (the course list comes from the API, nothing is hard-coded)`);
      await waitText(page, '#myCoursesGrid [data-course-code=dsa]', /Weak: Linked List/, 10000);   // the weak-topic line arrives a moment after the progress figures
      const dsaCard = await text(page, '#myCoursesGrid [data-course-code=dsa]');
      check(/1 \/ 3 Topics/.test(dsaCard) && /Weak: Linked List/.test(dsaCard) && /2 topics assessed/.test(dsaCard) && /Needs Improvement/.test(dsaCard), `${vp.n} MY COURSES: a card shows Topics Completed, the weak-topic line, topics assessed and the status`, dsaCard.slice(0, 200));
      await page.fill('#myCoursesSearch', 'oper'); check((await page.$$('#myCoursesGrid [data-course-code]')).length === 1 && /Operating Systems/.test(await text(page, '#myCoursesGrid')), `${vp.n} MY COURSES: search by name finds Operating Systems`);
      await page.fill('#myCoursesSearch', 'dsa'); check((await page.$$('#myCoursesGrid [data-course-code]')).length === 1, `${vp.n} MY COURSES: search by code`);
      await page.fill('#myCoursesSearch', 'zzz'); check(await visible(page, '#myCoursesEmpty'), `${vp.n} MY COURSES: no match shows the empty message`);
      await page.fill('#myCoursesSearch', '');
      await page.selectOption('#myCoursesStatusFilter', 'in_progress'); check((await page.$$('#myCoursesGrid [data-course-code]')).length === 1 && /DSA/.test(await text(page, '#myCoursesGrid')), `${vp.n} MY COURSES: the "In Progress" filter keeps only DSA (average 58%)`);
      await page.selectOption('#myCoursesStatusFilter', 'not_assessed'); check((await page.$$('#myCoursesGrid [data-course-code]')).length === 3, `${vp.n} MY COURSES: the Not Assessed filter keeps the three courses without a diagnostic`);
      await page.selectOption('#myCoursesStatusFilter', 'mastered'); check(await visible(page, '#myCoursesEmpty'), `${vp.n} MY COURSES: a filter with no match shows the empty message`);
      await page.selectOption('#myCoursesStatusFilter', 'all'); await page.fill('#myCoursesSearch', '');
      check((await overflowX(page)) <= 1, `${vp.n} MY COURSES: no horizontal page scroll`);
      if (process.env.LS_SHOTS && vp.n !== 'tablet') await page.screenshot({ path: `${process.env.LS_SHOTS}/b2-${vp.n}-mycourses.png`, fullPage: true });
      await page.click('#myCoursesGrid [data-course-code=dsa] >> text=View Course'); await waitText(page, '#courseTopicList', /Arrays/);
      check((await urlOf(page)) === '/courses/dsa', `${vp.n} MY COURSES: "View Course" opens the Course page`);

      // ================================================================ Course page
      kit.advisorMode = 'report';
      await go(page, '/courses/dsa'); await waitText(page, 'h1', /Data Structures and Algorithms/);
      await waitText(page, 'main', /Topics Completed: 1 \/ 3 Topics/);      // the numbers arrive from /progress after the page header
      const head = await text(page, 'main');
      check(/CSE Department • Core Course/.test(head) && /Topics Completed: 1 \/ 3 Topics/.test(head) && /Core data structures\./.test(head), `${vp.n} COURSE: header shows the course, description and Topics Completed`);
      check(await page.evaluate(() => !!document.querySelector('main h1')!.closest('[class*="border-l-brand-500"]')), `${vp.n} COURSE: DSA keeps its accent edge`);
      const links = await page.evaluate(() => Array.from(document.querySelectorAll('main a')).map((a: any) => [a.textContent.replace(/\s+/g, ' ').trim(), a.getAttribute('href')]));
      check(links.some(([t, h]: string[]) => /^Learning Materials/.test(t) && h === '/materials?course=dsa') && links.some(([t, h]: string[]) => /^Progress/.test(t) && h === '/progress?course=dsa') && links.some(([t, h]: string[]) => /^Assessments/.test(t) && h === '/assessments?course=dsa') && links.some(([t, h]: string[]) => /^Learning Path/.test(t) && h === `/gaps?course=dsa`), `${vp.n} COURSE: quick links (materials, progress and gaps in-app since Batch 3; assessments in-app since Batch 5)`, JSON.stringify(links.slice(0, 8)));
      check(!(await page.$('text=Take Diagnostic Assessment')), `${vp.n} COURSE: no diagnostic prompt for a course that has diagnostic data`);
      check(await waitText(page, '[data-testid=focus-card]', /Linked List/) && /Current/.test(await text(page, '[data-testid=focus-card]')), `${vp.n} COURSE: the course's Current Learning Target is shown`);
      check(await waitText(page, '#adaptiveCard', /You are strong on Arrays/) && /Revise the materials: Linked List/.test(await text(page, '#adaptiveCard')) && /Reach 80% on Linked List/.test(await text(page, '#adaptiveCard')) && /Weak-topic priorities/.test(await text(page, '#adaptiveCard')) && /Linked List playlist/.test(await text(page, '#adaptiveCard')) && /Generated by Groq AI/.test(await text(page, '#adaptiveCard')) && /2 assessments, 5 practice answers, about 12 min/.test(await text(page, '#adaptiveCard')), `${vp.n} COURSE: Adaptive Learning shows the report, next step, goal, suggested material, weak-topic priorities, provider and evidence`);
      check(kit.advisorBodies.at(-1)?.courseId === dsa.id && kit.advisorBodies.at(-1)?.refresh === false, `${vp.n} COURSE: the advisor request keeps the classic contract { courseId, refresh }`);
      const rows = await text(page, '#courseTopicList');
      check(/Arrays[\s\S]*85% mastery[\s\S]*Mastered/.test(rows) && /Linked List[\s\S]*30% mastery[\s\S]*Current/.test(rows) && /Stack[\s\S]*No diagnostic data yet[\s\S]*Not Assessed/.test(rows) && /Topics \(3\)/.test(await text(page, 'main')), `${vp.n} COURSE: the topic list shows real mastery and status (Mastered / Current / Not Assessed)`, rows.slice(0, 260));
      check(await page.getAttribute('#courseTopicList li:nth-child(2) a', 'href') === `/materials?course=dsa&topic=${topics[1].id}`, `${vp.n} COURSE: "Study" opens the materials page at that topic`);
      check((await overflowX(page)) <= 1, `${vp.n} COURSE: no horizontal page scroll`);
      if (process.env.LS_SHOTS && vp.n !== 'tablet') await page.screenshot({ path: `${process.env.LS_SHOTS}/b2-${vp.n}-course.png`, fullPage: true });
      if (vp.n === 'desktop') {
        // open material from the adaptive recommendation
        await page.click('[data-adaptive-materials]');
        await page.waitForSelector(`[data-mat-id="${mats[1].id}"][data-adaptive-target="true"]`, { timeout: 10000 });
        check((await urlOf(page)).includes('material=' + mats[1].id), 'COURSE: "Open material" opens the materials page at the recommended material, highlighted');
        await page.goBack(); await waitText(page, '#courseTopicList', /Arrays/);
        // states
        for (const [mode, re, label] of [['disabled', /AI recommendations are not enabled yet/, 'not enabled (the server\'s own suggestion is still shown)'], ['unavailable', /temporarily unavailable/, 'temporarily unavailable'], ['insufficient', /Not enough learning activity yet/, 'not enough data']] as const) {
          kit.advisorMode = mode; await go(page, '/courses/dsa'); await waitText(page, '#adaptiveCard', re);
          const t = await text(page, '#adaptiveCard');
          check(re.test(t) && (mode === 'insufficient' ? /Go to Assessments/.test(t) : /Revise the materials: Linked List/.test(t)), `COURSE: Adaptive Learning when ${label}`, t.slice(0, 160));
        }
        kit.advisorMode = 'fail'; await go(page, '/courses/dsa'); await waitText(page, '#adaptiveCard', /Could not load recommendations/);
        check(/advisor exploded/.test(await text(page, '#adaptiveCard')), 'COURSE: an advisor error is shown with its reason');
        kit.advisorMode = 'report'; await page.click('#adaptiveCard >> text=Try again');
        check(await waitText(page, '#adaptiveCard', /You are strong on Arrays/), 'COURSE: "Try again" recovers');
        // navigation
        await page.reload({ waitUntil: 'domcontentloaded' }); check(await waitText(page, 'h1', /Data Structures/), 'COURSE: a browser refresh keeps the course');
        await page.click('[role=tab]:has-text("OOP")'); await waitText(page, 'h1', /Object Oriented/);
        check((await urlOf(page)) === '/courses/oop' && /Take Diagnostic Assessment/.test(await text(page, 'main')), 'COURSE: the tabs switch course; a course without diagnostic data offers the diagnostic');
        check(await page.evaluate(() => !!document.querySelector('main h1')!.closest('[class*="border-l-amber-500"]')), 'COURSE: OOP has its own accent');
        await go(page, '/course'); check(await waitText(page, 'h1', /Data Structures/) && (await urlOf(page)) === '/courses/dsa', 'COURSE: /course (Course Overview) goes to the first course');
        await go(page, '/courses/nope'); check(await waitText(page, '[role=alert]', /does not exist/), 'COURSE: an unknown course shows a clear message');
      }

      // ================================================================ Progress
      await go(page, '/progress?course=dsa'); await waitText(page, '#progressStats', /Overall Mastery/);
      const stats = await text(page, '#progressStats');
      check(/DSA Overall Mastery/.test(stats) && /58%/.test(stats) && /1 \/ 2/.test(stats) && /Linked List \(30%\)/.test(stats), `${vp.n} PROGRESS: stats show the overall score, topics mastered and the current target gap`, stats);
      const det = await text(page, '#progressDetails');
      check(/Arrays[\s\S]*85% Mastered/.test(det) && /Linked List[\s\S]*30% Weak\/Critical \(▲ from 20%\)/.test(det), `${vp.n} PROGRESS: topic proficiency details with the previous score`, det);
      check(await waitText(page, '#masteryMapGrid', /Stack/) && /—/.test(await text(page, '#masteryMapGrid')), `${vp.n} PROGRESS: the mastery map lists every topic (a not-started topic shows —)`);
      check(await waitText(page, 'main', /Initial: 30%/) && /Latest: 60%/.test(await text(page, 'main')) && /\+30 points/.test(await text(page, 'main')), `${vp.n} PROGRESS: Assessment Improvement shows first vs latest (+30 points)`);
      check(await waitText(page, 'main', /Mastered - dropped from path/) && /New/.test(await text(page, 'main')), `${vp.n} PROGRESS: Learning Path History compares the previous and current paths`);
      check(await waitText(page, 'main', /Strong Topics/) && /Arrays/.test(await text(page, 'main')) && /No practice yet/.test(await text(page, 'main')) && /35m/.test(await text(page, 'main')) && /Not enough data/.test(await text(page, 'main')), `${vp.n} PROGRESS: Learning Profile shows strong / needs-improvement topics, tracked time (35m) and no practice yet`);
      check(await waitText(page, 'main', /Learning Insights/) && !(await page.$('text=Could not load learning insights')), `${vp.n} PROGRESS: Learning Insights loads`);
      check((await overflowX(page)) <= 1, `${vp.n} PROGRESS: no horizontal page scroll`);
      if (process.env.LS_SHOTS && vp.n !== 'tablet') await page.screenshot({ path: `${process.env.LS_SHOTS}/b2-${vp.n}-progress.png`, fullPage: true });
      if (vp.n === 'desktop') {
        kit.analyzeMode = 'ok'; await page.click('#analyzeProgressBtn');
        check(await waitText(page, '#analyzeProgressResult', /Your mastery of Linked List is improving/) && kit.analyzeBodies.at(-1)?.courseId === dsa.id, 'PROGRESS: "Analyze My Progress" shows the analysis (request { courseId })');
        kit.analyzeMode = 'fallback'; await page.click('#analyzeProgressBtn');
        check(await waitText(page, '#analyzeProgressResult', /AI temporarily unavailable - showing a data summary instead/), 'PROGRESS: a fallback analysis is labelled as such');
        kit.analyzeMode = 'fail'; await page.click('#analyzeProgressBtn');
        check(await waitText(page, '#analyzeProgressResult', /Could not analyze progress: Analysis is unavailable/), 'PROGRESS: an unavailable AI shows a readable error');
        await page.reload({ waitUntil: 'domcontentloaded' }); check(await waitText(page, '#progressStats', /DSA Overall Mastery/), 'PROGRESS: a browser refresh keeps the course');
        await page.click('[role=tab]:has-text("OOP Progress")'); await waitText(page, 'main', /No diagnostic data yet for this course/);
        check((await urlOf(page)) === '/progress?course=oop' && !!(await page.$('text=No completed topic assessments yet for this course')) && !!(await page.$('text=Complete a diagnostic for this course to get personalized insights')), 'PROGRESS: a course without data shows honest empty states and the course in the address');
        check(await waitText(page, 'main', /Could not load path history/), 'PROGRESS: a course with no path history reports it (as the classic app does)');
        await go(page, '/progress'); check(await waitText(page, '#progressStats', /DSA Overall Mastery/), 'PROGRESS: with no course in the address the first course is shown');
      }

      // ================================================================ Profile
      await go(page, '/profile'); await waitText(page, '#profileFieldName', /Nadia Rahman/);
      check(/0112310001/.test(await text(page, '#profileFieldStudentId')) && /batch2\.student@example\.test/.test(await text(page, '#profileFieldEmail')), `${vp.n} PROFILE: account information comes from the real account`);
      const sum = await text(page, '#profileSummaryGrid');
      check(/Topics Completed1 \/ 4 Topics/.test(sum.replace(/\s+/g, '')) || /1 \/ 4 Topics/.test(sum), `${vp.n} PROFILE: the learning summary shows Topics Completed (1 / 4)`, sum);
      check(/Learning Time/.test(sum) && /Courses Studied/.test(sum) && /Topics Studied/.test(sum) && /Topics Mastered/.test(sum) && /Assessments Completed/.test(sum) && /Practice Completed/.test(sum), `${vp.n} PROFILE: all seven summary items are shown`);
      check(await waitText(page, '#profileCourseProgress', /DSA[\s\S]*1 \/ 3 Topics/), `${vp.n} PROFILE: course-wise progress shows Topics Completed for the student's own courses`);
      check(await waitText(page, '#profileTopicMastery', /DSA — Arrays/) && /DSA — Linked List/.test(await text(page, '#profileTopicMastery')) && !/Stack/.test(await text(page, '#profileTopicMastery')), `${vp.n} PROFILE: topic mastery lists only topics the student has engaged with`);
      check(await waitText(page, '#profileCurrentFocus', /Linked List/), `${vp.n} PROFILE: Current Learning Focus shows the real next topic`);
      check(await waitText(page, '#profileLearningTime', /Video \/ Playlist/) && /25m/.test(await text(page, '#profileLearningTime')) && /Total Active Learning Time/.test(await text(page, '#profileLearningTime')), `${vp.n} PROFILE: Learning Time Summary lists tracked activity and the total`);
      check(await waitText(page, 'main', /Initial Assessment: 30%/) && /Latest Assessment: 60%/.test(await text(page, 'main')), `${vp.n} PROFILE: Assessment Improvement shows the longer labels`);
      check(await waitText(page, '#profileActivityFeed', /Today/) && /Completed: Arrays playlist/.test(await text(page, '#profileActivityFeed')), `${vp.n} PROFILE: Recent Activity is grouped by day ("Today")`);
      check((await overflowX(page)) <= 1, `${vp.n} PROFILE: no horizontal page scroll`);
      if (process.env.LS_SHOTS && vp.n !== 'tablet') await page.screenshot({ path: `${process.env.LS_SHOTS}/b2-${vp.n}-profile.png`, fullPage: true });

      // ================================================================ contrast (desktop)
      if (vp.n === 'desktop') {
        for (const [path, ready] of [['/courses', '#myCoursesGrid [data-course-code=dsa]'], ['/courses/dsa', '#adaptiveCard h2'], ['/progress?course=dsa', '#progressDetails'], ['/profile', '#profileActivityFeed']] as const) {
          await go(page, path); await page.waitForSelector(ready, { timeout: 10000 }); await sleep(900);
          const light = await page.evaluate(CONTRAST_JS) as { bad: string[]; skipped: number };
          check(light.bad.length === 0, `CONTRAST (light) ${path}: text meets WCAG AA`, light.bad.slice(0, 5).join(' | '));
        }
        await page.click('#themeToggle'); await sleep(700);
        for (const [path, ready] of [['/courses', '#myCoursesGrid [data-course-code=dsa]'], ['/courses/dsa', '#adaptiveCard h2'], ['/progress?course=dsa', '#progressDetails'], ['/profile', '#profileActivityFeed']] as const) {
          await go(page, path); await page.waitForSelector(ready, { timeout: 10000 }); await sleep(900);
          const dark = await page.evaluate(CONTRAST_JS) as { bad: string[]; skipped: number };
          check(dark.bad.length === 0, `CONTRAST (dark) ${path}: text meets WCAG AA`, dark.bad.slice(0, 6).join(' | '));
        }
        await page.click('#themeToggle'); await sleep(300);
        // logout from the profile page
        await go(page, '/profile'); await waitText(page, '#profileFieldName', /Nadia/);
        await page.click('main >> button:has-text("Logout")'); await page.waitForSelector('#loginEmail');
        check(!(await page.evaluate(() => localStorage.getItem('adaptive_learning_path_token'))), 'PROFILE: Logout clears the session and returns to the login page');
      }
      await ctx.close();
    }

    // ================================================================== account changes (a separate session: they change this student's name and password)
    {
      const S = await openApp(browser, { width: 1280, height: 900 }); const page = S.page;
      await login(page, email); await waitText(page, '#dashGreeting', /Nadia/);
      await go(page, '/profile'); await waitText(page, '#profileFieldName', /Nadia Rahman/);
      // edit name
      await page.click('#profileEditToggleBtn'); await page.fill('#profileEditName', '   '); await page.click('button:has-text("Save Changes")');
      check(/Name is required/.test(await text(page, '#profileEditError')), 'PROFILE: an empty name is refused');
      await page.fill('#profileEditName', 'Nadia R. Rahman'); await page.click('button:has-text("Save Changes")');
      await waitText(page, '#profileFieldName', /Nadia R\. Rahman/);
      check((await prisma.user.findUnique({ where: { id: stu.id } }))?.name === 'Nadia R. Rahman' && /Nadia R\. Rahman/.test(await text(page, 'body')), 'PROFILE: saving the name updates the account and the page');
      // change password
      await page.click('button:has-text("Change Password")');
      check(await visible(page, '[role=dialog]') && (await page.evaluate(() => document.activeElement?.id)) === 'cpCurrent', 'PASSWORD: the dialog opens with focus on the first field');
      await page.fill('#cpCurrent', PASSWORD); await page.fill('#cpNew', 'Brand-New-Pass-77!'); await page.fill('#cpConfirm', 'different'); await page.click('[role=dialog] button[type=submit]');
      check(/do not match/.test(await text(page, '#cpMessage')), 'PASSWORD: mismatching new passwords are refused');
      await page.fill('#cpCurrent', 'not-my-password'); await page.fill('#cpConfirm', 'Brand-New-Pass-77!'); await page.click('[role=dialog] button[type=submit]');
      check(await waitText(page, '#cpMessage', /Current password is incorrect/) && (await urlOf(page)) === '/profile' && !!(await page.evaluate(() => localStorage.getItem('adaptive_learning_path_token'))), 'PASSWORD: a wrong current password shows the message and does NOT end the session');
      await page.keyboard.press('Escape'); check(!(await visible(page, '[role=dialog]')), 'PASSWORD: Escape closes the dialog');
      await page.click('button:has-text("Change Password")'); await page.fill('#cpCurrent', PASSWORD); await page.fill('#cpNew', 'Brand-New-Pass-77!'); await page.fill('#cpConfirm', 'Brand-New-Pass-77!'); await page.click('[role=dialog] button[type=submit]');
      check(await waitText(page, '#cpMessage', /Password changed successfully/), 'PASSWORD: a valid change succeeds');
      await sleep(1800); check(!(await visible(page, '[role=dialog]')), 'PASSWORD: the dialog closes by itself after success');
      const res = await fetch(`${kit.realBase}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Brand-New-Pass-77!' }) });
      check(res.status === 200, 'PASSWORD: the new password works against the real backend');
      await page.reload({ waitUntil: 'domcontentloaded' }); check(await waitText(page, '#profileFieldName', /Nadia/), 'PROFILE: a browser refresh keeps the profile');
      await S.ctx.close();
    }

    // ================================================================== a brand-new student
    const N = await openApp(browser, { width: 1280, height: 900 }); await login(N.page, email2); await waitText(N.page, '#dashGreeting', /Fresh/);
    await go(N.page, '/profile'); await waitText(N.page, '#profileFieldName', /Fresh Student/);
    // wait for EVERY section to finish loading before reading the page once (the check below is unchanged; reading after only three sections had
    // loaded failed intermittently, observed 2026-11-13)
    for (const re of [/No activity yet/, /No topics assessed yet/, /No assessments completed yet/, /No active learning path yet/, /No tracked learning activity yet/]) await waitText(N.page, 'main', re);
    const t = await text(N.page, 'main');
    check(/No topics assessed yet/.test(t) && /No active learning path yet/.test(t) && /No tracked learning activity yet/.test(t) && /No assessments completed yet/.test(t) && /No activity yet/.test(t), 'NEW STUDENT PROFILE: every section has an honest empty state (nothing invented)');
    await go(N.page, '/progress?course=dsa'); check(await waitText(N.page, 'main', /No diagnostic data yet for this course/), 'NEW STUDENT PROGRESS: empty state');
    await go(N.page, '/courses/dsa'); await waitText(N.page, '#courseTopicList', /Not Assessed/); check(await waitText(N.page, 'main', /Take Diagnostic Assessment/) && /Not Assessed/.test(await text(N.page, '#courseTopicList')), 'NEW STUDENT COURSE: offers the diagnostic; topics show Not Assessed');
    await N.ctx.close();

    check(kit.pageErrors.length === 0, 'no uncaught JavaScript errors', kit.pageErrors.slice(0, 3).join(' | '));
    check(kit.external.every((u) => /fonts\.(googleapis|gstatic)\.com/.test(u)), 'NETWORK: nothing but the (blocked) web-font host was contacted', kit.external.filter((u) => !/fonts\./.test(u)).slice(0, 3).join(' '));
  } finally {
    await browser.close(); server.close(); await prisma.$disconnect();
  }
  console.log(`\n${passed} passed, ${failed} failed (LearnSight React Batch 2: My Courses, Course, Progress, Profile; real Chromium + real app + minova_test)`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
