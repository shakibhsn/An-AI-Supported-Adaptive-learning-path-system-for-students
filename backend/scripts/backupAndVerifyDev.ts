/**
 * READ-ONLY on the dev database: takes a fresh pg_dump, restores it into a NEW scratch database, and proves the restore is
 * complete by comparing every table's row count. Optionally rehearses the proposed migration on the restored COPY.
 * It never writes to dev. Credentials are read from .env and passed through the environment, never printed.
 *
 *   npx tsx scripts/backupAndVerifyDev.ts [--rehearse-material-language]
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { PrismaClient } from '@prisma/client';

const url = new URL(process.env.DATABASE_URL!);
const devDb = url.pathname.slice(1);
const binMaybe = ['C:/Program Files/PostgreSQL/17/bin', 'C:/Program Files/PostgreSQL/16/bin'].find((d) => fs.existsSync(path.join(d, 'pg_dump.exe')));
if (!binMaybe) throw new Error('pg_dump not found');
const bin: string = binMaybe;
const env = { ...process.env, PGPASSWORD: decodeURIComponent(url.password) };
const conn = ['-h', url.hostname, '-p', url.port || '5432', '-U', decodeURIComponent(url.username)];
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir = 'E:/trimester 12/fydp 2/db-backups';
fs.mkdirSync(outDir, { recursive: true });
const file = path.join(outDir, `${devDb}-${stamp}.dump`);
const scratch = `minova_restore_check_${stamp.slice(0, 10).replace(/-/g, '')}_${stamp.slice(11, 19).replace(/-/g, '')}`;

const urlFor = (db: string) => { const u = new URL(process.env.DATABASE_URL!); u.pathname = '/' + db; u.search = ''; return u.toString(); };
const clientFor = (db: string) => { const p = new PrismaClient({ datasources: { db: { url: urlFor(db) } } }); return { connect: async () => undefined, end: () => p.$disconnect(), query: async (q: string, _p?: unknown) => ({ rows: (q.trim().toUpperCase().startsWith('SELECT') ? await p.$queryRawUnsafe(q) : (await p.$executeRawUnsafe(q), [])) as any[] }) }; };
async function counts(db: string) {
  const c = clientFor(db); await c.connect();
  const t = (await c.query(`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1`)).rows.map((r: any) => r.tablename as string);
  const out: Record<string, number> = {};
  for (const name of t) out[name] = Number((await c.query(`SELECT count(*) FROM "${name}"`)).rows[0].count);
  const cols = (await c.query(`SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema='public' ORDER BY 1,2`)).rows;
  await c.end();
  return { counts: out, cols: JSON.stringify(cols) };
}

async function main() {
  console.log(`Source: ${devDb} (read-only). Backup file: ${file}`);
  execFileSync(path.join(bin, 'pg_dump.exe'), [...conn, '-Fc', '-f', file, devDb], { env });
  const size = fs.statSync(file).size;
  console.log(`Backup written: ${(size / 1024).toFixed(0)} kB`);

  const admin = clientFor('postgres'); await admin.connect();
  await admin.query(`CREATE DATABASE "${scratch}"`); await admin.end();
  console.log(`Scratch database created: ${scratch}`);
  execFileSync(path.join(bin, 'pg_restore.exe'), [...conn, '-d', scratch, '--no-owner', file], { env, stdio: ['ignore', 'ignore', 'pipe'] });

  const dev = await counts(devDb);
  const restored = await counts(scratch);
  const tables = Object.keys(dev.counts);
  const diffs = tables.filter((t) => dev.counts[t] !== restored.counts[t]);
  const total = tables.reduce((a, t) => a + dev.counts[t], 0);
  console.log(`Tables: ${tables.length}; total rows in dev: ${total}; tables whose restored count differs: ${diffs.length}${diffs.length ? ' -> ' + diffs.join(', ') : ''}`);
  console.log(`Column definitions identical dev vs restored: ${dev.cols === restored.cols}`);
  for (const t of ['User', 'TopicMastery', 'AssessmentAttempt', 'PracticeQuestion', 'LearningMaterial', 'MaterialCompletion']) console.log(`  ${t.padEnd(20)} dev ${String(dev.counts[t]).padStart(6)}  restored ${String(restored.counts[t]).padStart(6)}`);
  const ok = diffs.length === 0 && dev.cols === restored.cols;
  console.log(ok ? 'RESTORE CHECK: PASS' : 'RESTORE CHECK: FAIL');

  if (ok && process.argv.includes('--rehearse-material-language')) {
    const sql = fs.readFileSync(path.join(__dirname, '../prisma/migrations/20261106090000_material_language/migration.sql'), 'utf8');
    const c = clientFor(scratch); await c.connect();
    await c.query(sql);
    const after = await counts(scratch);
    const added = JSON.parse(after.cols).filter((x: { table_name: string; column_name: string }) => !JSON.parse(dev.cols).some((y: { table_name: string; column_name: string }) => y.table_name === x.table_name && y.column_name === x.column_name));
    const sameRows = Object.keys(dev.counts).every((t) => dev.counts[t] === after.counts[t]);
    const nulls = Number((await c.query(`SELECT count(*) FROM "LearningMaterial" WHERE language IS NOT NULL`)).rows[0].count);
    await c.end();
    console.log(`Migration rehearsal on the restored COPY: added columns = ${JSON.stringify(added)}; all row counts unchanged = ${sameRows}; rows with a language = ${nulls}`);
  }
  console.log(`Scratch database kept for inspection: ${scratch} (drop it when you no longer need it)`);
}
main().catch((e) => { console.error('FAILED:', e instanceof Error ? e.message.replace(/postgres(ql)?:\/\/[^\s]+/g, '[url]') : e); process.exit(1); });
