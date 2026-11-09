/**
 * Applies prisma/proposed/v2/corrections/001_course_attempt_warning_states.sql to the isolated `minova_test` database ONLY (owner-approved).
 * Guards: .env.test must name minova_test and differ from the dev .env database. Pre-checks, then post-checks; stops on anything unexpected.
 * Credentials are never printed. Usage: node scripts/applyV2Correction.cjs
 */
const fs = require('fs'), path = require('path'), cp = require('child_process');
const backend = path.join(__dirname, '..');
const { PrismaClient } = require(path.join(backend, 'node_modules', '@prisma', 'client'));
const dotenv = (f) => Object.fromEntries(fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '').trim()]));
const dbOf = (u) => new URL(u).pathname.slice(1);
const testUrl = dotenv(path.join(backend, '.env.test')).DATABASE_URL;
const devUrl = fs.existsSync(path.join(backend, '.env')) ? dotenv(path.join(backend, '.env')).DATABASE_URL : '';
if (dbOf(testUrl) !== 'minova_test') { console.error('ABORT: .env.test does not name minova_test'); process.exit(2); }
if (devUrl && dbOf(devUrl) === dbOf(testUrl)) { console.error('ABORT: dev and test databases are the same'); process.exit(2); }
const prisma = new PrismaClient({ datasources: { db: { url: testUrl } } });
const q = (sql) => prisma.$transaction(async (tx) => { await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); return tx.$queryRawUnsafe(sql); });
const stop = (m) => { console.error('STOP: ' + m); process.exitCode = 1; throw new Error(m); };
const OLD = ['NONE', 'SHOWN', 'CONFIRMED', 'DISMISSED'], NEW = ['NONE', 'PENDING', 'ACCEPTED', 'DECLINED'];
const defOf = async () => (await q(`SELECT pg_get_constraintdef(oid) d FROM pg_constraint WHERE conname='CEA_warning_chk' AND conrelid='"CourseExamAttempt"'::regclass`))[0]?.d || '';
const has = (d, set) => set.every((s) => d.includes("'" + s + "'"));

(async () => {
  console.log('target:', dbOf(testUrl), 'on', new URL(testUrl).hostname + ':' + (new URL(testUrl).port || 5432));
  if ((await q('select current_database() d'))[0].d !== 'minova_test') stop('connected database is not minova_test');
  const before = await defOf(); console.log('constraint before:', before);
  if (!has(before, OLD) || before.includes("'PENDING'")) stop('the constraint is not in the expected original state');
  const used = (await q(`SELECT DISTINCT "warningState" w FROM "CourseExamAttempt"`)).map((r) => r.w);
  console.log('warning states currently stored:', JSON.stringify(used));
  if (used.some((w) => w !== 'NONE')) stop('rows use a state other than NONE');
  const tables = (await q(`select tablename from pg_tables where schemaname='public' order by 1`)).map((r) => r.tablename);
  const snap = async () => { const o = {}; for (const t of tables) o[t] = (await q(`select count(*)::int c, md5(coalesce(string_agg(x::text, E'\\n' order by x::text), '')) h from "${t}" x`))[0]; return JSON.stringify(o); };
  const idx0 = (await q(`select indexname||':'||indexdef i from pg_indexes where schemaname='public' order by 1`)).map((r) => r.i).join('|');
  const other0 = (await q(`select conrelid::regclass::text||'.'||conname||':'||pg_get_constraintdef(oid) c from pg_constraint where connamespace='public'::regnamespace and conname <> 'CEA_warning_chk' order by 1`)).map((r) => r.c).join('|');
  const rows0 = await snap();
  console.log('applying the correction...');
  try { cp.execSync(`npx prisma db execute --file "${path.join(backend, 'prisma', 'proposed', 'v2', 'corrections', '001_course_attempt_warning_states.sql')}" --schema prisma/schema.prisma`, { cwd: backend, env: { ...process.env, DATABASE_URL: testUrl }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { console.error(String(e.stderr || e.message).slice(0, 400)); console.log('constraint after failure:', await defOf()); stop('the statement failed (it runs in one transaction, so nothing changed)'); }
  const after = await defOf(); console.log('constraint after: ', after);
  if (!has(after, NEW) || after.includes("'SHOWN'")) stop('the constraint did not change as expected');
  if ((await snap()) !== rows0) stop('table data changed');
  const idx1 = (await q(`select indexname||':'||indexdef i from pg_indexes where schemaname='public' order by 1`)).map((r) => r.i).join('|');
  const other1 = (await q(`select conrelid::regclass::text||'.'||conname||':'||pg_get_constraintdef(oid) c from pg_constraint where connamespace='public'::regnamespace and conname <> 'CEA_warning_chk' order by 1`)).map((r) => r.c).join('|');
  if (idx0 !== idx1) stop('an index changed'); if (other0 !== other1) stop('another constraint changed');
  console.log(`OK: only CEA_warning_chk changed; all ${tables.length} tables have identical row counts and checksums; all other constraints and indexes are identical.`);
})().catch((e) => { console.error(e.message); process.exitCode = process.exitCode || 1; }).finally(() => prisma.$disconnect());
