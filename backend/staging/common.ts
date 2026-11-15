/**
 * LearnSight isolated STAGING (React frontend review). Shared guards.
 *
 * Staging is a separate backend process on its own port that talks ONLY to the isolated `minova_test` database, holds no AI provider key, can reach no
 * outside host and serves the React build for review. It never reads or changes the production / development configuration: `backend/.env` is only
 * READ (to blank every secret-looking variable in the child process); nothing is written to it.
 *
 * WARNING: every automated browser suite and the Phase 1 regression TRUNCATE `minova_test`. Run `seedStaging.ts` again after any of them.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';

export const BACKEND = path.resolve(__dirname, '..');
export const RUN = path.join(__dirname, 'run');                       // pid, log, credentials, environment report (all local, never committed)
export const PORT = Number(process.env.STAGING_PORT || 4300);
export const dbNameOf = (u?: string) => (u ? new URL(u).pathname.slice(1) : '');

export function ensureRun() { fs.mkdirSync(RUN, { recursive: true }); }

/** The test database URL, refusing anything that is not `minova_test` or that equals the development database. */
export function testDb(): { url: string; devEnv: Record<string, string> } {
  const f = path.join(BACKEND, '.env.test');
  if (!fs.existsSync(f)) throw new Error('backend/.env.test is missing (npx tsx scripts/setupTestDb.ts creates the test database).');
  const t = dotenv.parse(fs.readFileSync(f));
  if (dbNameOf(t.DATABASE_URL) !== 'minova_test') throw new Error(`REFUSING: .env.test targets "${dbNameOf(t.DATABASE_URL)}", not minova_test.`);
  const devFile = path.join(BACKEND, '.env');
  const devEnv = fs.existsSync(devFile) ? dotenv.parse(fs.readFileSync(devFile)) : {};
  if (devEnv.DATABASE_URL && dbNameOf(devEnv.DATABASE_URL) === 'minova_test') throw new Error('REFUSING: the development .env points at minova_test too.');
  return { url: t.DATABASE_URL, devEnv };
}

/** A Prisma client bound to minova_test, verified against the live connection (`current_database()`). */
export async function guardedPrisma() {
  const { url } = testDb();
  process.env.DATABASE_URL = url;                                      // set BEFORE the client is created; dotenv never overrides it
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
  const name = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as { d: string }[])[0].d;
  if (name !== 'minova_test') { await prisma.$disconnect(); throw new Error(`REFUSING: connected to "${name}", not minova_test.`); }
  return prisma;
}

/** The staging JWT secret, created once; it is unrelated to the production secret. */
export function jwtSecret(): string {
  ensureRun();
  const f = path.join(RUN, 'jwt.secret');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'));
  return fs.readFileSync(f, 'utf8').trim();
}

export interface Creds { password: string; accounts: { role: string; name: string; email: string; note: string }[] }
export const credsFile = () => path.join(RUN, 'CREDENTIALS.local.json');
export function readCreds(): Creds { return JSON.parse(fs.readFileSync(credsFile(), 'utf8')) as Creds; }
