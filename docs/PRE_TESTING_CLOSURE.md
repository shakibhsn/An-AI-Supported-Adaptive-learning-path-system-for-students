# Pre-testing closure

2026-11-09, branch `feature/uiu-syllabus-alignment`. This follows `docs/PRE_TESTING_CHECKPOINT.md`.

**Not done today:**
- no migrations, account changes, imports, verification or publication;
- no grant changes, real AI calls, provider changes, deletions or backups;
- no commits or deployments;
- the frontend is unchanged.

**Done:** local tests, code inspection, read-only database queries and documentation.

**Verdict: NOT READY** for a pilot that includes the Topic Final Test.
- There are no published questions.
- Human review needs a second person who doesn't exist yet.
- The fresh backup is not taken.

A supervised pilot **without** the Final Test (login, Adaptive Learning, materials, tutor, Easy/Medium/Hard) is **ready with limitations** once the fresh backup is taken (section 6).

## 1. Full regression

**Historical record (2026-11-09), superseded.** The current verified checkpoint is 81 items and 3,083 checks (2026-11-10): see `docs/CHECKPOINT_2026-11-10_TAILWIND_AND_REGRESSION.md`. This section describes the earlier run, after the `ADAPTIVE_PROVIDER` test fix. No test was removed or weakened.

| Item | Result |
|---|---|
| Rows in the run | **79**, every one exit code 0: typecheck, 76 test suites, migration verification, mutation check |
| Type check (`tsc --noEmit`) | exit 0, no errors |
| Test suites | **76 / 76 passed: 2,900 checks passed, 0 failed.** That covers 20 unit, 15 database, 9 browser/UI, 18 v2 in-memory PostgreSQL, and 14 `minova_test`/Chromium end-to-end suites. |
| New `sessionExpiry` suite | 11 / 11 |
| Suites that failed last time from `ADAPTIVE_PROVIDER` leakage | all pass in the full run: `integration` 69, `adaptiveLearning` 58, `geminiFallback` 56 |
| Migration verification (`verifyV2InMemory`) | 90 / 90 |
| Mutation check (`mutationCheckV2`) | **23 / 23 deliberate defects caught**, 0 problems |

**Not run:**
- `tests/v2/prismaAdapter.rehearsal.ts`: it targets the protected restore-check database, so I deliberately excluded it. Its `minova_test` twin (`v2:adapter`, 12/12) ran.
- No real AI provider was contacted: all AI calls in the tests are mocks.

No regressions were found, so no code was changed.

## 2. Question bank review preparation

The full pack is `docs/topic-exam/QUESTION_BANK_REVIEW_PACK.md`, generated read-only by `backend/content-drafts/final-test/buildReviewPack.cjs`. It contains:
- the status of every topic;
- every outline-unconfirmed question;
- the 7 ambiguous and 8 short-answer questions, each with its stem and model answer in full;
- the reviewer checklist.

Every question is AI-drafted and **UNVERIFIED**; none is in `studyguard`.

| Item | Count |
|---|---|
| Topics / questions | 57 / 1,140 (each topic: 15 problem-solving + 5 theory) |
| Outline-unconfirmed, scanner count | 209 |
| Outline-unconfirmed, **precise** (course + topic + subtopic) | **177** |
| Possibly ambiguous | 7 (5 because of the word "some", 2 with no explicit task word) |
| 10-mark problems with a short model answer | 8 |
| Questions with no flag | 951 |

**Correction to the 209 count.** The scanner matched subtopic names as substrings across all courses. The 32 extra flags were false positives:
- DSA Arrays, Linked Lists and Trees: "Insertion", "Deletion", "Searching", "Search";
- CA I/O Organization: "Interrupts".

They are listed in the pack, marked "substring only". The reviewer's real IN/OUT decisions cover **177** questions.

**Topics that can reach the minimum (5 problem-solving + 5 theory) after approval:**
- **33 topics, band A:** at least 5 + 5 questions carry no flag, so a normal review pass reaches the minimum.
- **24 topics, band B:** the drafts contain 5 + 5, but reaching it needs 1–4 flagged *theory* questions accepted (or replacements written), because every topic has exactly 5 theory drafts. Band B topics:
  - **CA:** Cache Memory; Computer Organization Fundamentals; CPU Organization; Instruction Set Architecture; Number Systems; Performance and Parallelism.
  - **DBMS:** Concurrency Control; ER Model; Indexing.
  - **DSA:** Graphs; Queues; Trees.
  - **OOP:** Access Modifiers; Interfaces; Polymorphism.
  - **OS:** OS Fundamentals; Processes; Synchronization; Threads; Virtual Memory.
  - **SPL:** Data Types; Dereferencing; Pointers; Structures.
- **0 topics, band C.**

Two band B topics are harder than the rest:
- **DBMS Concurrency Control:** all 20 questions are outline-unconfirmed (locking, 2PL, deadlock, timestamps). The whole topic depends on one decision: does the course outline teach these?
- **OS Fundamentals:** only 4 clean problem-solving questions and 1 clean theory question.

**The minimum isn't enforced in code.** `exam.service.ts` blocks a Final Test only when *zero* questions are eligible; otherwise it serves up to 5 + 5. So the operating rule is: **publish a topic's questions only when its full 5 + 5 is verified, as one set.** No code change was made.

**Human reviewer checklist.** See the pack. It's the same 8 per-question checks as the in-app checklist, plus a per-topic gate before publishing. The reviewer must be a different person from the author.

## 3. Security review: session lifetime and logout

### Current behaviour
- **Login:** issues a stateless JWT (HS256, `jsonwebtoken` 9.0.3). The lifetime is `JWT_EXPIRES_IN`: the default is 7 days, and invalid values fall back to 7 days (11 tests).
- **Token storage:** the page keeps the token in `localStorage` (`adaptive_learning_path_token`).
- **Logout:** `POST /logout` only returns a message. The page discards its copy. **The server never invalidates a token.**
- **Password change:** doesn't end the user's other sessions.
- **Roles:** read from the database on every request (`getRole`, `requireDeveloper`, `requireContentRole`), so removing a role takes effect immediately. This is a mitigation already in place.

### Remaining risk without server-side invalidation
A token copied before logout keeps working until it expires. It can be copied from `localStorage` on a shared computer, by browser malware, or through a future XSS bug. Whoever holds it can act as that student until expiry: read their results, start or submit assessments, and change their password (that also needs the current password, so the account itself can't be taken over that way).

For a Developer account the impact is larger: a stolen token gives question-bank and grant powers until it expires, unless the role is removed.

No flaw was found in token *validation* itself: the signature is checked, and expired and malformed tokens are rejected (tested).

### Is 12 hours acceptable for a supervised pilot?
**Yes, as a temporary mitigation**, under these conditions:
- the pilot is supervised and short (one ~90-minute session per day);
- 5 known students; students use their own devices or the supervisor clears browser data on shared machines;
- Developer accounts log in only on the owner's own computers;
- the owner can rotate `JWT_SECRET` as a kill switch (restarting with a new secret ends every session at once).

12 hours covers a full lab day without forcing a re-login mid-session, and it cuts the exposure window from 7 days to 12 hours. It is **not** acceptable for unsupervised or production use: there, `tokenVersion` (or a deny-list) is needed.

Setting it is a one-line `.env` change: `JWT_EXPIRES_IN=12h`, then restart. That's a configuration change, so it waits for your approval.

### Proposed `tokenVersion` migration: compatibility and rollback

```sql
ALTER TABLE "User" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
```

| Aspect | Assessment |
|---|---|
| Data safety | Additive. No existing row or column changes. |
| Lock and duration | On PostgreSQL 11+ (installed: 17), a constant default is a metadata-only change. It's instant, with no table rewrite and a brief exclusive lock. |
| Existing tokens | They have no `tv` claim. **Decide before coding:** treat a missing `tv` as 0 (nobody is logged out at deploy time; recommended) or reject it (everyone logs in again once). |
| Behaviour change | `requireAuth` changes from synchronous (signature only) to one database read per request, or one per user every ~30 s with a cache. Today auth works even when the database is down; afterwards, a database outage makes every request fail. That outage must map to **503, not 401**, otherwise the page logs students out during an outage. |
| Cache | A 30 s cache delays logout by up to 30 s in a single process; clear the entry on logout so it's immediate. Running several server instances would need a shared cache. Today there is only one. |
| Tests | Suites that sign tokens directly keep working only if a missing `tv` is accepted. Any test that mocks `requireAuth` as synchronous needs updating. |
| Rollback | Revert the code first, then (optionally) `ALTER TABLE "User" DROP COLUMN "tokenVersion";`. Dropping the column while the new code still runs would break every authenticated request, because Prisma selects the column. Leaving the unused column after a code rollback is harmless. Rollback loses only the counters. |
| Procedure | The same as earlier migrations: fresh backup and restore-check, rehearsal on the copy, then apply. Needs approval. |

## 4. Backup preparation

**Existing tooling:** `backend/scripts/backupAndVerifyDev.ts`. Its core logic is unit-tested with fakes (`backupCore`, `backupGuards` suites).
- It reads the source only, inside a READ ONLY, REPEATABLE READ snapshot that `pg_dump` also uses.
- It never overwrites a file and never drops anything.
- It restores into a **new** database named `minova_restore_check_<date>_<time>`.

**Latest verified backup:** `studyguard__pre-m6__2026-11-08T14-33-06-806Z.dump`, restore-checked into `minova_restore_check_20261108_143306`.
- All checks passed: 45 tables, 4,220 rows, content checksums identical.
- It predates M6 and today's app use, so it's **stale for the pilot**.

**Preflight today** (no connection, nothing written): passed.
- Target: `studyguard` on localhost.
- Tools: PostgreSQL 17.
- Would write `E:/trimester 12/fydp 2/db-backups/studyguard/studyguard__pre-pilot__<timestamp>.dump`.

### Exact commands, to run after approval
```bash
cd "E:/trimester 12/fydp 2/An AI-Supported Adaptive Learning Path System for Students/backend"
# 1. Show the validated target again (touches nothing):
npx tsx scripts/backupAndVerifyDev.ts --source=studyguard --preflight --label=pre-pilot
# 2. Back up + restore-check into a NEW scratch database (one command; non-zero exit unless every check passes):
npx tsx scripts/backupAndVerifyDev.ts --source=studyguard --confirm --label=pre-pilot
```
What step 2 runs, in order (the equivalent manual commands, for reference only):
```text
pg_dump.exe -h localhost -U <user> -Fc --snapshot=<exported snapshot> -f "<backup dir>/studyguard__pre-pilot__<ts>.dump" studyguard
pg_restore.exe -l <file>                                   # integrity: lists the archive
CREATE DATABASE minova_restore_check_<YYYYMMDD>_<HHMMSS>    # must not exist yet
pg_restore.exe -h localhost -U <user> -d minova_restore_check_<...> --no-owner <file>
```

### Checks it must report (`<file>.report.json`, `allChecksPassed: true`)
| Check | Meaning |
|---|---|
| `targetVerified` | The connection really is `studyguard` |
| `backupNonEmpty` | Dump is larger than 1 KB (the last one was ~650 KB) |
| `backupListable` | `pg_restore -l` lists TABLE DATA entries |
| `.sha256` sidecar | Written. Re-check it after every copy. |
| `restoreMatchesSource` | Every table's row count, all columns, indexes, constraints, the migration history (13 migrations) and per-table content checksums are identical between the source snapshot and the copy |
| `sourceChangedDuringRun` | Informational only. Live app use may change the source; the snapshot keeps the dump consistent anyway. |

Afterwards, also confirm by eye: the latest migration is `20261114090000_testing_topic_final`, and the counts match the read-only audit (57 topics, 2,134 practice questions, 200 active materials).

### Storage recommendation
- **Current state:** backups sit on the same PC (`E:/…/db-backups`), next to the database. That protects against a bad migration or a mistake, **not** against disk failure, theft or ransomware.
- **Copy off the machine:** after each verified backup, copy the `.dump`, `.sha256` and `.report.json` to an **encrypted** external drive, or a private university cloud folder inside an AES-256 archive (for example 7-Zip with a strong passphrase kept separately). The dump contains student names, emails and password hashes.
- **Never** put a dump in the git repository or in a shared or public link.
- **Retention:**
  - keep the last 3 daily pilot backups, plus every pre-migration backup;
  - re-verify the SHA-256 after copying;
  - do a restore-check at least once per pilot week.
- **Scratch databases:** each `--confirm` run creates one more `minova_restore_check_*` database (12 exist now). Deleting old ones needs your approval; `minova_restore_check_20261108_143306` stays.

## 5. Testing grant audit (read-only)

The audit ran inside a READ ONLY transaction on `studyguard` at 2026-11-09 17:28 UTC. Students are anonymised.

| # | Type | Course / topic | Level | Created (UTC) | Expires (UTC) | Used | Retired course exam? |
|---|---|---|---|---|---|---|---|
| 1 | COURSE_EXAM | OOP (whole course) | — | 11-07 19:16 | **11-07 20:16 (expired)** | never (0/1) | **Yes** |
| 2–11 | TOPIC_ASSESSMENT | CA, one grant per topic: Computer Organization Fundamentals, Number Systems and Data Representation, Digital Logic and Boolean Concepts, CPU Organization, Instruction Set Architecture, Memory Hierarchy, Cache Memory, I/O Organization, Pipelining, Performance and Parallelism | MEDIUM | 11-07 19:22 | **11-08 19:22 (expired)** | never (0/1 each) | No |

**What the audit found:**
- All 11 belong to **one** student (S1, not a Developer).
- All were granted by a different account.
- All have a reason that reads as testing.
- None has any attempt or listed question.
- There are no ExamConfig overrides.

**Correction to the checkpoint:**
- "11 active grants" counted the stored `status = ACTIVE`. **In fact all 11 have expired.** The server checks expiry when a grant is used (`OVERRIDE_EXPIRED`), and the Developer monitor shows them as EXPIRED, so **none can start a session now**.
- Grant #1 is for the retired course-wide exam. The student page hides course-exam sessions unless a hidden flag is set.

**Still needed?** No. They were setup or smoke-test grants that were never used.
- Leaving them is harmless.
- One caveat: **"Extend" revives an expired, unused grant.** A Developer shouldn't extend these by mistake.
- Revoking them would only tidy the monitor, and it needs your approval. I changed nothing.

## 6. Pilot readiness

### The five-student scenario, checked against the code
| Step | Matches the implementation? |
|---|---|
| Log in; course page; Adaptive Learning card | Yes. The card uses Groq (`ADAPTIVE_PROVIDER=groq`) and always shows the result-based insights. **Each new recommendation is a real Groq call** (at most 3 per student per hour; unchanged evidence reuses the stored one). |
| Materials (StudyGuard timer); tutor question | Yes. The tutor uses Groq. |
| Easy assessment, then review answers | Yes. Covered by the assessment and review suites. |
| Granted Final Test testing session | **Blocked.** Testing sessions use the same bank-only question pool, and the bank is empty, so the student would see "not enough eligible questions". This step needs published questions first. |
| Feedback form | A form structure exists in the checkpoint; the form itself isn't created. |
| Grant test cases 1–5 | Yes, for Easy/Medium/Hard. Case 3 (Final Test) has the same block as above. |

### Tasks that can be completed today (no approval needed, nothing changes data)
- [x] Full regression, review pack, security, backup and grant reviews (this document).
- [ ] Owner reads the review pack and decides on DBMS Concurrency Control (outline IN or OUT).
- [ ] Prepare the feedback form (Google Form or paper) from the checkpoint structure.
- [ ] Write the pilot-day run sheet: who supervises, which computer, how to watch the server log.

### Tasks requiring a second human reviewer
- Verify each question, decide IN/OUT of outline for the 177 precise items, fix the 7 ambiguous stems, and expand the 8 short answers.
- Write replacement theory questions where one is rejected (theory has zero spare per topic).
- Confirm the 5 + 5 per topic, then publish each topic's set together.

### Tasks requiring your approval
1. **Fresh `studyguard` backup and restore-check** (section 4). Required before any pilot.
2. Set `JWT_EXPIRES_IN=12h` for the pilot (config only).
3. A second Developer/reviewer account (a real person).
4. Import the 1,140 drafts into `studyguard` **as DRAFT**.
5. Publication of reviewed topics.
6. Real Groq usage during the pilot (tutor, grading, Adaptive Learning). That's expected, but it's real usage on the current key (about 21 AI-graded answers per minute).
7. Optional:
   - revoke the 11 expired grants (cosmetic);
   - delete old scratch databases;
   - the `tokenVersion` migration (after the pilot is fine);
   - ~~a pinned Tailwind/CDN fix~~ (done 2026-11-10: Tailwind 3.4.17 compiled locally, see frontend/README.md).

### Tasks that should wait until after tomorrow's frontend work
- Re-run the browser suites (`finalTestBrowser`, `studentPortalBrowser`, the UI and accessibility suites) against the new React/Vite frontend. They target today's `index.html`.
- ~~Self-hosted Tailwind~~ (done 2026-11-10, owner-approved; the campus-network risk for Tailwind is gone. Fonts and the YouTube player remain external.)
- Consider moving the token out of `localStorage` to an httpOnly cookie when the new frontend is built; that pairs well with `tokenVersion`.
- The `tokenVersion` migration and server-side logout. The pilot can use the 12-hour mitigation.
- A final end-to-end dry run with 1 test student on the new frontend before the 5-student session.
