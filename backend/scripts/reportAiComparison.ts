/**
 * Turns a saved results file into a markdown comparison report.
 *
 *   npx tsx scripts/reportAiComparison.ts <results.json> --init-scores        # writes a blank human-scoring sheet
 *   npx tsx scripts/reportAiComparison.ts <results.json> [<scores.json>]      # writes the report
 *
 * Everything shown comes from the saved API results. Quality scores come ONLY
 * from the human-filled scores file; without it the report says PENDING.
 * Missing metrics are printed as "unavailable", never estimated.
 */

import fs from 'fs';
import path from 'path';
import { CRITERIA, CriterionScores, emptyScores, weightedScore } from './aiCompareScoring';
import type { CompareResult, CompareProviderId } from '../src/services/aiCompare.service';

interface ResultsFile {
  startedAt: string;
  promptLabel: string;
  settings: { maxTokens: number; temperature: number; providers: CompareProviderId[] };
  runs: { caseId: string; title: string; inputHash: string; request: { system: string; history: unknown; user: string }; results: CompareResult[]; reviewerChecks: string[] }[];
}

interface ScoreSheet {
  reviewer: string | null;
  cases: Record<string, { groq?: { scores: CriterionScores; technicalErrors: string[] }; gemini?: { scores: CriterionScores; technicalErrors: string[] }; notes?: string }>;
}

const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const fmt = (n: number | null | undefined, unit = '') => (n == null ? 'unavailable' : `${n}${unit}`);

function main() {
  const resultsPath = process.argv[2];
  if (!resultsPath) throw new Error('Usage: reportAiComparison.ts <results.json> [<scores.json>|--init-scores]');
  const data = JSON.parse(fs.readFileSync(resultsPath, 'utf8')) as ResultsFile;
  const base = resultsPath.replace(/\.json$/, '');

  if (process.argv.includes('--init-scores')) {
    const sheet: ScoreSheet = { reviewer: null, cases: {} };
    for (const run of data.runs) {
      const entry: ScoreSheet['cases'][string] = { notes: '' };
      for (const p of data.settings.providers) entry[p] = { scores: emptyScores(), technicalErrors: [] };
      sheet.cases[run.caseId] = entry;
    }
    const out = `${base}.scores.json`;
    fs.writeFileSync(out, JSON.stringify(sheet, null, 2));
    console.log(`Blank scoring sheet written: ${out}\nFill each criterion 0-10 (null = not applicable). List any factual/technical errors under technicalErrors.`);
    return;
  }

  const sheet: ScoreSheet | null = process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3], 'utf8')) : null;
  const providers = data.settings.providers;
  const L: string[] = [];

  L.push(`# Groq vs Gemini - comparison report (${data.promptLabel} prompt)`, '');
  L.push(`Run started: ${data.startedAt} · max output ${data.settings.maxTokens} tokens · temperature ${data.settings.temperature}`);
  L.push(`Models: ${providers.map((p) => `${p} = ${data.runs.flatMap((r) => r.results).find((r) => r.provider === p && r.model)?.model ?? 'unknown'}`).join(' · ')}`, '');
  L.push('> All latency/token figures are measured from the real API calls in the results file. Quality scores are **human-entered**; they are a reviewer\'s judgment, not ground truth.', '');

  // ---- aggregate metrics ----
  L.push('## Aggregate metrics', '', '| Metric | ' + providers.join(' | ') + ' |', '|---|' + providers.map(() => '---').join('|') + '|');
  const per = (p: CompareProviderId) => data.runs.flatMap((r) => r.results.filter((x) => x.provider === p));
  const row = (label: string, f: (rs: CompareResult[]) => string) => L.push(`| ${label} | ${providers.map((p) => f(per(p))).join(' | ')} |`);
  row('Requests', (rs) => String(rs.length));
  row('Failures', (rs) => { const f = rs.filter((r) => !r.ok); return f.length ? `${f.length} (${[...new Set(f.map((r) => r.errorKind))].join(', ')})` : '0'; });
  row('Truncated by token cap', (rs) => String(rs.filter((r) => r.truncated).length));
  row('Avg latency (successful)', (rs) => fmt(avg(rs.filter((r) => r.ok).map((r) => r.latencyMs)), ' ms'));
  row('Max latency', (rs) => fmt(rs.length ? Math.max(...rs.map((r) => r.latencyMs)) : null, ' ms'));
  const sumTok = (rs: CompareResult[], k: 'inputTokens' | 'outputTokens' | 'reasoningTokens') => {
    const vals = rs.map((r) => r.usage?.[k]).filter((v): v is number => typeof v === 'number');
    return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
  };
  row('Input tokens (total)', (rs) => fmt(sumTok(rs, 'inputTokens')));
  row('Output tokens (total, excl. reasoning)', (rs) => fmt(sumTok(rs, 'outputTokens')));
  row('Reasoning tokens (total)', (rs) => fmt(sumTok(rs, 'reasoningTokens')));
  row('Estimated cost (total)', (rs) => { const c = rs.map((r) => r.estimatedCostUsd); return c.length && c.every((v) => v != null) ? `$${(c as number[]).reduce((a, b) => a + b, 0).toFixed(5)}` : 'unavailable (no prices configured / no usage reported)'; });

  // ---- per-case ----
  L.push('', '## Per-case results', '');
  for (const run of data.runs) {
    L.push(`### ${run.caseId} - ${run.title}`, '', `Identical input hash: \`${run.inputHash}\` (same system prompt, history, user message and limits sent to every provider)`, '');
    L.push('| Provider | Status | Latency | Tokens in/out(+reasoning) | Finish | Weighted score |', '|---|---|---|---|---|---|');
    for (const r of run.results) {
      const s = sheet?.cases[run.caseId]?.[r.provider]?.scores;
      const w = s ? weightedScore(s) : null;
      const tok = r.usage ? `${fmt(r.usage.inputTokens)}/${fmt(r.usage.outputTokens)}${r.usage.reasoningTokens != null ? `+${r.usage.reasoningTokens}` : ''}` : 'unavailable';
      L.push(`| ${r.provider} (${r.model ?? '-'}) | ${r.ok ? 'ok' : `ERROR: ${r.errorKind}`} | ${r.latencyMs} ms | ${tok} | ${r.finishReason ?? '-'}${r.truncated ? ' ⚠ truncated' : ''} | ${w == null ? 'PENDING HUMAN REVIEW' : `${w}/100`} |`);
    }
    const flags = (sheet?.cases[run.caseId] && providers.flatMap((p) => (sheet!.cases[run.caseId][p]?.technicalErrors ?? []).map((e) => `**${p}**: ${e}`))) || [];
    if (flags.length) L.push('', '**Flagged technical errors (human review):**', ...flags.map((f) => `- ${f}`));
    L.push('', '<details><summary>Reviewer checklist</summary>', '', ...run.reviewerChecks.map((c) => `- ${c}`), '', '</details>', '');
    for (const r of run.results) {
      L.push(`<details><summary>${r.provider} response</summary>`, '', r.ok ? r.text! : `_No response - ${r.error}_`, '', '</details>', '');
    }
  }

  // ---- weighted summary ----
  if (sheet) {
    L.push('## Human-scored weighted summary (0-100)', '', '| Case | ' + providers.join(' | ') + ' |', '|---|' + providers.map(() => '---').join('|') + '|');
    const totals: Record<string, number[]> = Object.fromEntries(providers.map((p) => [p, []]));
    for (const run of data.runs) {
      const cells = providers.map((p) => { const s = sheet.cases[run.caseId]?.[p]?.scores; const w = s ? weightedScore(s) : null; if (w != null) totals[p].push(w); return w == null ? 'pending' : String(w); });
      L.push(`| ${run.caseId} | ${cells.join(' | ')} |`);
    }
    L.push(`| **Mean (scored cases)** | ${providers.map((p) => totals[p].length ? (totals[p].reduce((a, b) => a + b, 0) / totals[p].length).toFixed(1) + ` (n=${totals[p].length})` : 'pending').join(' | ')} |`, '');
    L.push(`Criteria and weights: ${CRITERIA.map((c) => `${c.label} ${c.weight * 100}%`).join(' · ')}. Reviewer: ${sheet.reviewer ?? 'not recorded'}. Criteria marked null were excluded and weights renormalised.`, '');
    L.push('_No winner is declared automatically. n is small (8 cases, one run each); differences of a few points are within reviewer noise._', '');
  } else {
    L.push('## Quality scores', '', 'PENDING HUMAN REVIEW - generate a sheet with `--init-scores`, fill it in, and re-run with the scores file.', '');
  }

  const out = `${base}.REPORT.md`;
  fs.writeFileSync(out, L.join('\n'));
  console.log(`Report written: ${path.relative(process.cwd(), out)}`);
}

main();
