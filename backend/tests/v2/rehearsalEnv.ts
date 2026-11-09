/** Rehearsal-only environment: points the process at a restore-check COPY (REHEARSAL_DB), never studyguard/minova_test, and uses fake providers. */
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
const name = process.env.REHEARSAL_DB || '';
if (!/^minova_restore_check_\d{8}_\d{6}$/.test(name)) throw new Error('REFUSING: REHEARSAL_DB must be a minova_restore_check_<date>_<time> database');
const dev = dotenv.parse(fs.readFileSync(path.join(__dirname, '../../.env')));
const u = new URL(dev.DATABASE_URL); if (u.pathname.slice(1) === name) throw new Error('REFUSING: same as the dev database');
u.pathname = '/' + name;
process.env.DATABASE_URL = u.toString();
process.env.JWT_SECRET = 'test-only-jwt-secret';
process.env.NODE_ENV = 'test';
process.env.XAI_API_KEY = 'itest-groq-key-SECRET-123456'; process.env.XAI_BASE_URL = 'https://groq.mock/v1'; process.env.XAI_MODEL = 'mock-groq';
process.env.GEMINI_API_KEY = 'itest-gemini-key-SECRET-654321'; process.env.GEMINI_BASE_URL = 'https://gemini.mock/v1beta'; process.env.LLM_PROVIDER = 'xai';
export const REHEARSAL_DB_NAME = name;
