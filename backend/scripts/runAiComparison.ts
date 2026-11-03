/**
 * Runs the fixed Groq-vs-Gemini comparison cases against the REAL APIs and
 * saves the raw results. Development/testing only.
 *
 *   npx tsx scripts/runAiComparison.ts                       # DRY RUN: prints the plan, calls nothing
 *   npx tsx scripts/runAiComparison.ts --confirm             # actually calls both providers
 *   npx tsx scripts/runAiComparison.ts --confirm --cases T1,T4 --providers groq
 *
 * Safety rules (enforced here):
 *   - Without --confirm, no API call is ever made.
 *   - If Gemini is selected but GEMINI_API_KEY/GEMINI_MODEL are missing, the
 *     whole run is refused with what is needed. No mock responses, no
 *     silent Groq-only fallback.
 *   - Planned calls > --max-calls (default 16) are refused.
 *   - Calls are spaced by --delay-ms (default 4000) to respect rate limits.
 *   - No retries: a 429 is recorded as a 429.
 */

import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getProviderStatus, runComparison, redactSecrets, CompareProviderId, CompareResult } from '../src/services/aiCompare.service';
import { buildRequest, ComparisonCase } from '../tests/aiCompare/buildPrompt';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function geminiModelExists(): Promise<{ ok: boolean; detail: string }> {
  // models.get is a metadata lookup: no generation, no token spend.
  const base = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta';
  const model = process.env.GEMINI_MODEL as string;
  try {
    const res = await fetch(`${base}/models/${encodeURIComponent(model)}`, { headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY as string } });
    if (res.ok) return { ok: true, detail: 'model found' };
    const body = redactSecrets(await res.text().catch(() => ''), [process.env.GEMINI_API_KEY]);
    return { ok: false, detail: `HTTP ${res.status}: ${body.slice(0, 200)}` };
  } catch (e) {
    return { ok: false, detail: `network error: ${e instanceof Error ? e.message : String(e)}` };
  }
}

async function main() {
  const promptLabel = arg('prompt') || 'baseline';
  const providers = (arg('providers') || 'groq,gemini').split(',').map((s) => s.trim()) as CompareProviderId[];
  const maxCalls = Number(arg('max-calls') || 16);
  const delayMs = Number(arg('delay-ms') || 4000);

  const spec = JSON.parse(fs.readFileSync(path.join(__dirname, '../tests/aiCompare/cases.json'), 'utf8')) as {
    maxTokens: number; temperature: number; cases: ComparisonCase[];
  };
  const wanted = arg('cases') ? new Set(arg('cases')!.split(',')) : null;
  const cases = spec.cases.filter((c) => !wanted || wanted.has(c.id));
  if (cases.length === 0) throw new Error('No matching cases.');

  let systemPrompt: string | undefined;
  if (promptLabel !== 'baseline') {
    // Phase 5: improved prompt variants live in tests/aiCompare/prompts/<label>.txt
    const file = path.join(__dirname, `../tests/aiCompare/prompts/${promptLabel}.txt`);
    if (!fs.existsSync(file)) throw new Error(`Prompt variant file not found: ${file}`);
    systemPrompt = fs.readFileSync(file, 'utf8');
  }

  const status = getProviderStatus();
  const calls = cases.length * providers.length;
  console.log(`Plan: prompt="${promptLabel}", cases=${cases.map((c) => c.id).join(',')}, providers=${providers.join(',')}`);
  console.log(`Planned generation calls: ${calls} (max-calls ${maxCalls}); output cap ${spec.maxTokens} tokens/call (worst case ${calls * spec.maxTokens} output tokens).`);
  console.log(`Groq: ${status.groq.configured ? `configured, model ${status.groq.model}` : 'NOT configured (XAI_API_KEY missing)'}`);
  console.log(`Gemini: ${status.gemini.configured ? `configured, model ${status.gemini.model}` : 'NOT configured'}`);

  const missing = providers.filter((p) => !status[p].configured);
  if (missing.length > 0) {
    console.error(`\nREFUSING TO RUN: ${missing.join(', ')} not configured.`);
    if (missing.includes('gemini')) console.error('  Needed: GEMINI_API_KEY and GEMINI_MODEL in backend/.env (model chosen from Google\'s current model list). No mock responses will be used.');
    if (missing.includes('groq')) console.error('  Needed: XAI_API_KEY (the Groq key), already used by production.');
    process.exit(2);
  }
  if (calls > maxCalls) {
    console.error(`\nREFUSING TO RUN: ${calls} planned calls exceeds --max-calls ${maxCalls}.`);
    process.exit(2);
  }
  if (!flag('confirm')) {
    console.log('\nDry run only (no API calls made). Re-run with --confirm to execute.');
    return;
  }

  if (providers.includes('gemini')) {
    const check = await geminiModelExists();
    if (!check.ok) {
      console.error(`\nREFUSING TO RUN: GEMINI_MODEL "${process.env.GEMINI_MODEL}" could not be verified (${check.detail}).`);
      process.exit(2);
    }
  }

  const startedAt = new Date().toISOString();
  const runs: { caseId: string; title: string; inputHash: string; request: { system: string; history: unknown; user: string }; results: CompareResult[]; reviewerChecks: string[] }[] = [];

  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    const req = buildRequest(c, spec, systemPrompt);
    const inputHash = crypto.createHash('sha256').update(JSON.stringify([req.system, req.history, req.user, req.maxTokens, req.temperature])).digest('hex').slice(0, 16);
    console.log(`\n[${c.id}] ${c.title}`);
    const results = await runComparison(req, providers);
    for (const r of results) {
      console.log(`  ${r.provider.padEnd(6)} ${r.ok ? 'ok ' : 'ERR'} ${String(r.latencyMs).padStart(6)}ms  tokens=${r.usage ? `${r.usage.inputTokens}/${r.usage.outputTokens}${r.usage.reasoningTokens != null ? `+${r.usage.reasoningTokens}r` : ''}` : 'n/a'}${r.truncated ? '  TRUNCATED' : ''}${r.error ? `  ${r.error.slice(0, 120)}` : ''}`);
    }
    runs.push({ caseId: c.id, title: c.title, inputHash, request: { system: req.system, history: req.history, user: req.user }, results, reviewerChecks: c.reviewerChecks });
    if (i < cases.length - 1) await sleep(delayMs);
  }

  const outDir = path.join(__dirname, '../../docs/ai-comparison');
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `results-${promptLabel}-${startedAt.replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify({ startedAt, promptLabel, settings: { maxTokens: spec.maxTokens, temperature: spec.temperature, providers }, runs }, null, 2));
  console.log(`\nSaved: ${path.relative(process.cwd(), file)}`);
}

main().catch((e) => {
  console.error(redactSecrets(e instanceof Error ? e.message : String(e), [process.env.XAI_API_KEY, process.env.GEMINI_API_KEY]));
  process.exit(1);
});
