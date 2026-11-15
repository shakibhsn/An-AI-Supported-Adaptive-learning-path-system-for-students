# Final Test question review workflow

2026-11-09. This is a plan and a set of templates. **No question has been imported, verified or published**, and no account was created.

**Principle:** a question reaches students only after a human has checked it and someone has explicitly published it. All 1,140 current questions are AI-drafted and **UNVERIFIED**. AI-drafted content is never recorded as human-approved.

## 1. The lifecycle the app enforces

```
DRAFT (imported) -> VERIFIED (a human reviewer approves it) -> outline status IN_OUTLINE (with a week reference) -> PUBLISHED (an explicit action)
```

| Rule | Where it is enforced |
|---|---|
| The question's author cannot verify it (`SELF_REVIEW`) | `questionBank.service.ts`, on the server |
| The only exception is an Admin-approved, audited "verifier exception". It is **off** (`VERIFIER_EXCEPTION_ENABLED` is not set) and is forced off in production. | Server. Not to be enabled without your approval. |
| Only VERIFIED + PUBLISHED + IN_OUTLINE versions of ACTIVE questions of that topic are ever served | `exam.service.ts`, with `FINAL_TEST_SOURCE=bank` and no legacy fallback |
| Verification, outline changes and publication are written to the audit log | Question bank service |

## 2. The "no second Developer account" decision

You decided a second Developer account is not required at this stage. Nothing was created. What that means in practice:

- **Everything up to review can proceed:** import as DRAFT (after approval), reviewer pack, offline review.
- **The app records the importing account as the author of every imported question.** At the moment there is exactly one Developer account. Whoever imports under it becomes the author of all 1,140 questions, so **that same account can never verify them in the app.**
- So **no question can become VERIFIED in the app until a different account exists**, or the audited exception is switched on. The app can't be told that a person outside it reviewed a question.
- Neither a second account nor the exception is created or enabled here. This isn't a blocker for a pilot without the Final Test, and it stays a blocker for any pilot with it.
- **Practical consequence:** do the human review **offline first** with the templates below, so the effort isn't wasted. Enter the decisions in the app once a verifier account exists.

## 3. Roles

| Role | Does | Must not |
|---|---|---|
| **Author** (the importing Developer account) | Imports drafts; fixes questions the reviewer sends back | Verify their own questions |
| **Reviewer** (a human subject-matter person, not the author) | Checks every item; decides IN or OUT of outline | Approve in bulk without reading |
| **Publisher** (an authorised Developer) | Publishes a whole topic set once it is complete | Publish a partial topic |

## 4. Steps

0. **Preparation (done):** the drafts, the review flags (`QUESTION_BANK_REVIEW_FLAGS.md`) and the reviewer pack (`QUESTION_BANK_REVIEW_PACK.md`).
1. **Owner decisions first:**
   - Is DBMS Concurrency Control in the outline (locking, 2PL, deadlock, timestamps)?
   - Are the other 177 outline-unconfirmed questions IN or OUT? The pack lists them per course.
2. **Practise on `minova_test`:** the reviewer verifies, sets the outline status and publishes a few questions there, so the real run is familiar. This touches no real data.
3. **Import as DRAFT (needs your approval):** into `studyguard`, after a fresh backup and restore-check. The 7/7 import rehearsal already passed on in-memory PostgreSQL.
4. **Review in groups, group A first** (30 topics where 5 problem-solving + 5 theory questions carry no flag and no topic-level outline decision is pending), then group B (23 topics that need flagged theory questions accepted or replaced). Group C (4 topics) waits for the owner's topic-level outline decision. *(Corrected 2026-11-11: the earlier 33 / 24 split missed the topic-level decisions; see section 8.)*
5. **For every question:** apply the checklist in section 5 and record the decision (section 6).
6. **Topic gate:** a topic is ready only when it has **at least 5 problem-solving and 5 theory questions VERIFIED and IN_OUTLINE**, with a spread of subtopics.
7. **Publish the whole topic set together** (needs your approval). The app does not enforce 5 + 5 itself. It blocks a Final Test only when no question is eligible, so one published question would give students a one-question test.
8. **After publishing:** run the read-only audit script and confirm the topic shows its question count. Take one test student through a testing grant before real students.

**Theory has zero spare.** Every topic has exactly 5 theory drafts, so rejecting even one leaves the topic short until a replacement is written, reviewed and verified.

## 5. Per-question checklist

It matches the in-app checklist.

1. **Stem correct:** clear, solvable, university level, all needed data given, no contradictions, the task is explicit.
2. **In outline:** the topic and subtopic are taught in this course. Record the week, or reject.
3. **Solution correct:** re-solve independently and check every number. (795 numeric answers were recomputed by code. That is a code check, not a human review.)
4. **Rubric sums to the marks, and each criterion is observable and fair.**
5. **Rubric criteria are self-contained (new).** The AI grader sees only the criterion texts, never the model answer. Of the 3,291 draft criteria, 66% are three words or fewer and 144 are bare part labels such as `(a) 2 and 0`. For each criterion ask: *could a marker who has not seen the model answer tell what a correct response must contain?* If not, rewrite it, for example `(a) 2 stall cycles and 0 with forwarding, with the reason`. This also matters for the keyword fallback, which matches the criterion text against the student's wording.
6. **Difficulty appropriate:** 5-mark is MEDIUM (about 9 minutes), 10-mark is HARD (about 18), theory is 2 marks (about 3).
7. **No duplicate** of another bank question or of a practice question.
8. **Time reasonable** for a student at pass level.
9. **No answer leak** in the stem.
10. **Code questions** are non-executable (trace, output, design). Code execution stays disabled.

**Flag-specific work (all listed in full in the pack):** make the task explicit in the 7 ambiguous stems; expand the 8 short model answers on 10-mark problems; decide IN or OUT for the 177 outline-unconfirmed questions.

## 6. Decision record (copy for offline review)

One row per question. Keep the file with the pack; the app's audit log records the final in-app actions.

| Question (course > topic #n) | 1 Stem | 2 Outline (IN week / OUT) | 3 Solution | 4 Rubric | 5 Self-contained | 6 Difficulty | 7 No duplicate | 8 Time | 9 No leak | Decision (APPROVE / FIX / REJECT) | Note | Reviewer | Date |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | | | | | |

Per topic:

| Topic | Problem-solving approved | Theory approved | Subtopic spread OK | Flags resolved | Ready to publish (yes / no) | Reviewer | Date |
|---|---|---|---|---|---|---|---|
| | | | | | | | |

## 7. Controls
- **Never** bulk-verify or bulk-publish. Verification is per question and publication per topic set.
- **Never** mark AI-generated content as human-approved, and never use the verifier exception to get topics published faster.
- **Never** import the 2,134 practice questions into the Final Test bank.
- **Keep** `FINAL_TEST_SOURCE=bank`. It is the default, and `FINAL_TEST_SOURCE` is not set in the environment file.
- **Changed a question after approval?** Edit it as a new version. Verification applies to a specific version.

## 8. Workflow report, 2026-11-11 (the equivalent of `QUESTION_REVIEW_WORKFLOW_REPORT.md`)

**Status:** 1,140 drafts, **0 imported, 0 verified, 0 published, 0 of 57 topics eligible.** Nothing below changed the database or the original question files (`content-drafts/final-test/drafts/ALL_DRAFTS.json` and the per-course files are untouched).

### 8.1 New tools for the reviewer (built and tested; no data changed)

| Tool | What it gives | Where |
|---|---|---|
| Question inventory | One record per draft: id, stem fingerprint, outline status, flags, duplicate check, review status `NOT_REVIEWED`, `publicationEligible: false`, blockers | `backend/content-drafts/final-test/drafts/INVENTORY.json` (`node content-drafts/final-test/buildInventory.cjs`) |
| Review decision sheet | One row per draft with EMPTY human columns (reviewer, decision, outline week, stem / solution / rubric checks, note). Opens in Excel. | `drafts/REVIEW_DECISION_SHEET.csv` |
| Coverage and gaps report | All 57 topics: eligible vs draft counts, groups A / B / C, worst-case gaps | `QUESTION_COVERAGE_AND_GAPS_REPORT.md` |
| Import dry run | What a real import would do, per question, inside a READ ONLY transaction | `QUESTION_IMPORT_DRY_RUN_REPORT.md` |
| Developer console: eligibility line | Every version row says in plain words why students cannot get it yet (not verified by a second reviewer / outline not decided / out of outline / not published / archived), or that they can | Developer console > Question bank |
| Developer console: review history | Per version: author, every review (time, reviewer, decision, reason, unchecked checklist items), outline reference. API `GET /api/dev/question-bank/versions/:id/reviews` (Developer / Admin only; 404 for students) | Developer console > Question bank > "Review history" |
| Developer console: topic readiness matrix | All topics of the course, including topics with no questions at all: theory and problem-solving published, how many still missing for 5 + 5, verified-not-published, unverified | Developer console > Readiness |

`SELF_REVIEW` is still enforced (tested again: the author's verify attempt is refused). Tests: `tests/v2/reviewWorkflowConsole.minovaTest.ts` 13/13, `tests/v2/finalTestDraftImportPlan.db.test.ts` 21/21.

### 8.2 Groups (corrected)

- **Group A, 30 topics:** normal review with the section 5 checklist. Each has at least 5 theory and 5 problem-solving drafts with no flag.
- **Group B, 23 topics:** 38 flagged theory drafts must be accepted or replaced (the list, with draft suggestions, is in `QUESTION_COVERAGE_AND_GAPS_REPORT.md`, "Group B").
- **Group C, 4 topics (owner decision first):** CA Digital Logic and Boolean Concepts, CA I/O Organization, DBMS Concurrency Control, DSA Hashing. Also DSA Graphs > Shortest Path at subtopic level.

### 8.3 Flags found by the inventory, with draft suggestions (NOT applied; the reviewer decides)

**Wording (7 flagged).** On reading each stem, none is actually ambiguous. Two are scanner false positives (the stem says "say whether", which the scanner did not treat as a task word). The other five use "some" in a natural sense:

| Draft | Flag | Reading | Optional edit (only if the reviewer wants it) |
|---|---|---|---|
| OOP-abstract-classes-15 | no task word | false positive: "For each ... say whether" is the task | none |
| OOP-inheritance-02 | no task word | false positive, same pattern | none |
| DBMS-concurrency-control-10 | "Some" | "Some DBMSs use lock timeouts..." is context, the task is explicit | none (also in Group C: the topic itself needs an outline decision) |
| DSA-graphs-04 | "some" | (c) "if some edge weights are negative" is precise | none |
| OOP-abstract-classes-04 | "some" | "some vehicles can also fly" describes the design scenario | optionally "Planes and flying cars can fly; so can some animals (e.g. a Bird class)" |
| OS-file-systems-08 | "some" | "create file A (with some content)" | optionally "(non-empty)" |
| OS-synchronization-10 | "some" | "in some order": the final value (5 - 7 + 4 = 2) does not depend on the order | optionally "(in any order)" |

**Short model answers on 10-mark problems (8 flagged):** CA-cache-memory-02, CA-computer-organization-fundamentals-09, CA-memory-hierarchy-02, DSA-arrays-05, DSA-stacks-04, OS-cpu-scheduling-03, OS-synchronization-06, SPL-data-types-15. Each model answer is 176 to 215 characters, but each one gives every final value, and each draft also has a worked solution (which the Final Test grader receives as part of the reference). All 8 were re-derived during this review and the values are correct. *That is an AI check, not a human verification.* Suggestion: keep the values. The reviewer may add one line of method per part, for example "(a) AMAT = hit time + miss rate x miss penalty". The reviewer still re-solves each one under checklist item 3.

**Practice duplicates (from the dry run):** OS-memory-management-16 and OS-processes-18 have exactly the same text as a practice question of their topic. Students may already have seen the answer, so they should be **replaced**, not imported. Both are theory items, and theory has zero spare, so OS Memory Management and OS Processes each need one new theory question before they can reach 5 + 5. OOP-static-members-16 is close to a practice question (similarity 0.63). The reviewer should check that it does not reveal that practice answer.

**First-time subtopics (48 drafts):** no older item exists to compare with, so these need a careful read rather than a skim.

### 8.4 Who can verify (blocker)

There is still **no legitimate verifier** in the app. The only DEVELOPER account would be the author of every imported question (`SELF_REVIEW`), there is no ADMIN account, and the verifier exception is off. The options, with their risks, are in `REVIEWER_AUTHORIZATION_OPTIONS.md`. None was carried out. The offline review with `REVIEW_DECISION_SHEET.csv` can start now.
