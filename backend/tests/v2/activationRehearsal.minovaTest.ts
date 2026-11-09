/**
 * ACTIVATION REHEARSAL on the isolated `minova_test` database: boots the REAL server process with exactly the environment block that Action F
 * would add (flag + grading budgets) and checks health, the grading worker start, route mounting, Developer vs role-less access and the parsed
 * budgets. The AI provider is pointed at a mock host with a fake key, so no real Groq call is possible. Nothing touches studyguard.
 * Run: npx tsx tests/v2/activationRehearsal.minovaTest.ts
 */
import '../integration/testEnv';
import { spawn, execSync } from 'child_process';
import path from 'path';
import { prisma } from '../../src/prisma';
import { signToken } from '../../src/utils/auth.utils';
import { loadGradingConfig } from '../../src/services/v2/gradingBudget';
import { check, finish } from './harness';

const ACTION_F_ENV = { COURSE_EXAM_V2_ENABLED: 'true', GRADING_RPM_BUDGET: '15', GRADING_TPM_BUDGET: '4000', GRADING_DAILY_REQUEST_BUDGET: '500', GRADING_DAILY_TOKEN_BUDGET: '100000', GRADING_WORKER_CONCURRENCY: '2' };
const PORT = 4187;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  check(dbName === 'minova_test', 'rehearsal database is minova_test'); if (dbName !== 'minova_test') process.exit(2);

  // ---- the budgets parse to exactly the intended values
  const cfg = loadGradingConfig({ ...ACTION_F_ENV, GROQ_MAX_CONCURRENT: '6' });
  check(cfg.rpmBudget === 15 && cfg.tpmBudget === 4000 && cfg.dailyRequestBudget === 500 && cfg.dailyTokenBudget === 100000 && cfg.workerConcurrency === 2, 'the Action F block parses to RPM 15, TPM 4000, RPD 500, TPD 100000, concurrency 2');
  check(cfg.rpmBudget <= 30 / 2 && cfg.tpmBudget <= 8000 / 2 && cfg.dailyRequestBudget! <= 1000 / 2 && cfg.dailyTokenBudget! <= 200000 / 2, 'every grading budget is at most 50% of the verified Groq limit (30 / 8000 / 1000 / 200000)');

  // ---- fixtures: a Developer and a role-less student
  const tag = Date.now().toString(36);
  const mk = async (n: string, role?: string) => { const u = await prisma.user.create({ data: { name: n, studentId: `AR${tag}${n}`, email: `ar-${n}-${tag}@example.test`, passwordHash: 'x' } }); if (role) await prisma.userRole.create({ data: { userId: u.id, role } }); return signToken({ userId: u.id, email: u.email }); };
  const devTok = await mk('dev', 'DEVELOPER'), stuTok = await mk('stu');
  const courseCode = 'AR' + tag.toUpperCase();
  await prisma.course.create({ data: { code: courseCode, name: 'Activation rehearsal course' } });          // own fixture: never depends on what other suites left behind

  // other suites leave queued grading jobs in minova_test; park them so the server under test cannot pick them up (this suite must make no AI request)
  await prisma.$executeRawUnsafe(`UPDATE "AnswerGradingJob" SET status='CANCELLED', "lockedBy"=NULL, "lockedAt"=NULL WHERE status IN ('QUEUED','RUNNING')`);
  const callsBefore = ((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "GradingEvent" WHERE event='CALL'`)) as any[])[0].n;

  // ---- boot the real server with the Action F environment, on a spare port, against minova_test, with a mock AI host
  const logs: string[] = [];
  const child = spawn('npx', ['tsx', path.join('src', 'server.ts')], { cwd: path.join(__dirname, '..', '..'), shell: true, env: { ...process.env, ...ACTION_F_ENV, PORT: String(PORT), NODE_ENV: 'development', XAI_API_KEY: 'rehearsal-fake-key', XAI_BASE_URL: 'https://groq.mock/v1', DEV_TOOLS_ENABLED: '', STAFF_SIGNUP_EMAILS: '', VERIFIER_EXCEPTION_ENABLED: '' } });
  child.stdout.on('data', (d) => logs.push(String(d))); child.stderr.on('data', (d) => logs.push(String(d)));
  const base = `http://127.0.0.1:${PORT}`;
  let healthy = false; for (let i = 0; i < 60 && !healthy; i++) { try { healthy = (await fetch(base + '/health')).status === 200; } catch { /* not up yet */ } if (!healthy) await sleep(1000); }
  try {
    check(healthy, 'the server boots with the Action F environment and /health answers 200');
    await sleep(1500);
    const log = logs.join('');
    check(/v2\.worker_started/.test(log) && !/v2\.tables_missing/.test(log), 'the log shows v2.worker_started (and not v2.tables_missing)');
    check(!/rehearsal-fake-key/.test(log), 'the (fake) AI key never appears in the server log');
    const get = async (p: string, tok?: string) => (await fetch(base + p, { headers: tok ? { Authorization: `Bearer ${tok}` } : {} })).status;
    check((await get('/api/course-exams/DSA/state')) === 401, 'the student route is mounted and requires login (401, not 404)');
    check((await get('/api/dev/audit')) === 401, 'a Developer route without a login is 401');
    check((await get('/api/dev/audit', stuTok)) === 404, 'a role-less student gets 404 on a Developer route');
    check((await get('/api/dev/question-bank/coverage?course=NOPE', stuTok)) === 404 && (await get('/api/dev/grading/stats', stuTok)) === 404 && (await get('/api/dev/testing-overrides', stuTok)) === 404, 'a role-less student gets 404 on the question bank, grading and testing-grant tools');
    check((await get('/api/dev/audit', devTok)) === 200 && (await get('/api/dev/grading/stats', devTok)) === 200 && (await get('/api/dev/testing-overrides', devTok)) === 200, 'a Developer reaches the audit trail, grading statistics and grants (200)');
    check((await get('/api/dev/question-bank/questions?course=' + courseCode, devTok)) === 200, 'a Developer reaches the question bank (200)');
    const after = logs.join('');
    check(!/ai\.call/.test(after), 'activation alone makes no AI request (no ai.call log line)');
    check(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "GradingEvent" WHERE event='CALL'`)) as any[])[0].n === callsBefore, 'and no grading call event was written');
  } finally {
    // stop the rehearsal server (and only it): whatever listens on the rehearsal port
    try {
      const out = execSync('netstat -ano', { encoding: 'utf8' });
      const pids = new Set(out.split(/\r?\n/).filter((l) => l.includes(`:${PORT} `) && /LISTENING/.test(l)).map((l) => l.trim().split(/\s+/).pop()));
      for (const pid of pids) if (pid && /^\d+$/.test(pid)) execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' });
    } catch { /* already gone */ }
    child.kill(); await sleep(500);
  }
  await prisma.$disconnect();
  finish('Action F activation rehearsal on minova_test');
})().catch((e) => { console.log('FAIL: unexpected error: ' + (e.stack ?? e)); process.exit(1); });
