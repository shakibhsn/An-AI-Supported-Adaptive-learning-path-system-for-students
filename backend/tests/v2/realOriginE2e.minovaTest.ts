/**
 * REAL-ORIGIN END-TO-END (closest thing to the live pilot that does not touch studyguard): a separate server PROCESS with the Action F settings
 * on `minova_test`, the real frontend served over HTTP from its own origin, and real Chromium talking to the API with NO request interception
 * (so real CORS, real headers, real network). Developer grants an Easy testing session in the existing Developer tools; a student finishes it on
 * their own account; official progression is proven unchanged. The AI provider is a mock host with a fake key (no real Groq call is possible).
 * Run: npx tsx tests/v2/realOriginE2e.minovaTest.ts
 */
import '../integration/testEnv';
import { spawn, execSync } from 'child_process';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright';
import { prisma } from '../../src/prisma';
import { signToken } from '../../src/utils/auth.utils';
import { check, finish } from './harness';

declare const window: any; declare const document: any; declare const courseIdCache: any; declare const ActivityTracker: any;
const API_PORT = 4188, WEB_PORT = 3188;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ACTION_F_ENV = { COURSE_EXAM_V2_ENABLED: 'true', GRADING_RPM_BUDGET: '15', GRADING_TPM_BUDGET: '4000', GRADING_DAILY_REQUEST_BUDGET: '500', GRADING_DAILY_TOKEN_BUDGET: '100000', GRADING_WORKER_CONCURRENCY: '2' };

(async () => {
  check(((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d === 'minova_test', 'database is minova_test');
  // other suites leave queued grading jobs in minova_test; park them so the server under test cannot pick them up (this suite must make no AI request)
  await prisma.$executeRawUnsafe(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`);
  const tag = Date.now().toString(36);
  const course = await prisma.course.create({ data: { code: 'RO' + tag.toUpperCase(), name: 'Real origin course' } });
  const topic = await prisma.topic.create({ data: { courseId: course.id, name: 'Origin Topic' } });
  for (let i = 0; i < 7; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `RO mcq ${tag} ${i}`, options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `Option ${l} ${i}` })), correctAnswer: 'A', difficulty: 'EASY', questionType: 'MCQ', subtopic: i % 2 ? 'Alpha' : 'Beta', maxScore: 1 } });
  for (let i = 0; i < 3; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `RO short ${tag} ${i}`, options: [], correctAnswer: '', difficulty: 'EASY', questionType: 'SHORT_ANSWER', subtopic: 'Beta', expectedConcepts: ['alpha concept', 'beta concept'], maxScore: 2 } });
  for (let i = 0; i < 3; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `RO problem ${tag} ${i}`, options: [], correctAnswer: '', difficulty: 'EASY', questionType: 'PROBLEM_SOLVING', subtopic: 'Alpha', expectedConcepts: ['gamma concept', 'delta concept'], maxScore: 3 } });
  const mk = async (n: string, role?: string) => { const u = await prisma.user.create({ data: { name: n, studentId: `RO${tag}${n}`, email: `ro-${n}-${tag}@example.test`, passwordHash: 'x' } }); if (role) await prisma.userRole.create({ data: { userId: u.id, role } }); return { id: u.id, email: u.email, token: signToken({ userId: u.id, email: u.email }) }; };
  const dev = await mk('dev', 'DEVELOPER'), stu = await mk('stu'), other = await mk('other');

  // static frontend on its own origin + the real API server process (Action F env, mock AI host, fake key)
  const html = fs.readFileSync(path.join(__dirname, '../../../frontend/index.html'));
  const web = http.createServer((_q, r) => { r.setHeader('Content-Type', 'text/html; charset=utf-8'); r.end(html); }); await new Promise<void>((r) => web.listen(WEB_PORT, r));
  const logs: string[] = [];
  const child = spawn('npx', ['tsx', path.join('src', 'server.ts')], { cwd: path.join(__dirname, '..', '..'), shell: true, env: { ...process.env, ...ACTION_F_ENV, PORT: String(API_PORT), NODE_ENV: 'development', FRONTEND_ORIGIN: `http://localhost:${WEB_PORT}`, XAI_API_KEY: 'e2e-fake-key', XAI_BASE_URL: 'https://groq.mock/v1', DEV_TOOLS_ENABLED: '', STAFF_SIGNUP_EMAILS: '', VERIFIER_EXCEPTION_ENABLED: '' } });
  child.stdout.on('data', (d) => logs.push(String(d))); child.stderr.on('data', (d) => logs.push(String(d)));
  const api = `http://127.0.0.1:${API_PORT}/api`;
  let up = false; for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${API_PORT}/health`)).status === 200; } catch { /* booting */ } if (!up) await sleep(1000); }
  const browser = await chromium.launch(); const pageErrors: string[] = []; const failedReqs: string[] = [];
  try {
    check(up, 'the real server process is up with the Action F settings');
    const open = async (token: string) => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const page = await ctx.newPage();
      page.on('pageerror', (e) => pageErrors.push(String(e))); page.on('requestfailed', (r) => failedReqs.push(r.method() + ' ' + r.url() + ' ' + (r.failure()?.errorText || '')));
      page.on('dialog', (d) => d.accept());
      await page.addInitScript((b) => { (window as any).__API_BASE__ = b; (window as any).__COURSE_EXAM_CARD__ = true; }, api);
      await page.goto(`http://localhost:${WEB_PORT}/`); await page.waitForLoadState('domcontentloaded');
      await page.evaluate((t) => { (window as any).getAuthToken = () => t; ActivityTracker.logInstant = () => undefined; ActivityTracker.start = () => undefined; ActivityTracker.end = () => undefined; }, token);
      return { page, ctx };
    };
    const hub = async (page: any) => { await page.evaluate(async ([k, id]: string[]) => { courseIdCache[k] = id; (window as any).switchScreen('s19'); await (window as any).renderAssessmentsHub(k); }, [course.code.toLowerCase(), course.id]); await page.waitForFunction(() => { const b = document.getElementById('assessmentsHubBody'); return b && !/Loading/.test(b.textContent || ''); }); await sleep(900); };
    const text = (page: any, sel: string) => page.evaluate((s: string) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim(), sel);
    const official = async () => JSON.stringify(((await prisma.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "AssessmentAttempt" WHERE "userId"=$1) a, (SELECT count(*)::int FROM "TopicMastery" WHERE "userId"=$1) m, (SELECT count(*)::int FROM "LearningActivity" WHERE "userId"=$1) l, (SELECT count(*)::int FROM "LearningPath" WHERE "userId"=$1) p, (SELECT count(*)::int FROM "CourseExamResult" WHERE "userId"=$1) r`, stu.id)) as any[])[0]);

    // ---- Developer: existing Developer tools, every tab
    const d = await open(dev.token); await hub(d.page);
    check(/Developer tools - Course exam and question bank/.test(await text(d.page, '#cxDev summary')), 'real origin: the Developer sees the Developer tools in the Assessments screen');
    await d.page.evaluate(() => (document.querySelector('#cxDev summary') as any).click());
    for (const sec of ['readiness', 'bank', 'queue', 'config', 'grading', 'practice', 'testing', 'audit']) { await d.page.evaluate((k: string) => (document.querySelector(`[data-cx-sec="${k}"]`) as any).click(), sec); await sleep(700); }
    check(/ROLE|Audit|No audit|audit/i.test(await text(d.page, '#cxDevPane')), 'real origin: all eight Developer tabs load (the audit trail is the last one shown)');
    // grant an Easy testing session to the student through the UI
    await d.page.evaluate(() => (document.querySelector('[data-cx-sec="testing"]') as any).click()); await sleep(800);
    await d.page.selectOption('#cxGrantScope', 'TOPIC_ASSESSMENT'); await sleep(200);
    await d.page.fill('#cxGrantEmail', stu.email); await d.page.selectOption('#cxGrantTopic', topic.id); await d.page.selectOption('#cxGrantDiff', 'EASY'); await d.page.fill('#cxGrantReason', 'real-origin pilot rehearsal'); await d.page.click('#cxGrantBtn'); await sleep(1200);
    check(/Testing session granted/.test(await text(d.page, '#cxDevMsg')), 'real origin: the Developer grants an Easy testing session to the student in the Developer tools');
    await d.ctx.close();

    // ---- the student, own account
    const before = await official();
    const s = await open(stu.token); await hub(s.page);
    check(!(await s.page.evaluate(() => !!document.getElementById('cxDev'))), 'real origin: the student does not get the Developer tools');
    check(/Testing session: Easy assessment - Origin Topic/.test(await text(s.page, '.cx-testing')) && /does not unlock any level/.test(await text(s.page, '.cx-testing')), 'real origin: the student sees the Easy testing session, labelled as not unlocking anything');
    await s.page.evaluate(() => (document.querySelector('.cx-testing button') as any).click()); await s.page.waitForSelector('#cxAQuestion', { timeout: 15000 });
    check(/not counted/.test(await text(s.page, '#cxTestBanner')), 'real origin: the in-session view carries the testing banner');
    await s.page.click('#cxASubmit'); await s.page.waitForSelector('#cxConfirmYes'); await s.page.click('#cxConfirmYes'); await s.page.waitForSelector('#cxAResult', { timeout: 30000 });
    check(/Testing session result/.test(await text(s.page, '#cxAResult')) && /Not counted/i.test(await text(s.page, '#cxAResult')), 'real origin: the result is labelled as a testing result and not counted');
    check((await official()) === before, 'ISOLATION: the student\'s official attempts, mastery, activity, learning path and course results are unchanged');
    const st = await (await fetch(`${api}/topics/${topic.id}/assessment/state`, { headers: { Authorization: `Bearer ${stu.token}` } })).json() as any;
    check(st.difficulties.EASY.bestPercentage === null && st.lastAttempts.EASY === null && !st.activeAttempt, 'ISOLATION: the official Easy level shows no result and no active attempt after the testing session', JSON.stringify(st.difficulties?.EASY));
    const o = await open(other.token); await hub(o.page);
    check(!(await o.page.evaluate(() => !!document.querySelector('.cx-testing'))), 'another student sees no testing session (it belongs to the granted student only)');
    await o.ctx.close(); await s.ctx.close();

    check(failedReqs.filter((r) => !/favicon|fonts\.g|cdn\.|tailwind|youtube|googleapis/i.test(r)).length === 0, 'no failed API request (real CORS and network worked)', failedReqs.slice(0, 3).join(' | '));
    check(pageErrors.filter((e) => !/tailwind/i.test(e)).length === 0, 'no uncaught page errors', pageErrors.slice(0, 2).join(' | '));
    check(!/ai\.call/.test(logs.join('')) && !/e2e-fake-key/.test(logs.join('')), 'no AI request was made and the fake key never appears in the server log');
  } finally {
    await browser.close(); web.close();
    try { const out = execSync('netstat -ano', { encoding: 'utf8' }); const pids = new Set(out.split(/\r?\n/).filter((l) => l.includes(`:${API_PORT} `) && /LISTENING/.test(l)).map((l) => l.trim().split(/\s+/).pop())); for (const pid of pids) if (pid && /^\d+$/.test(pid)) execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' }); } catch { /* already gone */ }
    child.kill(); await prisma.$disconnect();
  }
  finish('real-origin end-to-end (separate server process, real CORS, real Chromium, minova_test)');
})().catch((e) => { console.log('FAIL: unexpected error: ' + (e.stack ?? e)); process.exit(1); });
