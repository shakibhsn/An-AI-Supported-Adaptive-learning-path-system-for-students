# Checkpoint 2026-11-10: local Tailwind build and full regression

> **SUPERSEDED by the 2026-11-11 checkpoint** (`FINAL_TEST_GRADING_REPORT_2026-11-11.md`: 83 items, 3,210 checks, fingerprint `ea9d37c5…4366`). The Final Test grading work changed code after this checkpoint, so the fingerprint below no longer matches the current files, as section 2 predicts. This document stays as the record of the Tailwind build and of that earlier state.

Branch `feature/uiu-syllabus-alignment`. **Nothing here is committed, pushed or deployed.** No production data was modified and no real AI provider was called. The one network use was `npm ci` fetching the Tailwind CLI from the npm registry, which is a development-time install.

## 1. The verified checkpoint

One complete run on 2026-11-10, started 21:34 and finished 21:52 local time, after the last code change:

| Item | Result |
|---|---|
| Items in the run | **81**, every one exit code 0 |
| Type check (`tsc --noEmit`) | exit 0, no errors |
| Test suites | **78**, 2,993 checks passed |
| Migration verification (`verifyV2InMemory`) | 90 of 90 |
| Mutation check (`mutationCheckV2`) | 23 of 23 deliberate defects caught, 0 problems |
| **Total** | **3,083 passed, 0 failed** |

Compared with the earlier checkpoint (80 items, 3,033 checks), the only addition is the new suite `v2:tailwind-offline` (50 checks). No test was removed or weakened and no timeout was changed.

**Not part of the 81-item run:** the one-off before/after comparison with the old CDN page (27 of 27 screens pixel-identical; 494 CSS rules identical; offline suite 78 of 78 with it enabled). It needs the old page and the old CDN script, which are not in the repository, so it is documented in `frontend/README.md` but is not a regression test. Also not run: the rehearsal file that targets the protected restore-check database (its `minova_test` twin passed).

## 2. The code state this verifies (fingerprint)

```
3d73ad937f6c201c3d4d9c542f250e6a843ae5fcd5047951614a1415202ccf77
```

It is the SHA-256 of the SHA-256 of every code, test and configuration file the regression exercises: 407 files. Run this from the repository root and compare:

```bash
find backend/src backend/tests backend/scripts backend/prisma backend/content-drafts backend/package.json backend/tsconfig.json \
     frontend/index.html frontend/tailwind.config.js frontend/package.json frontend/package-lock.json frontend/scripts frontend/src \
     docs/ai-comparison/grading-eval-local-baseline.md -type f \
     -not -path '*/node_modules/*' -not -path 'backend/prisma/proposed/v2/IN_MEMORY_VERIFICATION.md' -print0 \
  | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -c1-64
```

**The rule:** if the command prints a different value, **a file changed after this checkpoint and the 81-item result no longer verifies the new code state.** Re-run the regression before relying on it. Documentation outside that list (including this file and the READMEs) may change without invalidating the checkpoint.

**Why this fingerprint is the verified state.** It was computed after the run, so the claim rests on three facts:
- Untracked files (the new tests, the frontend build files) have no modification time after the run began.
- Several tracked backend files do show timestamps of 21:51 to 21:52. That is the mutation check, which edits a file, runs a test, and restores it. The script restores each file and verifies the restore by SHA-256 (it prints `FILE NOT RESTORED` otherwise, and that did not appear). Git confirms those files are unchanged: the only modified tracked source files are the two intended changes below.
- The embedded CSS is up to date, and rebuilding it changes nothing (section 4).

**Two things the regression rewrites by itself, which are not code changes:**
- `backend/prisma/proposed/v2/IN_MEMORY_VERIFICATION.md` has its run date replaced on every run ("Run: 2026-11-10. Result: 90 passed, 0 failed."). It shows as modified in git after any regression run and is excluded from the fingerprint.
- The mutation check refreshes the modification times of the backend files it mutates (content restored).

## 3. What changed

**Local Tailwind build (frontend)**
- The Tailwind CDN script and the inline `tailwind.config = {…}` script were removed from `index.html`.
- Tailwind **3.4.17** (the exact version of the old CDN script) is pinned in `frontend/package.json` and `package-lock.json`.
- The compiled, unminified CSS (about 58 KB) is embedded in `index.html` in `<style id="tailwind-build">`, at the end of `<head>`, after the page's own `<style>`: the position the CDN runtime used, so the cascade is unchanged.
- The theme moved verbatim to `frontend/tailwind.config.js`, together with a `safelist` for the four class names the page assembles at runtime.
- Build and check: `npm ci` (once), `npm run build:css`, `npm run check:css`, `npm run watch:css` in `frontend/`. See `frontend/README.md`.
- No React, Vite or other migration was started. The page, its layouts and its behaviour are unchanged: 27 of 27 screens were pixel-identical to the old version at 1280, 820 and 390 px.

**Deterministic sorting fix (backend, `advisor.service.ts`)**
- Four digest queries (topics, topic mastery, follow-up attempts, learning materials) now have a total sort order, with ties broken by `id`.
- Reason: the digest is hashed to decide whether the evidence is unchanged. Without a total order, Postgres could return rows in a different order and the same evidence got a different hash, causing a needless second Groq call. The Adaptive Learning "unchanged evidence → cached" check failed 2 of 4 isolated runs before the fix and passes 6 of 6 after.

**Other code changes (earlier in this branch, included in the checkpoint)**
- One word in `llm.service.ts`: `export` on `SHORT_ANSWER_EVAL_SYSTEM_PROMPT`, so the grading evaluation uses the real prompt.
- Three npm scripts in `backend/package.json`: `test:grading-eval`, `eval:grading` and `test:tailwind`.

## 4. Reproducibility of the embedded CSS (verified)
- **In place:** three consecutive `npm run build:css` runs left `index.html` byte-identical (SHA-256 `753bbc89…b85e`), and `npm run check:css` reports it up to date.
- **Clean room:** `index.html`, `package.json`, `package-lock.json`, `tailwind.config.js`, `scripts/` and `src/` were copied to an empty folder, the embedded block was deleted from the copy, then `npm ci` and `npm run build:css` were run. The result was **byte-identical** to the checked-in `index.html`. The scratch folder was removed afterwards.

## 5. Files

**Modified (tracked)**
- `frontend/index.html`: CDN script and inline config removed; embedded Tailwind block added
- `backend/src/services/advisor.service.ts`: deterministic ordering (10 lines)
- `backend/src/services/llm.service.ts`: one `export`
- `backend/package.json`: npm scripts
- `docs/PRE_TESTING_CHECKPOINT.md`, `docs/topic-exam/MASTER_COMPLETION_REPORT.md`: the Tailwind CDN risk updated
- `backend/prisma/proposed/v2/IN_MEMORY_VERIFICATION.md`: **generated** run-date stamp (see section 2)

**New (untracked), this Tailwind and checkpoint work**
- `frontend/package.json`, `frontend/package-lock.json`, `frontend/tailwind.config.js`, `frontend/src/tailwind.input.css`, `frontend/scripts/build-css.cjs`, `frontend/README.md`
- `backend/tests/v2/tailwindOfflineBrowser.minovaTest.ts` (offline suite, in the regression runner)
- `backend/scripts/tailwindParityCheck.cjs` (one-off comparison with the old CDN, needs a saved copy of it)
- `docs/CHECKPOINT_2026-11-10_TAILWIND_AND_REGRESSION.md` (this file)

**New (untracked), earlier in the same branch work (not part of this change)**
- Grading evaluation kit: `backend/scripts/gradingEvalHarness.ts`, `backend/tests/gradingEval.test.ts`, `backend/tests/gradingEval/`
- Question-bank review: `backend/content-drafts/final-test/buildReviewPack.cjs`, `docs/topic-exam/QUESTION_BANK_REVIEW_PACK.md`, `docs/topic-exam/QUESTION_REVIEW_WORKFLOW.md`
- Documents: `docs/PENDING_ITEMS_CHECKLIST.md`, `docs/PRE_TESTING_CLOSURE.md`, `docs/ai-comparison/FINAL_TEST_GRADING_EVALUATION_PLAN.md`, `docs/ai-comparison/grading-eval-local-baseline.md`, `docs/pilot/`

`frontend/package-lock.json` replaces a stray, nearly empty file of the same name. `frontend/node_modules` is installed locally and is git-ignored.

## 6. Known issues and remaining risks

1. **Course Exam UI timing sensitivity (documented, deliberately not changed).** In `backend/tests/v2/courseExamUi.test.ts` the check `PRACTICE: grading completes through the normal pipeline` waits for the result view to appear with `tickUntil(…, ms = 20000)`, a 20-second window that ticks the grading worker and polls the page. It failed once in the first full run of this task, with a full suite and several browsers running at once. At that moment the database showed the attempt `completed` and all four jobs `DONE`, so grading had finished and the page was late. It then passed 4 of 4 isolated runs and the final full run. It is intermittent and load-related, not related to the CSS. **The timeout was not increased:** lengthening it would hide a real slowdown. Investigate first (log the worker tick and the poll times on a slow run), then decide whether the cause is the poll interval, the worker tick, or the machine's load.
2. **First Adaptive Learning request after the sorting fix may call Groq once more.** The cache key is a hash that includes the order of the lists. Stored recommendations created before the fix used the old (unspecified) order, so their hash may no longer match. Each student and course can therefore trigger one extra Groq call the next time, within the existing limit of 3 new recommendations per student per hour. There is no data loss.
3. **New runtime-built class names need a safelist entry.** A build step cannot see a class assembled from a variable. The page has four, all safelisted. The offline suite fails if a new one appears or a new course accent or difficulty colour is added without being safelisted. A developer who adds Tailwind classes must run `npm run build:css`, or the suite fails on a stale build.
4. **Still loaded from the internet, with fallbacks:** Google Fonts (system fonts), the YouTube player (an "Open on YouTube" link), and Open Library book covers (no cover). Only Tailwind was removed as a dependency.
5. **The old CDN comparison cannot be repeated from the repository.** The one-off parity checks need a saved copy of the old CDN script and the old page. Their result is recorded in this file and in `frontend/README.md`; the permanent protection is the regression suite and the guard in section 3.
6. **`npm ci` needs the npm registry once** to install Tailwind (development machines only; nothing is needed at runtime).
7. **The checkpoint covers code, not documents or production.** It does not verify deployment, a hosted server, real AI providers, or the student pilot.

## 7. How to re-verify after any change
1. Run the fingerprint command in section 2. Same value: the checkpoint still holds.
2. Different value: run the full regression again (the runner is the list of 81 items in section 1). If you touched `index.html` classes, run `npm run build:css` first.
3. Update this file with the new counts and fingerprint, and state the date.
