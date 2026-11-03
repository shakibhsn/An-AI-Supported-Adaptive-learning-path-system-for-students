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

// Overrides anything inherited from the shell; Prisma gives process env precedence over .env files.
process.env.DATABASE_URL = testEnv.DATABASE_URL;
process.env.JWT_SECRET = testEnv.JWT_SECRET || 'test-only-jwt-secret';
process.env.NODE_ENV = 'test';
process.env.LOG_IN_TESTS = 'true';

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
delete process.env.COMPARE_ENABLED;

// Test-sized knobs (read at module load by the services).
process.env.AI_RATE_PER_USER_PER_MIN = '5';
process.env.GROQ_BREAKER_FAILURES = '5';
process.env.GROQ_BREAKER_COOLDOWN_MS = '1500';
process.env.GEMINI_BREAKER_FAILURES = '3';
process.env.GEMINI_BREAKER_COOLDOWN_MS = '1500';

export const TEST_DB_NAME = 'minova_test';
