/**
 * Verifies that the running staging instance is isolated and works. Read-mostly: it signs in as test accounts, reads a few endpoints, sends ONE tutor
 * chat message (which, with no provider key, must be answered gracefully and without any outside request) and inspects the staging log.
 * Run: cd backend && npx tsx staging/verifyStaging.ts
 */
import fs from 'fs';
import path from 'path';
import { PORT, RUN, BACKEND, dbNameOf, guardedPrisma, readCreds, testDb } from './common';

let passed = 0, failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.log(`PASS: ${label}`); } else { failed++; console.log(`FAIL: ${label} ${extra}`); } };
const BASE = `http://127.0.0.1:${PORT}`;
const j = async (method: string, p: string, token?: string, body?: unknown) => {
  const r = await fetch(`${BASE}${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json: any = null; try { json = await r.json(); } catch { /* not json */ }
  return { status: r.status, json };
};
async function main() {
  const creds = readCreds();
  const login = async (email: string) => (await j('POST', '/api/auth/login', undefined, { email, password: creds.password })).json?.token as string | undefined;

  // ---- the process
  check((await j('GET', '/health')).status === 200, 'the staging backend answers /health');
  const home = await fetch(`${BASE}/`); const homeHtml = await home.text();
  check(home.status === 200 && /id="root"/.test(homeHtml), 'GET / serves the REACT app (staging only)');
  const classic = await fetch(`${BASE}/classic`);
  check(classic.status === 200 && !/id="root"/.test(await classic.text()), 'the CLASSIC app is still served at /classic');
  const env = JSON.parse(fs.readFileSync(path.join(RUN, 'staging-env.json'), 'utf8'));
  check(env.port === PORT && PORT !== 4000, `staging uses port ${PORT}, not the production port 4000`);
  check(env.database === 'minova_test', 'the staging process was started against minova_test');

  // ---- the database really is the isolated one, and holds only test accounts
  const prisma = await guardedPrisma();
  const users = await prisma.user.findMany({ select: { email: true } });
  check(users.length > 0 && users.every((u) => u.email.endsWith('@staging.test')), `the database holds only dedicated test accounts (${users.length}, all @staging.test)`);
  await prisma.$disconnect();

  // ---- production configuration is untouched and different
  const { devEnv } = testDb();
  check(dbNameOf(devEnv.DATABASE_URL) !== 'minova_test', 'the production/development .env points at a DIFFERENT database than staging');
  // 2026-11-13: the owner approved React as the main local frontend (FRONTEND_MODE=react in backend/.env). The only allowed values are unset (Classic) or react; Classic stays reachable at /classic either way.
  check(!('FRONTEND_MODE' in devEnv) || devEnv.FRONTEND_MODE === 'react', 'FRONTEND_MODE in backend/.env is unset (Classic) or react (the approved local cutover); nothing else');
  check(!fs.existsSync(path.join(BACKEND, '.env.example')) || !/^FRONTEND_MODE=/m.test(fs.readFileSync(path.join(BACKEND, '.env.example'), 'utf8')), 'FRONTEND_MODE is not set in .env.example either');

  // ---- roles and data isolation
  const android = await login('android.tester@staging.test'), iphone = await login('iphone.tester@staging.test'), dev = await login('dev@staging.test');
  check(!!android && !!iphone && !!dev, 'test accounts can sign in');
  check((await j('POST', '/api/auth/login', undefined, { email: 'android.tester@staging.test', password: 'wrong-password' })).status === 401, 'a wrong password is refused');
  check((await j('GET', '/api/courses', android)).json?.length === 2, 'a student sees the two seeded courses');
  { const st = (await j('GET', '/api/dev/question-bank/coverage?course=DSA', android)).status; check(st === 403 || st === 404, `a STUDENT is refused on the Developer API (HTTP ${st}; the backend hides these endpoints from students)`); }
  check((await j('GET', '/api/dev/question-bank/coverage?course=DSA', dev)).status === 200, 'a DEVELOPER is served on the Developer API');
  const prog = (await j('GET', '/api/progress', iphone)).json as any[];
  check(Array.isArray(prog) && prog.every((p) => (p.topicsAssessed ?? 0) === 0), 'a brand-new test student starts with no progress (nothing auto-enrolled or pre-filled)');

  // ---- Recommended Books: Open Library is the one outside service staging may reach (keyless, not AI)
  {
    const course = (await j('GET', '/api/courses', android)).json[0];
    const topic = ((await j('GET', `/api/courses/${course.id}/topics`, android)).json as { id: string; name: string }[])[0];
    const books = await j('GET', `/api/topics/${topic.id}/books`, android);
    check(books.status === 200, `Recommended Books answer for "${topic.name}" (HTTP ${books.status}): ${books.json?.books?.length ?? 0} book(s) from Open Library${books.json?.unavailable ? ' - Open Library was unreachable from this machine' : ''}`);
  }

  // ---- AI: no provider, no outside host
  const chat = await j('POST', '/api/ai/chat', android, { courseId: (await j('GET', '/api/courses', android)).json[0].id, topic: 'Linked List', mastery: 50, learningPath: ['Linked List'], message: 'Explain a linked list in one sentence.' });
  check(chat.status < 500, `the tutor chat is answered without a provider (HTTP ${chat.status}, no server error)`);
  const log = fs.readFileSync(path.join(RUN, 'server.log'), 'utf8');
  check(!/outbound_blocked/.test(log), 'the server log has NO blocked outside-host attempt (nothing tried to leave this machine)');
  check(!/groq\.com|googleapis\.com|anthropic\.com/i.test(log), 'no real AI provider host appears in the server log');

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
