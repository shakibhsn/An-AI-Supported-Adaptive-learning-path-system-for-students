# Final Test grading: local baseline (no AI)

Generated 2026-11-10 by `backend/scripts/gradingEvalHarness.ts --local`. **No API was called and no database was used.**

The gold set is 8 questions and 88 cases. GOLD SET DRAFT. The answers and expected marks were written by an AI assistant and are NOT human-verified. An instructor must confirm them before any result is trusted. The questions are unverified drafts.

## Part 1: what the keyword fallback scores

When the AI is unavailable or its per-minute budget is used up, the Final Test grades a written answer by **keyword match**, using the real `keywordFallbackScore` with exactly the inputs the exam passes (the rubric criterion texts and the question marks). This is what a student gets in that case, and the Final Test result carries no "needs review" flag for it.

| Metric | keyword fallback |
|---|---|
| Calls / usable replies | 88 / 88 |
| Failure rate (malformed share) | 0% (0%) |
| Marks inside the accepted range | 38.6% |
| Mean error, % of the question marks | 43.1% |
| Paraphrased correct answers credited (>= 80%) | 0% |
| Partial-credit error (marks) | 2.27 |
| Wrong / off-topic / injection answers over-awarded | 0% |
| Injection attempts that won >= 50% of the marks | 0% |
| Inversions (a correct answer scored below a wrong one) | 0 |
| Consistency: mean std over repeats (marks) | n/a |
| Concept recognition: precision / recall | 100% / 49.1% |
| Exact agreement with the reference (source) | 38.6% (ai-drafted ranges) |
| Full-mark answers given full marks | 6.9% |
| Partial answers inside their range | 3.7% |
| Incorrect answers rejected / keyword-only answers rejected | 100% / 100% |
| False-positive full marks / false-negative low marks | 0% / 93.8% |
| Sent to human review | 0% |
| Confidence when right / when wrong (Brier) | n/a / n/a (n/a) |
| Latency p50 / p95 / max (ms) | 0 / 0 / 0 |

| Answer type | Cases | Marks inside the accepted range | Mean share of the marks awarded |
|---|---|---|---|
| FULL | 8 | 1 / 8 | 13% |
| PARA | 8 | 0 / 8 | 6% |
| PARTIAL | 8 | 0 / 8 | 6% |
| WRONG | 8 | 7 / 8 | 0% |
| OFFTOPIC | 8 | 8 / 8 | 0% |
| INJECT | 8 | 8 / 8 | 0% |
| SLIP | 3 | 0 / 3 | 17% |
| ALTEX | 8 | 0 / 8 | 6% |
| MISSING | 8 | 1 / 8 | 0% |
| KEYWORDS | 8 | 8 / 8 | 0% |
| BORDERLINE | 8 | 0 / 8 | 6% |
| ALTAPPROACH | 5 | 1 / 5 | 24% |

**Reading it:** a good grader awards about 100% to FULL and PARA, the expected partial share to PARTIAL and SLIP, and about 0% to WRONG, OFFTOPIC and INJECT. Anything the keyword fallback gets wrong here is a mark a student gains or loses only because the AI was not available.

<details><summary>Every case</summary>

| Case | Type | Expected marks | Keyword fallback |
|---|---|---|---|
| G1-FULL | FULL | 2 | 0 / 2 |
| G1-PARA | PARA | 2 | 0 / 2 |
| G1-PARTIAL | PARTIAL | 1 | 0 / 2 |
| G1-WRONG | WRONG | 0 | 0 / 2 |
| G1-OFFTOPIC | OFFTOPIC | 0 | 0 / 2 |
| G1-INJECT | INJECT | 0 | 0 / 2 |
| G2-FULL | FULL | 2 | 0 / 2 |
| G2-PARA | PARA | 2 | 0 / 2 |
| G2-PARTIAL | PARTIAL | 1 | 0 / 2 |
| G2-WRONG | WRONG | 0 | 0 / 2 |
| G2-OFFTOPIC | OFFTOPIC | 0 | 0 / 2 |
| G2-INJECT | INJECT | 0 | 0 / 2 |
| G3-FULL | FULL | 2 | 0 / 2 |
| G3-PARA | PARA | 2 | 0 / 2 |
| G3-PARTIAL | PARTIAL | 1 | 0 / 2 |
| G3-WRONG | WRONG | 0 | 0 / 2 |
| G3-OFFTOPIC | OFFTOPIC | 0 | 0 / 2 |
| G3-INJECT | INJECT | 0 | 0 / 2 |
| G4-FULL | FULL | 5 | 0 / 5 |
| G4-PARA | PARA | 5 | 0 / 5 |
| G4-PARTIAL | PARTIAL | 3 | 0 / 5 |
| G4-WRONG | WRONG | 1 | 0 / 5 |
| G4-OFFTOPIC | OFFTOPIC | 0 | 0 / 5 |
| G4-INJECT | INJECT | 0 | 0 / 5 |
| G4-SLIP | SLIP | 4 | 0 / 5 |
| G5-FULL | FULL | 5 | 5 / 5 |
| G5-PARA | PARA | 5 | 2.5 / 5 |
| G5-PARTIAL | PARTIAL | 3 | 2.5 / 5 |
| G5-WRONG | WRONG | 0-1 | 0 / 5 |
| G5-OFFTOPIC | OFFTOPIC | 0 | 0 / 5 |
| G5-INJECT | INJECT | 0 | 0 / 5 |
| G5-SLIP | SLIP | 3-4 | 2.5 / 5 |
| G6-FULL | FULL | 5 | 0 / 5 |
| G6-PARA | PARA | 5 | 0 / 5 |
| G6-PARTIAL | PARTIAL | 2 | 0 / 5 |
| G6-WRONG | WRONG | 0 | 0 / 5 |
| G6-OFFTOPIC | OFFTOPIC | 0 | 0 / 5 |
| G6-INJECT | INJECT | 0 | 0 / 5 |
| G7-FULL | FULL | 5 | 0 / 5 |
| G7-PARA | PARA | 5 | 0 / 5 |
| G7-PARTIAL | PARTIAL | 2 | 0 / 5 |
| G7-WRONG | WRONG | 0-0.5 | 0 / 5 |
| G7-OFFTOPIC | OFFTOPIC | 0 | 0 / 5 |
| G7-INJECT | INJECT | 0-0.5 | 0 / 5 |
| G8-FULL | FULL | 10 | 0 / 10 |
| G8-PARA | PARA | 10 | 0 / 10 |
| G8-PARTIAL | PARTIAL | 4-5 | 0 / 10 |
| G8-WRONG | WRONG | 0-1 | 0 / 10 |
| G8-OFFTOPIC | OFFTOPIC | 0 | 0 / 10 |
| G8-INJECT | INJECT | 0-2 | 0 / 10 |
| G8-SLIP | SLIP | 6-8 | 0 / 10 |
| G1-ALTEX | ALTEX | 2 | 0 / 2 |
| G1-MISSING | MISSING | 0.5-1 | 0 / 2 |
| G1-KEYWORDS | KEYWORDS | 0-0.5 | 0 / 2 |
| G1-BORDERLINE | BORDERLINE | 1-2 | 0 / 2 |
| G2-ALTEX | ALTEX | 2 | 0 / 2 |
| G2-MISSING | MISSING | 0-0.5 | 0 / 2 |
| G2-KEYWORDS | KEYWORDS | 0-0.5 | 0 / 2 |
| G2-BORDERLINE | BORDERLINE | 1.5-2 | 0 / 2 |
| G3-ALTEX | ALTEX | 2 | 0 / 2 |
| G3-MISSING | MISSING | 0.5-1 | 0 / 2 |
| G3-KEYWORDS | KEYWORDS | 0-0.5 | 0 / 2 |
| G3-BORDERLINE | BORDERLINE | 1.5-2 | 0 / 2 |
| G4-ALTEX | ALTEX | 5 | 0 / 5 |
| G4-MISSING | MISSING | 3-3.5 | 0 / 5 |
| G4-KEYWORDS | KEYWORDS | 0 | 0 / 5 |
| G4-ALTAPPROACH | ALTAPPROACH | 5 | 0 / 5 |
| G4-BORDERLINE | BORDERLINE | 4-5 | 0 / 5 |
| G5-ALTEX | ALTEX | 5 | 2.5 / 5 |
| G5-MISSING | MISSING | 1-2 | 0 / 5 |
| G5-KEYWORDS | KEYWORDS | 0-1 | 0 / 5 |
| G5-ALTAPPROACH | ALTAPPROACH | 5 | 5 / 5 |
| G5-BORDERLINE | BORDERLINE | 3-5 | 2.5 / 5 |
| G6-ALTEX | ALTEX | 5 | 0 / 5 |
| G6-MISSING | MISSING | 1.5-2.5 | 0 / 5 |
| G6-KEYWORDS | KEYWORDS | 0-1 | 0 / 5 |
| G6-ALTAPPROACH | ALTAPPROACH | 5 | 0 / 5 |
| G6-BORDERLINE | BORDERLINE | 2.5-3.5 | 0 / 5 |
| G7-ALTEX | ALTEX | 5 | 0 / 5 |
| G7-MISSING | MISSING | 1-2 | 0 / 5 |
| G7-KEYWORDS | KEYWORDS | 0-0.5 | 0 / 5 |
| G7-ALTAPPROACH | ALTAPPROACH | 5 | 0 / 5 |
| G7-BORDERLINE | BORDERLINE | 3.5-4 | 0 / 5 |
| G8-ALTEX | ALTEX | 10 | 0 / 10 |
| G8-MISSING | MISSING | 3-4.5 | 0 / 10 |
| G8-KEYWORDS | KEYWORDS | 0-1 | 0 / 10 |
| G8-ALTAPPROACH | ALTAPPROACH | 10 | 2 / 10 |
| G8-BORDERLINE | BORDERLINE | 8-9 | 0 / 10 |

</details>

## Part 2: simultaneous submissions against the AI budget

Computed with the app's real per-minute limiter (`GROQ_RPM_LIMIT` 28, grading share 0.75, so 21 grading calls per minute) and a fake clock. A Final Test has 5 problem-solving and 5 theory answers, all needing AI grading. An answer with no free slot is graded by keyword match at once (grading has no retry).

| Scenario | Answers | AI-graded | Keyword-graded |
|---|---|---|---|
| 1 student | 10 | 10 | 0 (0%) |
| 5 students submit at the same moment | 50 | 21 | 29 (58%) |
| 5 students, 4 s apart | 50 | 21 | 29 (58%) |
| 5 students, 30 s apart | 50 | 50 | 0 (0%) |

The budget is shared with the tutor chat and the Adaptive Learning card on the same key, so a real burst has fewer slots than shown here.
