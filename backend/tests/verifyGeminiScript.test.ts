/**
 * scripts/verifyGemini.ts against a LOCAL mock "Google" server (no real request): every stage and failure type is reported precisely,
 * and the verification record is written only on success. The script runs as a child process with a FAKE key and a localhost base URL
 * (dotenv never overrides variables that are already set, so the real key in .env cannot be used). Run: npx tsx tests/verifyGeminiScript.test.ts
 */
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import type { AddressInfo } from 'net';

let passed = 0, failed = 0;
const check = (c: boolean, label: string, extra = '') => { if (c) { passed++; console.info('PASS: ' + label); } else { failed++; console.info('FAIL: ' + label + '  ' + extra); } };
const RECORD = path.join(os.tmpdir(), `gemini-verify-script-${process.pid}.json`);
const seen: { method: string; url: string; key: string | undefined; body: any }[] = [];

const server = http.createServer((req, res) => {
  let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => {
    const model = decodeURIComponent((req.url || '').split('/models/')[1] || '').split(':')[0];
    seen.push({ method: req.method || '', url: req.url || '', key: req.headers['x-goog-api-key'] as string | undefined, body: raw ? JSON.parse(raw) : null });
    const json = (s: number, b: unknown) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
    const isGen = /:generateContent$/.test(req.url || '');
    if (!isGen) {
      if (model === 'lookup-hang') return;                                   // never answers
      if (model === 'no-such-model') return json(404, { error: { message: 'not found' } });
      if (model === 'bad-key') return json(400, { error: { message: 'API key not valid', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } });
      if (model === 'embed-only') return json(200, { name: 'models/embed-only', supportedGenerationMethods: ['embedContent'] });
      return json(200, { name: `models/${model}`, version: '3.8', outputTokenLimit: 65536, thinking: true, supportedGenerationMethods: ['generateContent', 'countTokens'] });
    }
    if (model === 'gen-hang') return;                                        // no headers ever
    if (model === 'gen-slow-body') { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{"candidates":'); return; }   // headers, body never ends
    if (model === 'gen-429') return json(429, { error: { message: 'Resource has been exhausted (e.g. check quota).' } });
    if (model === 'gen-503') return json(503, { error: { message: 'The model is overloaded.' } });
    if (model === 'gen-thinking-cap') return json(200, { candidates: [{ content: { parts: [{ text: 'considering...', thought: true }] }, finishReason: 'MAX_TOKENS' }] });
    return json(200, { candidates: [{ content: { parts: [{ text: 'OK' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 1, thoughtsTokenCount: 40 } });
  });
});

async function run(model: string, extra: string[] = []): Promise<{ code: number | null; out: string; record: any }> {
  try { fs.unlinkSync(RECORD); } catch { /* none */ }
  const port = (server.address() as AddressInfo).port;
  const r = await new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => { const c = spawn(process.execPath, [require.resolve('tsx/cli'), path.join(__dirname, '..', 'scripts', 'verifyGemini.ts'), ...extra], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, GEMINI_API_KEY: 'fake-key-for-mock-only', GEMINI_MODEL: model, GEMINI_BASE_URL: `http://127.0.0.1:${port}/v1beta`, GEMINI_VERIFICATION_FILE: RECORD, GEMINI_RPM_LIMIT: '0', LOG_LEVEL: 'silent' },
  }); let so = '', se = ''; c.stdout.on('data', (d) => (so += d)); c.stderr.on('data', (d) => (se += d)); const k = setTimeout(() => c.kill(), 60000); c.on('close', (status) => { clearTimeout(k); resolve({ status, stdout: so, stderr: se }); }); });
  const out = ((r.stdout || '') + (r.stderr || '')).split('\n').filter((l) => !l.startsWith('{"ts"')).join('\n');
  return { code: r.status, out, record: fs.existsSync(RECORD) ? JSON.parse(fs.readFileSync(RECORD, 'utf8')) : null };
}

server.listen(0, '127.0.0.1', async () => {
  let r = await run('ok-model');
  check(r.code === 0 && /Stage 1 \(model lookup\) OK: HTTP 200/.test(r.out) && /thinking model: true/.test(r.out) && /Stage 2 \(generation\) OK/.test(r.out) && /VERIFIED/.test(r.out) && r.record?.ok === true && r.record.model === 'ok-model', 'SUCCESS: both stages reported, record written for this model', r.out);
  const gen = seen.filter((s) => /:generateContent$/.test(s.url));
  check(gen.length === 1 && gen[0].body?.generationConfig?.maxOutputTokens === 256, 'SUCCESS: exactly ONE generation request, with output headroom (256 tokens) for thinking models');
  check(seen.every((s) => s.key === 'fake-key-for-mock-only') && !r.out.includes('fake-key-for-mock-only'), 'SECURITY: the key travels only in the header and is never printed');

  seen.length = 0; const t = Date.now();
  r = await run('gen-hang', ['--timeout-ms=5000']);
  check(r.code === 1 && /Stage 1 \(model lookup\) OK/.test(r.out) && /Stage 2 \(generation\) FAILED after [45]\.\d s: timeout - no response from Google arrived in time \(request stage/.test(r.out) && !r.record, 'TIMEOUT (request stage): lookup OK, generation never answered -> reported as request-stage timeout, nothing written', r.out);
  check(seen.filter((s) => /:generateContent$/.test(s.url)).length === 1 && Date.now() - t < 30000, 'TIMEOUT: one attempt only (no hidden retry) and the configured limit is honoured');

  r = await run('gen-slow-body', ['--timeout-ms=5000']);
  check(r.code === 1 && /response stage/.test(r.out) && !r.record, 'TIMEOUT (response stage): headers arrived but the body never finished -> reported as response-stage timeout', r.out);

  r = await run('lookup-hang');
  check(r.code === 1 && /Stage 1 \(model lookup\) FAILED after 1[45]\.\d s: no response within 15\.0 s/.test(r.out) && !r.record, 'LOOKUP TIMEOUT: an unreachable API fails at stage 1 after 15 s instead of hanging', r.out);
  r = await run('no-such-model');
  check(r.code === 1 && /HTTP 404/.test(r.out) && /model name does not exist/.test(r.out), 'MODEL NOT FOUND: 404 at stage 1 is named as such', r.out);
  r = await run('bad-key');
  check(r.code === 1 && /API key is invalid/.test(r.out), 'BAD KEY: invalid key at stage 1 is named as such', r.out);
  r = await run('embed-only');
  check(r.code === 1 && /does not support generateContent/.test(r.out), 'WRONG MODEL TYPE: a model without generateContent is caught at stage 1', r.out);
  r = await run('gen-429');
  check(r.code === 1 && /rate_limited - quota or rate limit/.test(r.out) && !r.record, 'QUOTA: HTTP 429 at stage 2 is reported as quota/rate limit, not timeout', r.out);
  r = await run('gen-503');
  check(r.code === 1 && /server error \(HTTP 503\)/.test(r.out), 'OVERLOADED: HTTP 503 is reported as a server error', r.out);
  r = await run('gen-thinking-cap');
  check(r.code === 1 && /bad_response - Google answered, but without usable text/.test(r.out) && /MAX_TOKENS/.test(r.out), 'THINKING CAP: an answer with only thinking and MAX_TOKENS is reported with its finish reason', r.out);

  try { fs.unlinkSync(RECORD); } catch { /* none */ }
  server.close();
  console.info(`\n${passed} passed, ${failed} failed (verify:gemini script against a local mock server)`);
  process.exit(failed ? 1 : 0);
});
