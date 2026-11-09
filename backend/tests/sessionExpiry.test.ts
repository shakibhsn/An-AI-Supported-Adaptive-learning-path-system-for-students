/**
 * Session lifetime (JWT_EXPIRES_IN): default 7 days; a pilot can shorten it; invalid values fall back to the default.
 * Run: npx tsx tests/sessionExpiry.test.ts
 */
process.env.JWT_SECRET = 'test-secret-only-for-this-unit-test-0123456789abcdef';
import jwt from 'jsonwebtoken';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { signToken, verifyToken } = require('../src/utils/auth.utils') as typeof import('../src/utils/auth.utils');
let passed = 0, failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.info('PASS: ' + label); } else { failed++; console.info('FAIL: ' + label + ' ' + extra); } };
const life = (v: string | undefined) => { if (v === undefined) delete process.env.JWT_EXPIRES_IN; else process.env.JWT_EXPIRES_IN = v; const d = jwt.decode(signToken({ userId: 'u1', email: 'a@b.test' })) as any; return d.exp - d.iat; };
check(life(undefined) === 7 * 86400, 'DEFAULT: unset -> 7 days (unchanged behaviour)');
check(life('12h') === 12 * 3600, 'PILOT: JWT_EXPIRES_IN=12h -> 12 hours');
check(life('90m') === 90 * 60 && life('3600') === 3600 && life('2d') === 2 * 86400, 'formats: minutes, seconds and days');
for (const bad of ['', 'abc', '0h', '60', '-5', '1w', '12 h']) check(life(bad) === 7 * 86400, `INVALID "${bad}" -> falls back to 7 days`);
process.env.JWT_EXPIRES_IN = '12h';
const t = signToken({ userId: 'u2', email: 'c@d.test' });
check(verifyToken(t).userId === 'u2', 'a token signed with a custom lifetime verifies normally');
delete process.env.JWT_EXPIRES_IN;
console.info(`\n${passed} passed, ${failed} failed (session lifetime)`);
process.exit(failed ? 1 : 0);
