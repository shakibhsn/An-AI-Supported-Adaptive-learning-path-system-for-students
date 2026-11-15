/**
 * NGROK-STYLE END-TO-END: one public origin (a non-localhost host name, exactly like an ngrok URL), the API serving the page (SERVE_FRONTEND), a
 * real server process behind a "proxy" (TRUST_PROXY=1), and three separate browser sessions at the same time: a Developer and two students who log in
 * with real credentials through the real login form. No request interception, no injected tokens. The Developer searches the directory, selects both
 * students, confirms their identities and grants an Easy assessment; both students take it simultaneously on their own accounts; the Developer
 * monitors the results. Also: separate sessions never overwrite each other, one student cannot read another's attempt, per-user rate limiting behind
 * a proxy, and foreign origins are still refused. A real ngrok tunnel itself cannot be started from the test environment.
 * Run: npx tsx tests/v2/ngrokStyleE2e.minovaTest.ts
 */
import '../integration/testEnv';
import { spawn, execSync } from 'child_process';
import path from 'path';
import { chromium } from 'playwright';
import { prisma } from '../../src/prisma';
import { check, finish } from './harness';

declare const window: any; declare const document: any; declare const currentUser: any; declare const localStorage: any;
const PORT = 4210, PORT2 = 4211, HOST = 'demo.ngrok-test.local';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const killPort = (port: number) => { try { const out = execSync('netstat -ano', { encoding: 'utf8' }); const pids = new Set(out.split(/\r?\n/).filter((l) => l.includes(`:${port} `) && /LISTENING/.test(l)).map((l) => l.trim().split(/\s+/).pop())); for (const pid of pids) if (pid && /^\d+$/.test(pid)) execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' }); } catch { /* gone */ } };
const bootServer = async (port: number, extra: Record<string, string>) => {
  const logs: string[] = [];
  const child = spawn('npx', ['tsx', path.join('src', 'server.ts')], { cwd: path.join(__dirname, '..', '..'), shell: true, env: { ...process.env, PORT: String(port), NODE_ENV: 'development', COURSE_EXAM_V2_ENABLED: 'true', V2_RATE_MUTATE: '5000', V2_RATE_SAVE: '5000', XAI_API_KEY: 'e2e-fake-key', XAI_BASE_URL: 'https://groq.mock/v1', DEV_TOOLS_ENABLED: '', STAFF_SIGNUP_EMAILS: '', FRONTEND_MODE: '' /* this test is about the Classic page: the owner's local .env may set FRONTEND_MODE=react, which must not leak in (dotenv never overrides a variable that is already defined) */, ...extra } });
  child.stdout.on('data', (d) => logs.push(String(d))); child.stderr.on('data', (d) => logs.push(String(d)));
  let up = false; for (let i = 0; i < 60 && !up; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/health`); up = r.status === 200; if (!up) logs.push('probe status ' + r.status); } catch (e: any) { if (i % 10 === 9) logs.push('probe error ' + JSON.stringify({ m: e.message, c: String(e.cause), code: e.cause && e.cause.code })); } if (!up) await sleep(1000); }
  return { child, logs, up };
};

(async () => {
  check(((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d === 'minova_test', 'database is minova_test');
  await prisma.$executeRawUnsafe(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`);
  const tag = Date.now().toString(36);
  const course = await prisma.course.create({ data: { code: 'NG' + tag.toUpperCase().slice(-4), name: 'Ngrok style course' } });
  const topic = await prisma.topic.create({ data: { courseId: course.id, name: 'Origin Alpha' } });
  for (let i = 0; i < 7; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `NG mcq ${tag} ${i}`, options: ['A', 'B', 'C', 'D'].map((l) => ({ letter: l, text: `Option ${l} ${i}` })), correctAnswer: 'A', difficulty: 'EASY', questionType: 'MCQ', subtopic: i % 2 ? 'Alpha' : 'Beta', maxScore: 1 } });
  for (let i = 0; i < 3; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `NG short ${tag} ${i}`, options: [], correctAnswer: '', difficulty: 'EASY', questionType: 'SHORT_ANSWER', subtopic: 'Beta', expectedConcepts: ['alpha concept', 'beta concept'], maxScore: 2 } });
  for (let i = 0; i < 3; i++) await prisma.practiceQuestion.create({ data: { courseId: course.id, topicId: topic.id, question: `NG problem ${tag} ${i}`, options: [], correctAnswer: '', difficulty: 'EASY', questionType: 'PROBLEM_SOLVING', subtopic: 'Alpha', expectedConcepts: ['gamma concept', 'delta concept'], maxScore: 3 } });

  const main = await bootServer(PORT, { SERVE_FRONTEND: 'true', TRUST_PROXY: '1', FRONTEND_ORIGIN: 'http://localhost:3000' });
  if (!main.up) console.log('SERVER LOG: ' + main.logs.join('').slice(0, 1500));
  check(main.up, 'the real server process is up in single-origin mode behind a proxy');
  const origin = `http://${HOST}:${PORT}`;                 // what the BROWSERS use (a non-localhost name, like an ngrok URL)
  const direct = `http://127.0.0.1:${PORT}`;              // what this Node process uses (it cannot resolve the fake name)
  const browser = await chromium.launch({ args: [`--host-resolver-rules=MAP ${HOST} 127.0.0.1`] });
  const pageErrors: string[] = []; const failed: string[] = [];
  try {
    // ---- real accounts through the real public sign-up API (the way people register)
    const pw = 'Passw0rd-' + tag; const reg = async (name: string, sid: string, email: string) => (await fetch(`${direct}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.' + (Math.floor(Math.random() * 200) + 1) }, body: JSON.stringify({ name, studentId: sid, universityEmail: email, password: pw, confirmPassword: pw }) })).status;
    const emails = { dev: `dev.${tag}@uiu.ac.bd`, s1: `rahim.${tag}@uiu.ac.bd`, s2: `karim.${tag}@uiu.ac.bd` }; const sids = { s1: `0112${tag.slice(-5)}1`, s2: `0112${tag.slice(-5)}2` };
    check((await reg('Demo Developer', 'DEVN' + tag, emails.dev)) === 201 && (await reg('Rahim Uddin', sids.s1, emails.s1)) === 201 && (await reg('Rahim Uddin', sids.s2, emails.s2)) === 201, 'a Developer account and two students (with the SAME name) registered through the public sign-up');
    await prisma.userRole.create({ data: { userId: (await prisma.user.findUniqueOrThrow({ where: { email: emails.dev } })).id, role: 'DEVELOPER' } });   // the approved bootstrap step (test database)
    const open = async (xff: string) => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, extraHTTPHeaders: { 'X-Forwarded-For': xff } }); const page = await ctx.newPage();
      page.on('pageerror', (e) => pageErrors.push(String(e))); page.on('requestfailed', (r) => failed.push(r.url() + ' ' + (r.failure()?.errorText || ''))); page.on('dialog', (d) => d.accept('revoked in the demo'));
      await page.goto(origin + '/', { waitUntil: 'domcontentloaded', timeout: 60000 }); return { ctx, page };
    };
    const login = async (page: any, email: string) => { await page.waitForSelector('#loginEmail', { timeout: 20000 }); await page.fill('#loginEmail', email); await page.fill('#loginPassword', pw); await page.click('#authSubmitBtn'); };
    const active = (page: any) => page.evaluate(() => (document.querySelector('.screen-view.active') as any)?.id || '');
    const text = (page: any, sel: string) => page.evaluate((s: string) => (document.querySelector(s)?.innerText || '').replace(/\s+/g, ' ').trim(), sel);

    // ---- three simultaneous sessions on the one public origin
    const D = await open('198.51.100.10'), S1 = await open('198.51.100.21'), S2 = await open('198.51.100.22');
    await login(D.page, emails.dev); await login(S1.page, emails.s1); await login(S2.page, emails.s2);
    await D.page.waitForFunction(() => document.querySelector('.screen-view.active')?.id === 'sDev', null, { timeout: 30000 });
    await Promise.all([S1.page, S2.page].map((pg) => pg.waitForFunction(() => /^s(02|15)$/.test(document.querySelector('.screen-view.active')?.id || ''), null, { timeout: 30000 })));
    check((await active(D.page)) === 'sDev' && /^s(02|15)$/.test(await active(S1.page)) && /^s(02|15)$/.test(await active(S2.page)), 'NGROK: Developer and both students are logged in at the same time on the same public URL, each in the right interface');
    check((await D.page.evaluate(() => (typeof currentUser !== 'undefined' && currentUser ? currentUser.email : null))) === emails.dev && (await S1.page.evaluate(() => (typeof currentUser !== 'undefined' && currentUser ? currentUser.email : null))) === emails.s1 && (await S2.page.evaluate(() => (typeof currentUser !== 'undefined' && currentUser ? currentUser.email : null))) === emails.s2, 'NGROK: each browser session holds its own identity (one login never overwrites another)');

    // ---- Developer: directory -> selection -> identity confirmation -> grant
    await D.page.selectOption('#devCourseSel', course.code.toLowerCase()); await sleep(800);
    await D.page.evaluate(() => (document.querySelector('#devNav [data-dev-sec="testing"]') as any).click()); await D.page.waitForSelector('#tdSearch', { timeout: 15000 });
    await D.page.fill('#tdSearch', 'Rahim Uddin'); await D.page.click('#tdSearchBtn'); await D.page.waitForFunction(() => document.querySelectorAll('#tdResults label[data-uid]').length >= 2, null, { timeout: 15000 });
    const rows = await D.page.evaluate(() => Array.from(document.querySelectorAll('#tdResults label[data-uid]')).map((r: any) => r.innerText.replace(/\s+/g, ' ')));
    const mine = rows.filter((r: string) => r.includes(emails.s1) || r.includes(emails.s2));
    check(mine.length === 2 && mine.some((r: string) => r.includes(sids.s1)) && mine.some((r: string) => r.includes(sids.s2)) && mine[0].includes(sids.s1) !== mine[1].includes(sids.s1), 'DIRECTORY: two students with the same name are listed with their different Student IDs and emails (the two accounts differ by Student ID and email)', rows.join(' | '));
    check(!(await D.page.evaluate(() => /passwordHash|\$2[aby]\$/.test(document.body.innerHTML))), 'DIRECTORY: no password hash anywhere in the page');
    await D.page.fill('#tdSearch', sids.s1); await D.page.click('#tdSearchBtn'); await sleep(900);
    check((await D.page.evaluate(() => document.querySelectorAll('#tdResults label[data-uid]').length)) === 1, 'DIRECTORY: an exact Student ID finds exactly one account');
    await D.page.click(`#tdResults label[data-uid] input`);
    await D.page.fill('#tdSearch', sids.s2); await D.page.click('#tdSearchBtn'); await sleep(900); await D.page.click(`#tdResults label[data-uid] input`);
    check(/Selected students: 2/.test(await text(D.page, '#tdSelectedCount')) && (await D.page.evaluate(() => document.querySelectorAll('#tdSelected [data-uid]').length)) === 2, 'SELECT: both students are in the selection (chips), independent of the search results');
    await D.page.click('#tdTopics input[data-topic]'); await D.page.click('#tdLevels input[data-level="EASY"]'); await D.page.fill('#tdReason', 'live demonstration with the two selected students');
    await D.page.selectOption('#tdDuration', '3');
    await D.page.click('#tdReview'); await D.page.waitForSelector('#tdConfirm:not(.hidden)', { timeout: 10000 });
    const conf = await text(D.page, '#tdConfirm');
    check(conf.includes('Rahim Uddin') && conf.includes(sids.s1) && conf.includes(sids.s2) && conf.includes(emails.s1) && conf.includes(emails.s2) && /Origin Alpha/.test(conf) && /Easy/.test(conf) && /3 hours/.test(conf) && /2 students x 1 assessment = 2 grants/.test(conf), 'CONFIRM: the summary shows each student\'s name, Student ID and email, the course, topic, level, duration and the grant count');
    check(await D.page.evaluate(() => (document.getElementById('tdSubmit') as any).disabled), 'CONFIRM: the grant button stays disabled until the identities are confirmed');
    await D.page.check('#tdConfirmCheck'); await D.page.click('#tdSubmit'); await D.page.waitForSelector('#tdOutcome table', { timeout: 15000 }); await sleep(1500);
    check(/2 granted/.test(await text(D.page, '#tdOutcome')) && (await D.page.evaluate(() => document.querySelectorAll('#tdMonBody .td-grant').length)) === 2, 'GRANT: both students were granted and the monitor lists the two new grants');
    const dbg = (await prisma.$queryRawUnsafe(`SELECT u.email, o."topicId", o.difficulty, o."scopeType" FROM "TestingOverride" o JOIN "User" u ON u.id=o."studentId" WHERE o."courseId"=$1 ORDER BY u.email`, course.id)) as any[];
    check(dbg.length === 2 && dbg.every((g) => g.topicId === topic.id && g.difficulty === 'EASY' && g.scopeType === 'TOPIC_ASSESSMENT') && dbg[0].email === emails.s2 && dbg[1].email === emails.s1, 'GRANT: the database holds exactly one Easy grant for each selected account (and nothing for the course final exam or other levels)');

    // ---- both students take it SIMULTANEOUSLY on their own accounts
    const before = JSON.stringify(((await prisma.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "AssessmentAttempt") a, (SELECT count(*)::int FROM "TopicMastery") m, (SELECT count(*)::int FROM "LearningPath") p, (SELECT count(*)::int FROM "CourseExamResult") r`)) as any[])[0]);
    const code = course.code.toLowerCase();
    const hub = async (pg: any) => { await pg.evaluate(async (k: string) => { (window as any).switchScreen('s19'); await (window as any).renderAssessmentsHub(k); }, code); await pg.waitForFunction(() => { const b = document.getElementById('assessmentsHubBody'); return b && !/Loading/.test(b.textContent || ''); }); await sleep(1200); };
    await Promise.all([hub(S1.page), hub(S2.page)]);
    for (const pg of [S1.page, S2.page]) check(/Testing session: Easy assessment - Origin Alpha/.test(await text(pg, '.cx-testing')) && !/DEVELOPER/i.test(await text(pg, '#assessmentsHubBody')), 'STUDENT: sees the Easy testing session card on their own account (and no Developer interface)');
    await Promise.all([S1.page, S2.page].map((pg) => pg.evaluate(() => (document.querySelector('.cx-testing button') as any).click())));
    await Promise.all([S1.page, S2.page].map((pg) => pg.waitForSelector('#cxAQuestion', { timeout: 20000 })));
    const att = (await prisma.$queryRawUnsafe(`SELECT a.id, u.email FROM "TestingAssessmentAttempt" a JOIN "User" u ON u.id=a."userId" WHERE a."courseId"=$1`, course.id)) as any[];
    check(att.length === 2 && new Set(att.map((a) => a.id)).size === 2 && att.some((a) => a.email === emails.s1) && att.some((a) => a.email === emails.s2), 'CONCURRENT: two separate testing attempts exist, one per student account');
    // one student cannot read the other's attempt (real tokens, real HTTP through the public origin)
    const tok1 = await S1.page.evaluate(() => localStorage.getItem('adaptive_learning_path_token')), a2id = att.find((a) => a.email === emails.s2).id;
    const cross = await S1.page.evaluate(async ([id, o]: string[]) => { const t = localStorage.getItem('adaptive_learning_path_token'); const r = await fetch(`${o}/api/testing-assessment-attempts/${id}`, { headers: { Authorization: 'Bearer ' + t } }); return r.status; }, [a2id, origin]);
    check(cross === 404 && !!tok1, 'ISOLATION: student 1 cannot open student 2\'s attempt through the same public URL (404)');
    // answer differently, submit both at the same moment
    await S1.page.evaluate(() => { const t = document.querySelector('#cxAnswer, textarea') as any; if (t) { t.value = 'alpha concept from student one'; t.dispatchEvent(new Event('input', { bubbles: true })); } });
    await Promise.all([S1.page, S2.page].map(async (pg) => { await pg.click('#cxASubmit'); await pg.waitForSelector('#cxConfirmYes'); }));
    await Promise.all([S1.page, S2.page].map((pg) => pg.click('#cxConfirmYes')));
    await Promise.all([S1.page, S2.page].map((pg) => pg.waitForSelector('#cxAResult', { timeout: 40000 })));
    for (const pg of [S1.page, S2.page]) check(/testing session result/i.test(await text(pg, '#cxAResult')) && /not counted/i.test(await text(pg, '#cxAResult')), 'STUDENT: the result is labelled as a testing session and Not counted', await text(pg, '#cxAResult'));
    const done = (await prisma.$queryRawUnsafe(`SELECT u.email, a.status FROM "TestingAssessmentAttempt" a JOIN "User" u ON u.id=a."userId" WHERE a."courseId"=$1`, course.id)) as any[];
    check(done.length === 2 && done.every((d) => d.status === 'completed'), 'CONCURRENT: both attempts completed independently');
    const after = JSON.stringify(((await prisma.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "AssessmentAttempt") a, (SELECT count(*)::int FROM "TopicMastery") m, (SELECT count(*)::int FROM "LearningPath") p, (SELECT count(*)::int FROM "CourseExamResult") r`)) as any[])[0]);
    check(before === after, 'ISOLATION: official attempts, mastery, learning paths and course results are unchanged by both testing attempts');
    const stateS1: any = await S1.page.evaluate(async ([tid, o]: string[]) => { const t = localStorage.getItem('adaptive_learning_path_token'); const r = await fetch(`${o}/api/topics/${tid}/assessment/state`, { headers: { Authorization: 'Bearer ' + t } }); return r.json(); }, [topic.id, origin]);
    check(stateS1.difficulties.EASY.bestPercentage === null && stateS1.lastAttempts.EASY === null, 'ISOLATION: the student\'s official Easy level shows no result (the testing result is separate)');

    // ---- Developer monitor, still logged in
    await D.page.click('#tdMonApply'); await sleep(1200);
    const monText = await text(D.page, '#tdMonBody');
    check((await active(D.page)) === 'sDev' && /completed/i.test(monText) && (monText.match(/TESTING SESSION - NOT COUNTED/gi) || []).length === 2 && /Completed: 2/.test(await text(D.page, '#tdCounts')), 'MONITOR: the Developer (still logged in) sees both attempts completed with their results, labelled not counted', monText + ' || ' + (await text(D.page, '#tdCounts')));
    await D.page.selectOption('#tdMonState', 'COMPLETED'); await D.page.click('#tdMonApply'); await sleep(900);
    check((await D.page.evaluate(() => document.querySelectorAll('#tdMonBody .td-grant').length)) === 2, 'MONITOR: filtering by state works');
    await D.page.fill('#tdMonQ', sids.s2); await D.page.click('#tdMonApply'); await sleep(900);
    check((await D.page.evaluate(() => document.querySelectorAll('#tdMonBody .td-grant').length)) === 1 && (await text(D.page, '#tdMonBody')).includes(emails.s2), 'MONITOR: filtering by student works');
    await D.page.click('#tdMonBody .td-student-history'); await sleep(900);
    check(/Testing history/.test(await text(D.page, '#tdStudentHistory')) && /not signed in as this student/.test(await text(D.page, '#tdStudentHistory')), 'HISTORY: the Developer opens a student\'s testing history without impersonating the student');
    // ---- rate limiting behind a proxy: users are told apart by their forwarded address
    let tooMany = 0; for (let i = 0; i < 30; i++) { const r = await fetch(`${direct}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '192.0.2.' + (i + 1) }, body: JSON.stringify({ email: 'nobody@uiu.ac.bd', password: 'wrongwrong1' }) }); if (r.status === 429) tooMany++; }
    check(tooMany === 0, 'PROXY: with TRUST_PROXY=1, thirty different people logging in through the tunnel are not throttled as one address');
    const noProxy = await bootServer(PORT2, { SERVE_FRONTEND: 'true' });
    let throttled = 0; for (let i = 0; i < 30; i++) { const r = await fetch(`http://127.0.0.1:${PORT2}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '192.0.2.' + (i + 1) }, body: JSON.stringify({ email: 'nobody@uiu.ac.bd', password: 'wrongwrong1' }) }); if (r.status === 429) throttled++; }
    check(throttled > 0, 'PROXY: without TRUST_PROXY everyone behind the tunnel looks like one address and the login limiter throttles them (documented: TRUST_PROXY=1 is required behind ngrok)', 'throttled ' + throttled);
    killPort(PORT2); noProxy.child.kill();
    // ---- foreign origins are still refused (single-origin mode does not open CORS)
    const evil = await fetch(`${direct}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example', 'X-Forwarded-Host': `${HOST}:${PORT}` }, body: JSON.stringify({ email: 'x@uiu.ac.bd', password: 'x' }) });
    check(evil.status >= 400 && !evil.headers.get('access-control-allow-origin'), 'CORS: a request from a foreign website origin is still refused');
    const same = await fetch(`${direct}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Forwarded-Host': `${HOST}:${PORT}` }, body: JSON.stringify({ email: 'x@uiu.ac.bd', password: 'x' }) });
    check(same.status === 401 && same.headers.get('access-control-allow-origin') === origin, 'CORS: a request from the public origin itself is accepted (same origin)');
    check(failed.filter((u) => !/favicon|fonts\.g|cdn\.|tailwind|youtube|googleapis/i.test(u)).length === 0, 'no failed request in any of the three browser sessions', failed.slice(0, 3).join(' | '));
    check(pageErrors.filter((e) => !/tailwind/i.test(e)).length === 0, 'no uncaught page errors in any session', pageErrors.slice(0, 2).join(' | '));
    check(!/ai\.call/.test(main.logs.join('')) && !/e2e-fake-key/.test(main.logs.join('')), 'no AI request was made and the key never appears in the server log');
    await Promise.all([D.ctx.close(), S1.ctx.close(), S2.ctx.close()]);
  } finally { await browser.close(); killPort(PORT); killPort(PORT2); main.child.kill(); await prisma.$disconnect(); }
  finish('ngrok-style end-to-end (one public origin, real logins, Developer + 2 students at once; minova_test)');
})().catch((e) => { console.log('FAIL: unexpected error: ' + (e.stack ?? e)); process.exit(1); });
