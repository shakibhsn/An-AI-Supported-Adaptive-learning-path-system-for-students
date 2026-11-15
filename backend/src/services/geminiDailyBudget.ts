/**
 * A deliberately small daily request budget for the Gemini FREE TIER (a limited academic prototype, not a production quota system).
 *
 *  - GEMINI_DAILY_REQUEST_LIMIT (default 100) real Gemini requests per day; once reached, no further request is sent until the next day.
 *  - The "day" is the Pacific-time calendar day, because Google resets daily quotas at midnight Pacific time.
 *  - The count lives in one small file (.runtime/gemini-daily.json, or GEMINI_DAILY_FILE), so it survives a restart and is shared by the server and the
 *    verification / evaluation scripts. No database, no migration, no background worker. If the file cannot be written the count is kept in memory.
 *  - It only counts requests to Google's real endpoint. A mock or proxy base URL (GEMINI_BASE_URL) uses no Free Tier quota and is never counted.
 *
 * It is a LOCAL guard, not Google's own counter: it does not know about requests made from other tools sharing the project. Set the limit below the
 * real daily limit shown in AI Studio.
 */
import fs from 'fs';
import path from 'path';

export const DEFAULT_GEMINI_DAILY_LIMIT = 100;

/** True when requests go to Google's real Gemini API (the only traffic that uses Free Tier quota). */
export function isRealGeminiEndpoint(baseUrl: string | undefined = process.env.GEMINI_BASE_URL): boolean {
  if (!baseUrl) return true;
  try { return new URL(baseUrl).hostname === 'generativelanguage.googleapis.com'; } catch { return false; }
}

export function geminiDailyLimit(env: NodeJS.ProcessEnv = process.env): number {
  const v = env.GEMINI_DAILY_REQUEST_LIMIT;
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isInteger(n) && n >= 1 ? Math.min(n, 100000) : DEFAULT_GEMINI_DAILY_LIMIT;
}

/** The Pacific-time calendar day (YYYY-MM-DD) of a moment. */
export function pacificDay(nowMs: number = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(nowMs));
}

function filePath(): string {
  return process.env.GEMINI_DAILY_FILE || path.join(__dirname, '../../.runtime/gemini-daily.json');
}

interface DailyState { day: string; count: number }
let memory: DailyState | null = null;

function load(nowMs: number): DailyState {
  const today = pacificDay(nowMs);
  let s: DailyState | null = null;
  try {
    const raw = JSON.parse(fs.readFileSync(filePath(), 'utf8')) as Partial<DailyState>;
    if (typeof raw.day === 'string' && Number.isFinite(raw.count)) s = { day: raw.day, count: Math.max(0, Math.floor(raw.count as number)) };
  } catch { /* no file yet, or unreadable: fall back to memory */ }
  if (!s && memory) s = memory;
  if (!s || s.day !== today) s = { day: today, count: 0 };           // a new Pacific day starts at zero
  return s;
}
function save(s: DailyState): void {
  memory = s;
  try { fs.mkdirSync(path.dirname(filePath()), { recursive: true }); fs.writeFileSync(filePath(), JSON.stringify(s)); } catch { /* memory copy still counts */ }
}

export function geminiDailyUsed(nowMs: number = Date.now()): number { return load(nowMs).count; }
export function geminiDailyRemaining(nowMs: number = Date.now()): number { return Math.max(0, geminiDailyLimit() - load(nowMs).count); }

/** True when today's budget is used up (always false for a mock / proxy endpoint, which uses no Free Tier quota). */
export function geminiDailyExhausted(nowMs: number = Date.now()): boolean {
  return isRealGeminiEndpoint() && load(nowMs).count >= geminiDailyLimit();
}

/** Reserves one request. Returns false (and counts nothing) when the day's budget is used up. Mock / proxy endpoints are not counted. */
export function takeGeminiDaily(nowMs: number = Date.now()): boolean {
  if (!isRealGeminiEndpoint()) return true;
  const s = load(nowMs);
  if (s.count >= geminiDailyLimit()) return false;
  save({ day: s.day, count: s.count + 1 });
  return true;
}

/** Google said the DAILY quota is gone: stop for the rest of the day, whatever our own count says. */
export function markGeminiDailyExhausted(nowMs: number = Date.now()): void {
  if (!isRealGeminiEndpoint()) return;
  const s = load(nowMs);
  save({ day: s.day, count: Math.max(s.count, geminiDailyLimit()) });
}

/** Is an HTTP 429 body about the DAILY quota (stop for the day) rather than a per-minute limit (wait and retry a little)? */
export function isDailyQuota429(body: string): boolean {
  return /PerDay|per day|requests per day|daily/i.test(body || '');
}

/** Test hook: forget the in-memory copy. */
export function resetGeminiDailyMemory(): void { memory = null; }
