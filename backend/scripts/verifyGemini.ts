/**
 * Verifies the configured Gemini model with one tiny real call and, ONLY on
 * success, writes the verification record that allows the AI Learning Advisor
 * to switch on (together with GEMINI_ADVISOR_ENABLED=true).
 *
 *   npx tsx scripts/verifyGemini.ts
 *
 * Cost: one request of ~20 output tokens. Nothing is written on failure.
 * Never prints the key. Re-run after changing GEMINI_MODEL.
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { callGemini, geminiConfig } from '../src/services/geminiClient';
import { verificationFilePath } from '../src/services/advisor.service';
import { AiCallError } from '../src/services/aiReliability';

async function main() {
  const cfg = geminiConfig();
  if (!cfg.apiKey || !cfg.model) {
    console.error('GEMINI_API_KEY and GEMINI_MODEL must both be set in backend/.env.');
    process.exit(2);
  }
  console.log(`Verifying Gemini model "${cfg.model}" with one tiny request...`);

  // Free metadata lookup first: distinguishes "model does not exist for this key" from "model is overloaded".
  const meta = await fetch(`${cfg.baseUrl}/models/${encodeURIComponent(cfg.model)}`, { headers: { 'x-goog-api-key': cfg.apiKey } }).catch(() => null);
  console.log(`models.get -> ${meta ? `HTTP ${meta.status}` : 'network error'}`);
  if (!meta || !meta.ok) { console.error('Model not found / not reachable for this key. Not verified.'); process.exit(1); }

  try {
    const r = await callGemini({ system: 'Reply briefly.', user: 'Reply with the single word OK.', maxTokens: 20 });
    const record = { ok: true, model: cfg.model, verifiedAt: new Date().toISOString(), latencyMs: r.latencyMs };
    const file = verificationFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(record, null, 2));
    console.log(`VERIFIED in ${r.latencyMs}ms (attempts: ${r.attempts}). Record written. Set GEMINI_ADVISOR_ENABLED=true to enable the advisor.`);
  } catch (e) {
    const kind = e instanceof AiCallError ? e.kind : 'unknown';
    console.error(`NOT VERIFIED: ${kind}. The advisor stays disabled.`);
    process.exit(1);
  }
}
main();
