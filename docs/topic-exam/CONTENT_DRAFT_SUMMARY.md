# Draft worked solutions - OS, CA, DBMS (UNVERIFIED; owner decision 4)
Content only. **Nothing was imported, seeded or written to any database; no question, historical attempt or `src/` file was changed; nothing is VERIFIED or PUBLISHED; nothing staged or committed.**

| Course | Problem-Solving questions | Drafted | Remaining | Completion | State |
|---|---|---|---|---|---|
| OS | 54 | 54 | 0 | 100% | DRAFT COMPLETE, UNVERIFIED, awaiting review |
| CA | 60 | 60 | 0 | 100% | DRAFT COMPLETE, UNVERIFIED, awaiting review |
| DBMS | 60 | 60 | 0 | 100% | DRAFT COMPLETE, UNVERIFIED, awaiting review |
| **Total** | **174** | **174** | **0** | **100%** | none verified, none published |
Per-topic counts: `backend/content-drafts/DRAFT_SUMMARY.json`.

## Where and how
- Drafts: `backend/content-drafts/<course>/workedSolutions.draft.json` (one entry per question, keyed by the exact existing question text, so the existing question-to-solution relationship is preserved). Hand-authored sources: `src_*.json`. Build: `node content-drafts/build.cjs`. Checks: `node content-drafts/validateDrafts.cjs`.
- **Deliberately outside `src/`**, so the running app cannot load or show them. Promoting a reviewed draft into `src/data/courses/<c>/workedSolutions.json` (as OOP/SPL/DSA already are) is a separate step needing your approval.
- Each entry has: explanation, step-by-step solution, worked example, final answer for calculation questions (45 of 174), and marking criteria.
- **Marking criteria** are taken from each question's existing `expectedConcepts` and the marks split so they sum to the question's `maxScore` (5). Partial credit within a criterion is the marker's discretion. They were not invented independently.

## Checks run (all passed)
Every question covered exactly once; all marked UNVERIFIED; at least 3 real steps each; marks sum to maxScore; no placeholder text in prose; no verified/instructor-approved claim; no two identical solutions. Calculation answers (FIFO/LRU/OPT fault counts, SRTF, Round Robin, paging, first/best fit, Amdahl, IEEE 754, etc.) were computed by script or traced, not guessed.

## Items for the reviewer
- CA #52 (no-forwarding stalls): answer depends on whether the register file can write and read in the same cycle (2 vs 3 stalls); the course convention must be confirmed. Flagged in the draft as `reviewerNote`.
- OS #47 (OPT fault count): 11 faults; trace checked by script.
- CA #17 (K-map) has two equally minimal answers; both are given.
- Existing question wording was left unchanged even where an `expectedConcepts` line is loose.
- Several answers rely on textbook conventions (for example 5-stage pipeline, 3-cycle single-bus datapath); a subject-matter reviewer should confirm they match the course material.

## Not done (needs your separate approval)
Reviewing/verifying, promotion into `src/`, import to any database, publishing, commit.
