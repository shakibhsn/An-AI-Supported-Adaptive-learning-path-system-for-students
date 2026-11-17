/**
 * Sign-up policy: students need a Student ID (unchanged); an approved staff email may omit it; sign-up can never grant a role.
 * Pure rules + the real HTTP route on `minova_test`. Run: npx tsx tests/registration.test.ts
 */
import './integration/testEnv';
process.env.COURSE_EXAM_V2_ENABLED = 'true';   // so the Developer routes exist and the 404 for a role-less account is meaningful
process.env.STAFF_SIGNUP_EMAILS = 'DevTest@uiu.ac.bd, other.staff@uiu.ac.bd';
import http from 'http';
import type { AddressInfo } from 'net';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../src/prisma') as typeof import('../src/prisma');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { app } = require('../src/app') as typeof import('../src/app');
import { planRegistration, staffSignupEmails } from '../src/utils/registration';

let passed = 0, failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.log('PASS: ' + label); } else { failed++; console.log('FAIL: ' + label + (extra ? '  ' + extra : '')); } };
const base = { name: 'Some One', universityEmail: 'x@uiu.ac.bd', password: 'longenough1', confirmPassword: 'longenough1' };
const env = { STAFF_SIGNUP_EMAILS: 'DevTest@uiu.ac.bd, other.staff@uiu.ac.bd' };

(async () => {
  // ---------------------------------------------------------------- pure policy
  check(staffSignupEmails({}).length === 0 && staffSignupEmails(env).join() === 'devtest@uiu.ac.bd,other.staff@uiu.ac.bd', 'the staff list is empty by default and is case-insensitive');
  const p1 = planRegistration({ ...base, studentId: '223210' }, {});
  check(p1.ok && p1.studentId === '223210', 'a student with a Student ID registers as before');
  check(!planRegistration({ ...base }, {}).ok && (planRegistration({ ...base }, {}) as any).error === 'All fields are required.', 'a student without a Student ID is refused with the existing message');
  check(!planRegistration({ ...base, studentId: '   ' }, {}).ok, 'a blank Student ID is refused for a student');
  check(!planRegistration({ ...base, studentId: 12345 }, {}).ok, 'a non-text Student ID is refused');
  const staff = planRegistration({ ...base, universityEmail: 'devtest@uiu.ac.bd' }, env);
  check(staff.ok && staff.studentId === null, 'an approved staff email may omit the Student ID, and none is invented (null)');
  check(planRegistration({ ...base, universityEmail: 'DEVTEST@UIU.AC.BD' }, env).ok, 'the staff match ignores letter case');
  const staffWithId = planRegistration({ ...base, universityEmail: 'devtest@uiu.ac.bd', studentId: 'T-9' }, env);
  check(staffWithId.ok && staffWithId.studentId === 'T-9', 'a staff email that does give a Student ID keeps it');
  check(!planRegistration({ ...base, universityEmail: 'stranger@uiu.ac.bd' }, env).ok, 'an email NOT on the list still needs a Student ID');
  check(!planRegistration({ ...base, universityEmail: 'devtest@uiu.ac.bd', password: 'short', confirmPassword: 'short' }, env).ok, 'staff sign-up keeps the password length rule');
  check(!planRegistration({ ...base, universityEmail: 'devtest@uiu.ac.bd', confirmPassword: 'different1' }, env).ok, 'staff sign-up keeps the password confirmation rule');
  check(!planRegistration({ ...base, universityEmail: 'devtest@gmail.com' }, { STAFF_SIGNUP_EMAILS: 'devtest@gmail.com' }).ok, 'staff sign-up still requires a university email address');
  check(!planRegistration(null, env).ok && !planRegistration('x', env).ok, 'a missing or malformed body is refused');
  check(!('role' in (planRegistration({ ...base, studentId: '1', role: 'DEVELOPER' }, {}) as any)), 'the plan has no role field at all');

  // ---------------------------------------------------------------- real route on minova_test
  const dbName = ((await prisma.$queryRawUnsafe('SELECT current_database() d')) as any[])[0].d;
  check(dbName === 'minova_test', 'connected to minova_test'); if (dbName !== 'minova_test') process.exit(2);
  const server = http.createServer(app); await new Promise<void>((r) => server.listen(0, r));
  const base0 = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/auth/register`;
  const post = async (body: unknown) => { const r = await fetch(base0, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => null) as any }; };
  const tag = Date.now().toString(36);
  const roleCount = async (email: string) => Number(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "UserRole" r JOIN "User" u ON u.id=r."userId" WHERE u.email=$1`, email)) as any[])[0].n);

  const s1 = await post({ ...base, universityEmail: `stu-${tag}@uiu.ac.bd`, studentId: `R${tag}` });
  check(s1.status === 201 && s1.json.user.studentId === `R${tag}` && !!s1.json.token, 'HTTP: a student registers with a Student ID (201)');
  check((await roleCount(`stu-${tag}@uiu.ac.bd`)) === 0, 'HTTP: the new student has no role row');
  check((await post({ ...base, universityEmail: `noid-${tag}@uiu.ac.bd` })).status === 400, 'HTTP: a student without a Student ID is refused (400)');
  const dup = await post({ ...base, universityEmail: `stu-${tag}@uiu.ac.bd`, studentId: `R2${tag}` });
  check(dup.status === 409, 'HTTP: a duplicate email is still refused (409)');
  const dup2 = await post({ ...base, universityEmail: `stu2-${tag}@uiu.ac.bd`, studentId: `R${tag}` });
  check(dup2.status === 409, 'HTTP: a duplicate Student ID is still refused (409)');
  const sneaky = await post({ ...base, universityEmail: `sneaky-${tag}@uiu.ac.bd`, studentId: `Q${tag}`, role: 'DEVELOPER', userRole: 'ADMIN', isDeveloper: true });
  // Current rule (auth.controller.register): a sign-up that asks for a DEVELOPER / ADMIN role is REFUSED with 409 and a clear message - it is no longer silently turned into a student account.
  const sneakyUser = await prisma.user.findUnique({ where: { email: `sneaky-${tag}@uiu.ac.bd` } });
  check(sneaky.status === 409 && sneaky.json.code === 'PRIVILEGED_ACCOUNT_EXISTS' && sneakyUser === null && !sneaky.json.token, 'HTTP: a sign-up asking for a Developer/Admin role is refused (409): no account, no token, no role');
  // a harmless extra field (isDeveloper / userRole without a privileged `role`) still cannot grant anything
  const quiet = await post({ ...base, universityEmail: `quiet-${tag}@uiu.ac.bd`, studentId: `U${tag}`, userRole: 'ADMIN', isDeveloper: true });
  check(quiet.status === 201 && (await roleCount(`quiet-${tag}@uiu.ac.bd`)) === 0, 'HTTP: other role-like fields in the body are ignored; the new student account gets no role');
  const token = quiet.json.token as string;
  const dev = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/dev/question-bank/questions`, { headers: { Authorization: `Bearer ${token}` } });
  check(dev.status === 404, 'HTTP: that account cannot reach Developer routes (404)');
  const stranger = await post({ ...base, universityEmail: `stranger-${tag}@uiu.ac.bd` });
  check(stranger.status === 400, 'HTTP: an email not on the staff list cannot skip the Student ID');

  const nullable = ((await prisma.$queryRawUnsafe(`SELECT is_nullable n FROM information_schema.columns WHERE table_name='User' AND column_name='studentId'`)) as any[])[0].n === 'YES';
  const st = await post({ ...base, universityEmail: 'devtest@uiu.ac.bd' });
  if (nullable) {
    check(st.status === 201 && st.json.user.studentId === null && (await roleCount('devtest@uiu.ac.bd')) === 0, 'HTTP: the approved staff email registers without a Student ID (201) and gets NO role');
  } else {
    check(st.status === 503 && /not available yet/.test(st.json?.error || ''), 'HTTP: until the optional-Student-ID database change is applied, the staff sign-up answers 503 with a clear message (column is still required)');
    check(((await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM "User" WHERE email='devtest@uiu.ac.bd'`)) as any[])[0].n === 0, 'HTTP: and no half-created account is left behind');
  }
  server.close(); await prisma.$disconnect();
  console.log(`\n${passed} passed, ${failed} failed (registration policy: students vs approved staff, no role from sign-up)`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL: unexpected ' + (e.stack || e)); process.exit(1); });
