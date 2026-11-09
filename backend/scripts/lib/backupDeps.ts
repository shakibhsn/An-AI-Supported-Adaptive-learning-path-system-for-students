/**
 * The REAL operations behind backupCore.ts (file system, PostgreSQL via Prisma, pg_dump / pg_restore).
 * Nothing here drops, deletes, truncates, renames or writes to the source database.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import { PrismaClient } from '@prisma/client';
import type { Deps } from './backupCore';
import type { Snapshot } from './backupGuards';

type Tx = Pick<PrismaClient, '$queryRawUnsafe' | '$executeRawUnsafe'>;

export async function readSnapshot(tx: Tx): Promise<Snapshot> {
  const tables = ((await tx.$queryRawUnsafe(`select tablename from pg_tables where schemaname='public' and tablename <> '_prisma_migrations' order by 1`)) as { tablename: string }[]).map((r) => r.tablename);
  const counts: Record<string, number> = {};
  const checksums: Record<string, string> = {};
  for (const t of tables) {
    counts[t] = Number(((await tx.$queryRawUnsafe(`select count(*)::int c from "${t}"`)) as { c: number }[])[0].c);
    // content fingerprint of the table: md5 over the rows' text, in a stable order
    checksums[t] = ((await tx.$queryRawUnsafe(`select md5(coalesce(string_agg(x::text, E'\\n' order by x::text), '')) h from "${t}" x`)) as { h: string }[])[0].h;
  }
  const columns = ((await tx.$queryRawUnsafe(`select table_name||'.'||column_name||':'||data_type||':'||is_nullable||':'||coalesce(column_default,'') c from information_schema.columns where table_schema='public' order by 1`)) as { c: string }[]).map((r) => r.c);
  const indexes = ((await tx.$queryRawUnsafe(`select indexname from pg_indexes where schemaname='public' order by 1`)) as { indexname: string }[]).map((r) => r.indexname);
  const constraints = Number(((await tx.$queryRawUnsafe(`select count(*)::int c from information_schema.table_constraints where table_schema='public'`)) as { c: number }[])[0].c);
  const hasMig = ((await tx.$queryRawUnsafe(`select 1 from pg_tables where schemaname='public' and tablename='_prisma_migrations'`)) as unknown[]).length === 1;
  const migrations = hasMig ? ((await tx.$queryRawUnsafe(`select migration_name from _prisma_migrations order by 1`)) as { migration_name: string }[]).map((r) => r.migration_name) : [];
  return { counts, columns, indexes, constraints, migrations, checksums };
}

export function realDeps(baseUrl: URL, repoBackend: string): Deps {
  const bin = ['C:/Program Files/PostgreSQL/17/bin', 'C:/Program Files/PostgreSQL/16/bin'].find((d) => fs.existsSync(path.join(d, 'pg_dump.exe')));
  if (!bin) throw new Error('REFUSING: pg_dump not found.');
  const conn = ['-h', baseUrl.hostname, '-p', baseUrl.port || '5432', '-U', decodeURIComponent(baseUrl.username)];
  const pgEnv = { ...process.env, PGPASSWORD: decodeURIComponent(baseUrl.password) };
  const client = (db: string) => { const u = new URL(baseUrl.toString()); u.pathname = '/' + db; u.search = ''; return new PrismaClient({ datasources: { db: { url: u.toString() } } }); };
  const withClient = async <T>(db: string, fn: (c: PrismaClient) => Promise<T>) => { const c = client(db); try { return await fn(c); } finally { await c.$disconnect(); } };

  return {
    fileExists: (p) => fs.existsSync(p),
    makeDir: (p) => { fs.mkdirSync(p, { recursive: true }); },
    makeReadOnly: (p) => { fs.chmodSync(p, 0o444); },
    fileSize: (p) => fs.statSync(p).size,
    sha256: (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'),
    writeNew: (p, content) => { fs.writeFileSync(p, content, { flag: 'wx' }); },
    readMigrationSql: (dir) => fs.readFileSync(path.join(repoBackend, dir, 'migration.sql'), 'utf8'),

    async dumpSourceConsistently(sourceDb, file, afterSnapshotExported) {
      return withClient(sourceDb, (c) => c.$transaction(async (tx) => {
        // the database itself rejects any write in this transaction
        await tx.$executeRawUnsafe('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
        const snapId = ((await tx.$queryRawUnsafe('select pg_export_snapshot() s')) as { s: string }[])[0].s;
        const snapshot = await readSnapshot(tx);
        if (afterSnapshotExported) await afterSnapshotExported();
        execFileSync(path.join(bin, 'pg_dump.exe'), [...conn, '-Fc', `--snapshot=${snapId}`, '-f', file, sourceDb], { env: pgEnv });
        return { snapshot };
      }, { timeout: 300000, maxWait: 15000 }));
    },
    tocTableEntries: (file) => execFileSync(path.join(bin, 'pg_restore.exe'), ['-l', file], { encoding: 'utf8' }).split('\n').filter((l) => /TABLE DATA/.test(l)).length,
    listDatabases: () => withClient('postgres', async (c) => ((await c.$queryRawUnsafe('select datname from pg_database')) as { datname: string }[]).map((r) => r.datname)),
    createDatabase: (name) => withClient('postgres', async (c) => { await c.$executeRawUnsafe(`CREATE DATABASE "${name}"`); }),
    restoreInto: async (db, file) => { execFileSync(path.join(bin, 'pg_restore.exe'), [...conn, '-d', db, '--no-owner', file], { env: pgEnv, stdio: ['ignore', 'ignore', 'pipe'] }); },
    currentDatabase: (db) => withClient(db, async (c) => ((await c.$queryRawUnsafe('select current_database() d')) as { d: string }[])[0].d),
    snapshotOf: (db) => withClient(db, (c) => c.$transaction(async (tx) => { await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); return readSnapshot(tx); }, { timeout: 60000 })),
    // used ONLY by the rehearsal, and only ever on the restore-check database name chosen by backupCore
    applyStatements: (db, statements) => withClient(db, async (c) => { for (const s of statements) await c.$executeRawUnsafe(s); }),
  };
}
