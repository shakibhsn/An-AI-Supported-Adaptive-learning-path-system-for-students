/**
 * Session revocation (migration 20261114120000_token_revocation), real app + isolated `minova_test`:
 *  - BEFORE the migration: behaviour unchanged (logout reports revoked:false, tokens keep working)
 *  - AFTER: a token issued before the migration works until logout; logout revokes that user's older tokens (all devices); a new login works; other users untouched
 *  - the migration is additive and re-runnable, and the rollback script restores the previous behaviour without touching users
 *
 * Run: npm run test:token-revocation
 */
import './integration/testEnv';
import fs from 'fs';
import path from 'path';
import http from 'http';
import type { AddressInfo } from 'net';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken, hashPassword } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const R = require('../src/services/tokenRevocation.service') as typeof import('../src/services/tokenRevocation.service');

let passed = 0; let failed = 0;
const say = (s: string) => process.stdout.write(s + '\n');
function check(c: boolean, label: string, extra = '') { if (c) { passed++; say('PASS: ' + label); } else { failed++; say('FAIL: ' + label + ' ' + extra); } }
console.log = () => undefined; console.error = () => undefined;
let base = '';
async function api(method: string, p: string, token: string | null, body?: unknown) {
  const res = await fetch(`${base}${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json };
}
const sql = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

async function main() {
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  if (current_database !== 'minova_test') throw new Error(`REFUSING: "${current_database}" is not minova_test`);
  const tables = (await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'AuditLog')`)) as { tablename: string }[];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  await prisma.$executeRawUnsafe(sql('prisma/proposed/v2/token_revocation_rollback.sql'));       // start from "migration not applied"
  R.resetTokenRevocationCacheForTests();
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const pw = 'Passw0rd!x'; const hash = await hashPassword(pw);
  const mk = (n: string) => prisma.user.create({ data: { name: n, studentId: `TR-${n}`, email: `${n}@uiu.ac.bd`, passwordHash: hash } });
  const alice = await mk('alice'); const bob = await mk('bob');
  const oldTok = signToken({ userId: alice.id, email: alice.email });            // a token from before the feature (no "tv" claim)
  const bobTok = signToken({ userId: bob.id, email: bob.email });

  // ---- before the migration
  check((await api('GET', '/api/auth/me', oldTok)).status === 200, 'before the migration: a normal token works');
  const lo0 = await api('POST', '/api/auth/logout', oldTok);
  check(lo0.status === 200 && lo0.json.revoked === false && (await api('GET', '/api/auth/me', oldTok)).status === 200, 'before the migration: logout succeeds but revokes nothing (previous behaviour, no error)');

  // ---- apply the migration (additive, idempotent)
  await prisma.$executeRawUnsafe(sql('prisma/migrations/20261114120000_token_revocation/migration.sql'));
  await prisma.$executeRawUnsafe(sql('prisma/migrations/20261114120000_token_revocation/migration.sql'));
  R.resetTokenRevocationCacheForTests();
  check((await prisma.user.count()) === 2, 'the migration changed no user rows (and can be run twice)');
  check((await api('GET', '/api/auth/me', oldTok)).status === 200 && (await api('GET', '/api/auth/me', bobTok)).status === 200, 'after the migration: tokens issued before it still work (version 0)');

  const login1 = await api('POST', '/api/auth/login', null, { email: alice.email, password: pw });
  const tokA1 = login1.json.token as string;
  check(login1.status === 200 && (await api('GET', '/api/auth/me', tokA1)).status === 200, 'a fresh login works');

  const lo = await api('POST', '/api/auth/logout', tokA1);
  check(lo.status === 200 && lo.json.revoked === true, 'logout now reports the session as revoked');
  check((await api('GET', '/api/auth/me', tokA1)).status === 401, 'the logged-out token no longer works');
  check((await api('GET', '/api/auth/me', oldTok)).status === 401, 'every older token of that user (other devices, pre-migration) is revoked too');
  check((await api('GET', '/api/auth/me', bobTok)).status === 200, "another user's token is untouched");
  check((await api('GET', '/api/topics/x/assessment/state', tokA1)).status === 401 && (await api('POST', '/api/activity/start', tokA1, { courseId: 'x', activityType: 'READING' })).status === 401, 'a revoked token is refused on every protected route');

  const login2 = await api('POST', '/api/auth/login', null, { email: alice.email, password: pw });
  check(login2.status === 200 && (await api('GET', '/api/auth/me', login2.json.token)).status === 200 && (await api('GET', '/api/auth/me', tokA1)).status === 401, 'logging in again gives a working session; the old token stays revoked');
  const reg = await api('POST', '/api/auth/register', null, { name: 'Carol Test', studentId: '011231001', universityEmail: 'carol@bscse.uiu.ac.bd', password: pw, confirmPassword: pw });
  check(reg.status === 201 && (await api('GET', '/api/auth/me', reg.json.token)).status === 200, 'a newly registered student gets a working session');
  check((await api('POST', '/api/auth/logout', null)).status === 401, 'logout without a token is refused as before (401)');

  // ---- rollback restores the previous behaviour; no users lost
  await prisma.$executeRawUnsafe(sql('prisma/proposed/v2/token_revocation_rollback.sql'));
  R.resetTokenRevocationCacheForTests();
  check((await api('GET', '/api/auth/me', oldTok)).status === 200 && (await prisma.user.count()) === 3, 'rollback: the table is gone, tokens are no longer checked, all users intact');

  await prisma.$executeRawUnsafe(sql('prisma/migrations/20261114120000_token_revocation/migration.sql'));   // leave the test database migrated (it is a scratch database)
  say(`\n${passed} passed, ${failed} failed (session revocation)`);
  await new Promise<void>((r) => server.close(() => r()));
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}
main().catch(async (e) => { say(`FAIL (crash): ${e instanceof Error ? e.stack : e}`); await prisma.$disconnect().catch(() => undefined); process.exit(1); });
