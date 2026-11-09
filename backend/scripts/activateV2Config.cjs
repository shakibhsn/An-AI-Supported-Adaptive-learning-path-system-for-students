/**
 * Prepares / applies the Action F server configuration (v2 flag + grading budgets) in backend/.env. *** NOT APPROVED TO RUN WITH --apply. ***
 *   node scripts/activateV2Config.cjs                          DRY RUN (default): read-only pre-activation checks + the exact change; writes nothing
 *   node scripts/activateV2Config.cjs --apply --approved-activation   backs up .env OUTSIDE the repo, then sets exactly the variables below
 *   node scripts/activateV2Config.cjs --restore="<backup file>" --approved-activation   puts the backed-up .env back (rollback)
 * It never prints any .env content other than the variable names and the non-secret numbers listed here, never reads or prints the Groq key, never
 * restarts anything (a restart is a separate, explicitly approved step), and refuses to run if a protected variable is set.
 */
const fs = require('fs'), path = require('path');
const { PrismaClient } = require(path.join(__dirname, '..', 'node_modules', '@prisma', 'client'));
const backend = path.join(__dirname, '..');
const envFile = path.join(backend, '.env');
const BACKUPS = path.join(backend, '..', '..', 'env-backups');
const arg = (n) => (process.argv.find((a) => a.startsWith(`--${n}=`)) || '').slice(n.length + 3);
const has = (n) => process.argv.includes(`--${n}`);

// Verified Groq limits for openai/gpt-oss-120b: RPM 30, RPD 1000, TPM 8000, TPD 200000. Grading gets 50% (the same key is shared by other features).
const CHANGES = {
  COURSE_EXAM_V2_ENABLED: 'true',
  GRADING_RPM_BUDGET: '15',
  GRADING_TPM_BUDGET: '4000',
  GRADING_DAILY_REQUEST_BUDGET: '500',
  GRADING_DAILY_TOKEN_BUDGET: '100000',
  GRADING_WORKER_CONCURRENCY: '2',
};
const MUST_STAY_UNSET = ['VERIFIER_EXCEPTION_ENABLED', 'DEV_TOOLS_ENABLED', 'STAFF_SIGNUP_EMAILS'];

const lines = () => fs.readFileSync(envFile, 'utf8').split(/\r?\n/);
const keyOf = (l) => { const m = /^\s*([A-Z0-9_]+)\s*=/.exec(l); return m ? m[1] : null; };

(async () => {
  if (has('restore') || arg('restore')) {
    const f = arg('restore');
    if (!has('approved-activation')) { console.error('REFUSING: --restore needs --approved-activation'); process.exit(2); }
    if (!f || !fs.existsSync(f) || path.dirname(path.resolve(f)) !== path.resolve(BACKUPS)) { console.error('REFUSING: --restore must name a file inside the env-backups folder'); process.exit(2); }
    fs.copyFileSync(f, envFile); console.log('restored .env from ' + path.basename(f) + ' (restart the backend to apply)'); return;
  }
  const apply = has('apply');
  if (apply && !has('approved-activation')) { console.error('REFUSING: --apply needs --approved-activation (the owner\'s explicit approval)'); process.exit(2); }
  if (!fs.existsSync(envFile)) { console.error('REFUSING: backend/.env not found'); process.exit(2); }

  const L = lines(); const present = new Map(); L.forEach((l) => { const k = keyOf(l); if (k) present.set(k, l); });
  const bad = MUST_STAY_UNSET.filter((k) => present.has(k) && /=\s*\S/.test(present.get(k)));
  if (bad.length) { console.error('REFUSING: these must stay unset but are set: ' + bad.join(', ')); process.exit(2); }

  // ---- read-only pre-activation checks (database taken from .env; credentials never printed)
  const prisma = new PrismaClient(); const q = (s) => prisma.$queryRawUnsafe(s);
  const db = (await q('select current_database() d'))[0].d;
  const tables = (await q(`select count(*)::int n from pg_tables where schemaname='public' and tablename in ('ExamQuestion','ExamQuestionVersion','ExamQuestionVerification','VerificationException','AuditLog','CourseExamConfig','CourseExamTopic','CourseExamAttempt','CourseExamAttemptQuestion','CourseExamResult','AnswerGradingJob','GradingEvent','TestingOverride','TestingOverrideQuestion','TestingExamAttempt','TestingExamAttemptQuestion','TestingAssessmentAttempt')`))[0].n;
  const roles = await q(`select u.email, r.role from "UserRole" r join "User" u on u.id=r."userId"`);
  const mig = (await q(`select count(*)::int n from _prisma_migrations where finished_at is not null`))[0].n;
  const act = (await q(`select (select count(*)::int from "AssessmentAttempt" where "createdAt" > now() at time zone 'utc' - interval '15 minutes') attempts15m, (select count(*)::int from "AssessmentAttempt" where status='in_progress') open_attempts, (select count(*)::int from "LearningActivity" where "createdAt" > now() at time zone 'utc' - interval '15 minutes') activity15m, (select count(*)::int from "LearningActivity" where "createdAt" > now() at time zone 'utc' - interval '60 minutes') activity60m`))[0];
  await prisma.$disconnect();
  console.log(`database: ${db}; v2 tables present: ${tables}/17; finished migrations: ${mig}; role holders: ${JSON.stringify(roles)}`);
  console.log(`recent activity (read-only): new assessment attempts in 15 min = ${act.attempts15m}; attempts in progress now = ${act.open_attempts}; learning activity rows 15 min = ${act.activity15m}, 60 min = ${act.activity60m}`);
  if (tables !== 17) { console.error('STOP: the 17 v2 tables are not all present'); process.exit(2); }
  if (!roles.some((r) => r.role === 'DEVELOPER')) { console.error('STOP: no DEVELOPER account exists'); process.exit(2); }
  console.log('\nplanned .env changes (names and values; nothing else is read out):');
  for (const [k, v] of Object.entries(CHANGES)) console.log(`  ${k}=${v}   (${present.has(k) ? 'currently set -> will be replaced' : 'currently absent -> will be added'})`);
  console.log('left untouched / must stay unset: ' + MUST_STAY_UNSET.join(', ') + ' (all currently unset)');
  console.log('not touched: XAI_API_KEY, XAI_BASE_URL, XAI_MODEL, LLM_PROVIDER, database settings, secrets');
  if (!apply) { console.log('\nDRY RUN: nothing was written. A backend restart is required afterwards (separate approval).'); return; }

  fs.mkdirSync(BACKUPS, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = path.join(BACKUPS, `env__${stamp}.bak`);
  if (fs.existsSync(backup)) { console.error('REFUSING: backup file already exists'); process.exit(2); }
  fs.copyFileSync(envFile, backup, fs.constants.COPYFILE_EXCL); fs.chmodSync(backup, 0o400);
  const seen = new Set(); const out = L.map((l) => { const k = keyOf(l); if (k && k in CHANGES) { seen.add(k); return `${k}=${CHANGES[k]}`; } return l; });
  while (out.length && out[out.length - 1] === '') out.pop();
  out.push('', '# Course exam v2 / grading budgets (Action F). Groq limits for openai/gpt-oss-120b: RPM 30, RPD 1000, TPM 8000, TPD 200000; grading gets 50% (key shared).');
  for (const [k, v] of Object.entries(CHANGES)) if (!seen.has(k)) out.push(`${k}=${v}`);
  fs.writeFileSync(envFile, out.join('\n') + '\n');
  console.log(`\nAPPLIED. Backup of the previous .env: ${backup}\nRestart the backend to activate. Rollback: node scripts/activateV2Config.cjs --restore="${backup}" --approved-activation, then restart.`);
})().catch((e) => { console.error(String(e.message).replace(/postgres(ql)?:\/\/\S+/g, '[url]')); process.exit(1); });
