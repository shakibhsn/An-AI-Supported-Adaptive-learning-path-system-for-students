/**
 * Test harness for the v2 (Option B) services: a throwaway IN-MEMORY PostgreSQL (PGlite) with the repository's existing migrations plus the
 * PROPOSED v2 migrations applied. No server, no real database, no network. Needs PGLITE_DIR (a folder with node_modules/@electric-sql/pglite);
 * without it the DB-backed tests report SKIPPED loudly (they never silently pass).
 */
import fs from 'fs';
import path from 'path';
import type { SqlClient } from '../../src/services/v2/sql';

export class Skip extends Error {}
const root = path.join(__dirname, '../../prisma');

let passed = 0, failed = 0;
export function check(c: boolean, label: string, extra = ''): void { if (c) { passed++; console.log('PASS: ' + label); } else { failed++; console.log('FAIL: ' + label + (extra ? '  ' + extra : '')); } }
export async function rejects(p: Promise<unknown>, re: RegExp, label: string): Promise<void> {
  try { await p; check(false, label, 'expected a failure but it succeeded'); } catch (e: any) { check(re.test(`${e.code ?? ''} ${e.message}`), label, `got: ${e.code ?? ''} ${e.message}`); }
}
export function finish(name: string): never { console.log(`\n${passed} passed, ${failed} failed (${name})`); process.exit(failed ? 1 : 0); }
export function skipAll(name: string, why: string): never { console.log(`SKIPPED (${name}): ${why}`); process.exit(0); }

export interface TestDb { sql: SqlClient; raw: any }

function adapt(c: any): SqlClient {
  return {
    query: async (sql, params = []) => (await c.query(sql, params as any[])).rows as any[],
    transaction: async (fn) => (typeof c.transaction === 'function' ? c.transaction(async (tx: any) => fn(adapt(tx))) : fn(adapt(c))),
  };
}

export async function makeDb(): Promise<TestDb> {
  const dir = process.env.PGLITE_DIR;
  if (!dir) throw new Skip('PGLITE_DIR is not set (in-memory PostgreSQL not available)');
  let PGlite: any;
  try { PGlite = require(path.join(dir, 'node_modules', '@electric-sql', 'pglite')).PGlite; } catch { throw new Skip('PGlite not found under PGLITE_DIR'); }
  const raw = new PGlite();
  const v2 = path.join(root, 'proposed', 'v2', 'migrations');
  // the v2 folders are registered in migrations/ now; they are applied explicitly below, so leave them out of the "existing" list
  const existing = fs.readdirSync(path.join(root, 'migrations')).filter((d) => /^\d+_/.test(d) && !fs.existsSync(path.join(v2, d))).sort();
  for (const m of existing) await raw.exec(fs.readFileSync(path.join(root, 'migrations', m, 'migration.sql'), 'utf8'));
  for (const m of fs.readdirSync(v2).sort()) await raw.exec(fs.readFileSync(path.join(v2, m, 'migration.sql'), 'utf8'));
  await raw.exec(`INSERT INTO "Course"(id,code,name) VALUES ('c1','DSA','Data Structures'),('c2','OS','Operating Systems');
    INSERT INTO "Topic"(id,"courseId",name) VALUES ('t1','c1','Graphs'),('t2','c1','Hashing'),('t3','c1','Trees'),('t4','c2','Processes');
    INSERT INTO "User"(id,name,"studentId",email,"passwordHash","updatedAt") VALUES ('u1','Stu One','S1','s1@x.test','h',now()),('u2','Stu Two','S2','s2@x.test','h',now()),('u3','Stu Three','S3','s3@x.test','h',now());`);
  return { sql: adapt(raw), raw };
}

export async function withDb(name: string, body: (db: TestDb) => Promise<void>): Promise<never> {
  let db: TestDb;
  try { db = await makeDb(); } catch (e) { if (e instanceof Skip) skipAll(name, e.message); throw e; }
  try { await body(db); } catch (e: any) { failed++; console.log('FAIL: unexpected error: ' + (e.stack ?? e.message)); }
  return finish(name);
}

export const rubric5 = (n = 3) => {
  const marks = [2, 2, 1, 1, 1].slice(0, n); const sum = marks.reduce((a, b) => a + b, 0);
  return { rubric: marks.map((m, i) => ({ id: 'c' + (i + 1), text: 'Criterion number ' + (i + 1) + ' text', marks: m, keywords: ['alpha' + (i + 1), 'beta' + (i + 1)], minKeywords: 1 })), sum };
};
