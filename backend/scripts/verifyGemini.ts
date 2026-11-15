/**
 * Verifies the configured Gemini model with ONE tiny real call and, ONLY on success, writes the verification record that allows the
 * Adaptive Learning (Advisor) feature to switch on (together with GEMINI_ADVISOR_ENABLED=true). It enables nothing by itself.
 *
 *   npx tsx scripts/verifyGemini.ts                  (default: 60 s for the generation request)
 *   npx tsx scripts/verifyGemini.ts --timeout-ms=90000
 *   Required for Google's real endpoint: --confirm-free-tier-project (Free Tier only; see the refusal message). Without it nothing is sent.
 *   The generation request counts towards GEMINI_DAILY_REQUEST_LIMIT (default 100 per Pacific-time day).
 *
 * Stages are reported separately so a failure says exactly where it happened:
 *   1. model lookup (models.get, free): reachability, key accepted, model exists, generateContent supported, token limits;
 *   2. generation (generateContent, ~1 small request): ONE attempt (no hidden retry), its own timeout, and the timeout says whether no
 *      response arrived at all ("request" stage) or the response started but its body did not finish ("response" stage).
 * Cost: one small generation request (the output is capped). Nothing is written on failure. Never prints the key.
 * The app's own runtime timeouts (GEMINI_ATTEMPT_TIMEOUT_MS / GEMINI_DEADLINE_MS) are NOT changed by this script.
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { callGemini, geminiConfig } from '../src/services/geminiClient';
import { verificationFilePath } from '../src/services/advisor.service';
import { AiCallError } from '../src/services/aiReliability';
import { geminiDailyLimit, isRealGeminiEndpoint } from '../src/services/geminiDailyBudget';

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const LOOKUP_TIMEOUT_MS = 15000;
const GEN_TIMEOUT_MS = Math.max(5000, Math.min(180000, Number(arg('timeout-ms')) || 60000));
// Headroom for models that spend "thinking" tokens before writing text (a 20-token cap can end with no text at all).
const GEN_MAX_TOKENS = 256;
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

async function main() {
  const cfg = geminiConfig();
  if (!cfg.apiKey || !cfg.model) {
    console.error('GEMINI_API_KEY and GEMINI_MODEL must both be set in backend/.env.');
    { process.exitCode = 2; return; }
  }
  // Free Tier only: refuse before ANY request unless the owner states the Google project was checked. This cannot prove the tier (no API call can);
  // it forces the check. AI Studio -> Projects: the project behind this key must show the Free tier with no billing account linked.
  if (isRealGeminiEndpoint(cfg.baseUrl) && !process.argv.includes('--confirm-free-tier-project')) {
    console.error('REFUSING: no request was made. This project is meant to use the Gemini FREE TIER only.\n'
      + 'Open AI Studio -> Projects and confirm the project behind this key shows the Free tier with NO billing account linked, then re-run with --confirm-free-tier-project.\n'
      + `A local daily limit of ${geminiDailyLimit()} requests applies (GEMINI_DAILY_REQUEST_LIMIT), counting this script's generation request.`);
    { process.exitCode = 2; return; }
  }
  console.log(`Verifying Gemini model "${cfg.model}" at ${cfg.baseUrl.replace(/\?.*$/, '')}`);

  // ---- stage 1: model lookup (free metadata call) -----------------------------------------------------------------
  const t1 = Date.now(); const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), LOOKUP_TIMEOUT_MS);
  let meta: Response | null = null; let lookupErr = '';
  try { meta = await fetch(`${cfg.baseUrl}/models/${encodeURIComponent(cfg.model)}`, { headers: { 'x-goog-api-key': cfg.apiKey }, signal: ac.signal }); }
  catch (e) { lookupErr = ac.signal.aborted ? `no response within ${secs(LOOKUP_TIMEOUT_MS)}` : `network error (${e instanceof Error ? e.message : String(e)})`; }
  finally { clearTimeout(timer); }
  if (!meta) {
    console.error(`Stage 1 (model lookup) FAILED after ${secs(Date.now() - t1)}: ${lookupErr}. The Google API could not be reached from this machine. Not verified.`);
    { process.exitCode = 1; return; }
  }
  const body = (await meta.text().catch(() => '')).slice(0, 4000);
  if (!meta.ok) {
    const why = meta.status === 404 ? 'the model name does not exist for this key/API version'
      : meta.status === 400 && /API_KEY_INVALID|api key/i.test(body) ? 'the API key is invalid'
      : meta.status === 401 || meta.status === 403 ? 'the key is not allowed to use this API (permission / API not enabled)'
      : meta.status === 429 ? 'quota or rate limit reached'
      : 'unexpected response';
    console.error(`Stage 1 (model lookup) FAILED: HTTP ${meta.status} in ${secs(Date.now() - t1)} - ${why}. Not verified.`);
    { process.exitCode = 1; return; }
  }
  let info: { name?: string; version?: string; inputTokenLimit?: number; outputTokenLimit?: number; supportedGenerationMethods?: string[]; thinking?: boolean } = {};
  try { info = JSON.parse(body); } catch { /* keep empty */ }
  console.log(`Stage 1 (model lookup) OK: HTTP ${meta.status} in ${secs(Date.now() - t1)} - key accepted, model exists`
    + `${info.version ? `, version ${info.version}` : ''}${info.outputTokenLimit ? `, output limit ${info.outputTokenLimit} tokens` : ''}${info.thinking !== undefined ? `, thinking model: ${info.thinking}` : ''}.`);
  if (Array.isArray(info.supportedGenerationMethods) && !info.supportedGenerationMethods.includes('generateContent')) {
    console.error(`Stage 1: this model does not support generateContent (supports: ${info.supportedGenerationMethods.join(', ')}). Choose another GEMINI_MODEL. Not verified.`);
    { process.exitCode = 1; return; }
  }

  // ---- stage 2: one small generation request ------------------------------------------------------------------------
  console.log(`Stage 2 (generation): one request, timeout ${secs(GEN_TIMEOUT_MS)}, no retry...`);
  const t2 = Date.now();
  try {
    const r = await callGemini({ task: 'verification', system: 'Reply briefly.', user: 'Reply with the single word OK.', maxTokens: GEN_MAX_TOKENS,
      attemptTimeoutMs: GEN_TIMEOUT_MS, policy: { maxRetries: 0, baseDelayMs: 1000, maxDelayMs: 1000, deadlineMs: GEN_TIMEOUT_MS } });
    const record = { ok: true, model: cfg.model, verifiedAt: new Date().toISOString(), latencyMs: r.latencyMs };
    const file = verificationFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(record, null, 2));
    console.log(`Stage 2 (generation) OK in ${secs(r.latencyMs)} (finish: ${r.finishReason ?? 'n/a'}${r.usage?.reasoningTokens ? `, thinking tokens: ${r.usage.reasoningTokens}` : ''}).`);
    console.log('VERIFIED. Record written. Set GEMINI_ADVISOR_ENABLED=true to enable Adaptive Learning (separate decision).');
    if (r.latencyMs > 20000) console.log(`Note: this took longer than the app's normal per-request limit (20 s). Consider GEMINI_ATTEMPT_TIMEOUT_MS before enabling.`);
  } catch (e) {
    const err = e instanceof AiCallError ? e : null;
    const kind = err?.kind ?? 'unknown';
    const elapsed = secs(Date.now() - t2);
    const where = kind === 'timeout'
      ? (/response timed out/.test(err!.message) ? 'Google started responding but the response did not finish in time (response stage)' : 'no response from Google arrived in time (request stage: connection or model still generating)')
      : kind === 'invalid_key' ? 'the key was rejected for generation'
      : kind === 'quota_exhausted' ? 'the daily request limit is used up (our local GEMINI_DAILY_REQUEST_LIMIT, or Google\'s daily quota); try again after midnight Pacific time'
      : kind === 'rate_limited' ? 'quota or rate limit (HTTP 429)'
      : kind === 'unavailable' || kind === 'server_error' ? `Google returned a server error (HTTP ${err?.status ?? '?'})`
      : kind === 'bad_response' ? 'Google answered, but without usable text'
      : kind === 'bad_request' ? `the request was rejected (HTTP ${err?.status ?? '?'})`
      : kind === 'network' ? 'network error during the request'
      : 'unexpected error';
    // err.message never contains the key (it is only ever sent in a header); response snippets are capped.
    console.error(`Stage 2 (generation) FAILED after ${elapsed}: ${kind} - ${where}.`);
    if (err?.message) console.error(`Detail: ${err.message.replace(/\s+/g, ' ').slice(0, 300)}`);
    console.error('NOT VERIFIED. The advisor stays disabled. Nothing was written.');
    { process.exitCode = 1; return; }
  }
}
main();
