/**
 * MUST be the first import of every integration test.
 *
 * Points the process at the isolated `minova_test` database BEFORE Prisma or
 * the app are loaded, and refuses to continue if the connection could possibly
 * be the dev/production database. Providers are replaced with fake hosts
 * (mocked in the tests), so no real API quota is ever used.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import dotenv from 'dotenv';

const dbNameOf = (url?: string) => (url ? new URL(url).pathname.slice(1) : '');

const testFile = path.join(__dirname, '../../.env.test');
if (!fs.existsSync(testFile)) throw new Error('backend/.env.test is missing. Run: npx tsx scripts/setupTestDb.ts');
const testEnv = dotenv.parse(fs.readFileSync(testFile));

const devFile = path.join(__dirname, '../../.env');
const devEnv = fs.existsSync(devFile) ? dotenv.parse(fs.readFileSync(devFile)) : {};

if (dbNameOf(testEnv.DATABASE_URL) !== 'minova_test') {
  throw new Error(`REFUSING TO RUN: .env.test DATABASE_URL targets "${dbNameOf(testEnv.DATABASE_URL)}", not minova_test.`);
}
if (devEnv.DATABASE_URL && dbNameOf(devEnv.DATABASE_URL) === dbNameOf(testEnv.DATABASE_URL)) {
  throw new Error('REFUSING TO RUN: the dev .env and .env.test point at the same database.');
}
// The isolated STAGING server (backend/staging) uses minova_test too, and its background grading workers would pick up a test's queued answers.
// Tests and staging must never run at the same time: refuse while the staging process recorded in staging/run/server.pid is alive.
{
  const pidFile = path.join(__dirname, '../../staging/run/server.pid');
  if (fs.existsSync(pidFile)) {
    const pid = Number(fs.readFileSync(pidFile, 'utf8'));
    let alive = false; try { process.kill(pid, 0); alive = true; } catch { /* not running */ }
    if (alive) throw new Error(`REFUSING TO RUN: the staging server (pid ${pid}) is using minova_test. Stop it first: npx tsx staging/stopStaging.ts`);
  }
}

// Overrides anything inherited from the shell; Prisma gives process env precedence over .env files.
process.env.DATABASE_URL = testEnv.DATABASE_URL;
process.env.JWT_SECRET = testEnv.JWT_SECRET || 'test-only-jwt-secret';
process.env.NODE_ENV = 'test';
process.env.LOG_IN_TESTS = 'true';

// The server's real backend/.env may now switch the v2 features on and set pilot grading budgets (dotenv never overrides a variable that is already
// defined, even as an empty string). Tests must not inherit them: default to OFF / unlimited unless a test sets its own value after this import.
if (process.env.COURSE_EXAM_V2_ENABLED === undefined) process.env.COURSE_EXAM_V2_ENABLED = 'false';
for (const k of ['GRADING_DAILY_REQUEST_BUDGET', 'GRADING_DAILY_TOKEN_BUDGET']) if (process.env[k] === undefined) process.env[k] = '';
// The owner's .env selects ADAPTIVE_PROVIDER=groq. Suites run with the code DEFAULT (empty = Gemini-gated) unless they set it themselves.
if (process.env.ADAPTIVE_PROVIDER === undefined) process.env.ADAPTIVE_PROVIDER = '';

// Final Test: the production default is the Developer-managed question bank only and complexity-based durations. The LEGACY suites were written for the old
// practice-question pool and a fixed duration; they keep that behaviour unless a test sets its own value after this import.
if (process.env.FINAL_TEST_SOURCE === undefined) process.env.FINAL_TEST_SOURCE = 'legacy';
if (process.env.FINAL_TEST_DURATION_MODE === undefined) process.env.FINAL_TEST_DURATION_MODE = 'fixed';

// Fake provider endpoints/keys: tests mock these hosts, nothing real is contacted or billed.
process.env.XAI_API_KEY = 'itest-groq-key-SECRET-123456';
process.env.XAI_BASE_URL = 'https://groq.mock/v1';
process.env.XAI_MODEL = 'mock-groq';
process.env.GEMINI_API_KEY = 'itest-gemini-key-SECRET-654321';
process.env.GEMINI_MODEL = 'mock-gemini';
process.env.GEMINI_BASE_URL = 'https://gemini.mock/v1beta';
process.env.GEMINI_ADVISOR_ENABLED = 'true';
process.env.GEMINI_VERIFICATION_FILE = path.join(os.tmpdir(), `gemini-verification-itest-${process.pid}.json`);
process.env.LLM_PROVIDER = 'xai';
process.env.GEMINI_RPM_LIMIT = process.env.GEMINI_RPM_LIMIT ?? '0';   // provider-wide Gemini budget off in tests (its own tests cover it)
delete process.env.COMPARE_ENABLED;

// Test-sized knobs (read at module load by the services).
process.env.AI_RATE_PER_USER_PER_MIN = '5';
process.env.GROQ_BREAKER_FAILURES = '5';
process.env.GROQ_BREAKER_COOLDOWN_MS = '1500';
process.env.GEMINI_BREAKER_FAILURES = '3';
process.env.GEMINI_BREAKER_COOLDOWN_MS = '1500';

export const TEST_DB_NAME = 'minova_test';
