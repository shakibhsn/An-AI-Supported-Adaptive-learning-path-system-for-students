/**
 * Verifies login / logout / existing users / token revocation against a RESTORED COPY of the live database (minova_restore_check_*), never the live one.
 * It derives the copy's URL from backend/.env by swapping the database name (nothing is printed), refuses any other database name, and changes only the copy
 * (it sets a known password on ONE existing user of the copy so a real login can be exercised).
 *   npx tsx scripts/verifyRevocationOnCopy.ts <minova_restore_check_YYYYMMDD_HHMMSS>
 */
import fs from 'fs';
import path from 'path';
import http from 'http';
import dotenv from 'dotenv';
import type { AddressInfo } from 'net';

const copy = process.argv[2] || '';
if (!/^minova_restore_check_\d{8}_\d{6}$/.test(copy)) throw new Error('REFUSING: pass the restore-check database name (minova_restore_check_YYYYMMDD_HHMMSS)');
const env = dotenv.parse(fs.readFileSync(path.join(__dirname, '..', '.env')));
const url = new URL(env.DATABASE_URL); url.pathname = '/' + copy;
process.env.DATABASE_URL = url.toString(); process.env.JWT_SECRET = env.JWT_SECRET; process.env.NODE_ENV = 'test'; process.env.LOG_IN_TESTS = 'false';
process.env.FRONTEND_MODE = ''; process.env.SERVE_FRONTEND = 'false';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken, hashPassword } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');

let passed = 0; let failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.log('PASS: ' + label); } else { failed++; console.log('FAIL: ' + label + ' ' + extra); } };
let base = '';
async function api(method: string, p: string, token: string | null, body?: unknown) {
  const res = await fetch(`${base}${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json: any = null; try { json = await res.json(); } catch { /* */ }
  return { status: res.status, json };
}

(async () => {
  const db = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as { d: string }[])[0].d;
  if (db !== copy) throw new Error('REFUSING: connected to an unexpected database');
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const usersBefore = await prisma.user.count();
  const tbl = ((await prisma.$queryRawUnsafe(`SELECT to_regclass('public."UserTokenVersion"') IS NOT NULL ok`)) as { ok: boolean }[])[0].ok;
  check(tbl, 'the restored copy has the UserTokenVersion table (migration rehearsal)');
  const [u1, u2] = await prisma.user.findMany({ take: 2, orderBy: { createdAt: 'asc' } });
  check(!!u1 && !!u2 && usersBefore >= 2, `the copy holds ${usersBefore} existing users`);

  // existing users: a token issued BEFORE the migration (no "tv" claim) still works
  const oldTok = signToken({ userId: u1.id, email: u1.email });
  const otherTok = signToken({ userId: u2.id, email: u2.email });
  check((await api('GET', '/api/auth/me', oldTok)).status === 200, 'existing user: a token issued before the migration still works');

  // a real login on the copy (set a known password on this one copy user)
  const pw = 'Passw0rd!x-copy'; await prisma.user.update({ where: { id: u1.id }, data: { passwordHash: await hashPassword(pw) } });
  const login = await api('POST', '/api/auth/login', null, { email: u1.email, password: pw });
  check(login.status === 200 && !!login.json?.token, 'login with the correct password works');
  check((await api('POST', '/api/auth/login', null, { email: u1.email, password: 'wrong-password' })).status === 401, 'login with a wrong password is refused (401)');
  const tok = login.json.token as string;
  check((await api('GET', '/api/auth/me', tok)).status === 200, 'the new session works');

  // logout revokes
  const lo = await api('POST', '/api/auth/logout', tok);
  check(lo.status === 200 && lo.json?.revoked === true, 'logout reports the session as revoked');
  check((await api('GET', '/api/auth/me', tok)).status === 401, 'the logged-out token is refused (401)');
  check((await api('GET', '/api/auth/me', oldTok)).status === 401, 'an older token of the same user (other device / pre-migration) is refused too');
  check((await api('GET', '/api/auth/me', otherTok)).status === 200, "another existing user's token is untouched");
  const relog = await api('POST', '/api/auth/login', null, { email: u1.email, password: pw });
  check(relog.status === 200 && (await api('GET', '/api/auth/me', relog.json.token)).status === 200 && (await api('GET', '/api/auth/me', tok)).status === 401, 'logging in again gives a working session; the revoked one stays revoked');

  const usersAfter = await prisma.user.count();
  check(usersAfter === usersBefore, 'no user was added or removed');
  console.log(`\n${passed} passed, ${failed} failed (revocation verified on the restored copy ${copy})`);
  await new Promise<void>((r) => server.close(() => r())); await prisma.$disconnect();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('FAIL (crash):', String(e instanceof Error ? e.message : e).split('\n')[0]); process.exit(1); });
