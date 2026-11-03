# Groq vs Gemini comparison - runbook

Development/testing only. Student-facing AI (`llm.service.ts`) is not affected by anything here.

## One-time setup (backend/.env)
```
GEMINI_API_KEY=...        # from Google AI Studio; never commit, never put in frontend
GEMINI_MODEL=...          # choose from Google's CURRENT model list; no default is assumed
COMPARE_ENABLED=true      # only needed for the /api/ai-compare HTTP endpoints
# optional, copied from each provider's current pricing page (otherwise cost = "unavailable"):
GROQ_PRICE_INPUT_PER_M= GROQ_PRICE_OUTPUT_PER_M= GEMINI_PRICE_INPUT_PER_M= GEMINI_PRICE_OUTPUT_PER_M=
```
Groq uses the existing production variables (`XAI_API_KEY`, `XAI_BASE_URL`, `XAI_MODEL`) unchanged.

## Run (from `backend/`)
```
npx tsx scripts/runAiComparison.ts                 # dry run: prints plan + worst-case tokens, calls nothing
npx tsx scripts/runAiComparison.ts --confirm       # baseline prompt, 8 cases x 2 providers = 16 calls
npx tsx scripts/reportAiComparison.ts docs/ai-comparison/results-baseline-<ts>.json --init-scores
#   -> fill <results>.scores.json by hand (0-10 per criterion, null = n/a; list technicalErrors)
npx tsx scripts/reportAiComparison.ts docs/ai-comparison/results-baseline-<ts>.json docs/ai-comparison/results-baseline-<ts>.scores.json
```
The runner refuses to run if a selected provider is unconfigured, if planned calls exceed `--max-calls` (16), or if `GEMINI_MODEL` is not found by Google's model-lookup endpoint. It never retries and never substitutes a provider.

Inputs are fixed in `backend/tests/aiCompare/cases.json`; each result records an input hash proving both providers got identical input.
