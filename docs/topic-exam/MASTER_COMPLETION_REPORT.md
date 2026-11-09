# Master Completion Report

Prepared 2026-11-09 on branch `feature/uiu-syllabus-alignment`. Nothing was committed, pushed, deployed, verified or published. No real Groq or Gemini call was made. No student account was created or changed. The `studyguard` database and the `minova_restore_check_20261108_143306` database were not modified.

Every measurement below was taken on this development PC with a local PostgreSQL and a **mock** AI provider. A hosted server will give different numbers.

---

## 1. Summary

| Area | Status |
|---|---|
| Final Test question bank | **Drafted for all 57 topics: 1,140 questions.** All DRAFT / UNVERIFIED, none imported into a real database. A different reviewer must verify them before anything is published. |
| Groq | Integrated and hardened, tested **with mocks only**. Final Test grading capacity on the current key is the main limit (section 4). |
| Gemini | **Not enabled and not verified.** The code exists but `GEMINI_ADVISOR_ENABLED` is not set and no verification record exists. It must not be described as working. |
| DB / backend stability | Hardened. 503 when the database is down, DB health check, concurrency guards tested, indexes adequate. |
| Load (10 / 30 / 50 / 100 students) | **All four stages passed** locally with mock AI: 0 errors, 0 timeouts. Login is slow at 100 simultaneous logins (p50 9.6 s). |
| Security | No critical issue found. Error detail leak, per-IP lockout of campus classes and the blocking password hash were fixed. Logout does not revoke tokens (needs a schema change: approval). |
| Browser / UX | Real-Chromium suites cover student, developer, Final Test, grants, timer and layouts. The new portal suite passes 39/39 and found one real layout bug (fixed). |
| Pilot readiness | **Ready for a supervised 5-student pilot** after the approvals in section 11. Not yet for 30+ (see section 9). |
| Production readiness | **Not ready.** Questions are unverified, there is no hosting decision, no off-site backups and no alerting. |

---

## 2. Question bank (§1)

**Counts:** 57 of 57 topics drafted, **1,140 questions**. That is 855 problem-solving (513 × 5-mark MEDIUM, about 9 min; 342 × 10-mark HARD, about 18 min) and 285 short-theory (2 marks, 3 min). Each topic has 9 + 6 problem-solving questions and 5 short-theory questions, and every planned subtopic has at least one question.

| Course | Topics | Problem solving (5 / 10) | Short theory | Numeric answers recomputed |
|---|---|---|---|---|
| CA | 10 | 150 (90 / 60) | 50 | 211 |
| DBMS | 10 | 150 (90 / 60) | 50 | 107 |
| DSA | 8 | 120 (72 / 48) | 40 | 144 |
| OOP | 10 | 150 (90 / 60) | 50 | 52 |
| OS | 9 | 135 (81 / 54) | 45 | 131 |
| SPL | 10 | 150 (90 / 60) | 50 | 150 |

Counts per topic and subtopic are in `docs/topic-exam/QUESTION_BANK_DRAFT_COMPLETION.md`, which also lists the syllabus gaps.

**Quality controls that ran:**
- `content-drafts/final-test/validateDrafts.cjs`: quota per topic, coverage of every subtopic, rubric sums equal to marks, minimum lengths, time ranges and duplicate stems. Result: **0 errors**.
- **795 numeric answers were recomputed independently** by code: graph algorithms, hashing, CPU scheduling, page replacement, banker's algorithm, FD closures and candidate keys, cache/CPI/pipeline arithmetic, B+ tree and index sizes, SQL aggregates on the given tables, and serializability tests.
- **Import rehearsal** (`tests/v2/finalTestDraftsImport.db.test.ts`): all 1,140 drafts were loaded through the real `createQuestion` service into a **throwaway in-memory PostgreSQL**. 7/7 checks passed:
  - every draft passes the real validation;
  - every version is UNVERIFIED / DRAFT / outline UNKNOWN / solution UNVERIFIED;
  - every question starts at version 1;
  - nothing is visible to students;
  - every creation is audited;
  - the author cannot verify their own question (SELF_REVIEW).

**Workflow rules followed:** everything is DRAFT, nothing was verified or published, the 2,113 practice questions were not used, `FINAL_TEST_SOURCE=bank` and no legacy fallback were kept, and no syllabus topics were invented.

**Limits — be aware:**
- The drafts were written by AI. Numeric answers were checked by code. Wording, theory answers and rubric fairness were **not checked by a human**. Every question still needs the reviewer checklist.
- Some subtopics are named in the practice bank but not in the course outline, and a few topics have no weekly-outline evidence (for example DBMS concurrency locking, CA I/O, DSA shortest paths and hashing). These are listed in the completion report. The reviewer decides IN or OUT of outline.
- Rubric criteria have no keywords. When AI grading is unavailable, the keyword fallback therefore gives low or partial marks for these questions. Such answers need instructor review (section 4).

## 3. API integration audit (§2) — mocks only

**Groq** (`LLM_PROVIDER=xai`, `XAI_BASE_URL` = Groq OpenAI-compatible endpoint, model `openai/gpt-oss-120b`):
- **Where it is used:** recommendations, chat and grading via `callXai`. It is protected by a concurrency gate (`GROQ_MAX_CONCURRENT`, default 6), a circuit breaker and retry with backoff and deadlines.
- **New:** a provider-wide request-per-minute limiter (`GROQ_RPM_LIMIT`, default 28) reserves part of the budget for grading (`GROQ_GRADING_SHARE`, 0.75). Final Test answer grading now fails fast with no retries (15 s per attempt, 20 s deadline). Before this change, a burst of submissions caused about 30–38 s submits and 168 of 198 provider calls answered with "429 too many requests".
- **Incomplete grading:** each answer records `source: 'llm' | 'fallback'`. When the provider is busy or failing, the answer is graded by the keyword fallback, so the student always gets a result.
- **Capacity:** with a 30 RPM key, about **21 AI-graded answers per minute**. In the 100-student test every Final Test answer used the fallback grading. For real classes the options are a paid tier or higher limits, an asynchronous AI regrade queue (may need a schema change), or instructor review of fallback-graded answers. All of these need a decision.
- **Duplicate requests:** exam start uses an advisory lock, and submit is idempotent (tested).

**Gemini:**
- `GEMINI_MODEL` and a key are present, but `GEMINI_ADVISOR_ENABLED` is not set and `.runtime/gemini-verification.json` does not exist. The advisor is therefore off.
- **No working Gemini integration is claimed.** Verifying it needs one approved real call.

**API safety:**
- Keys are read only on the server and never sent to the frontend. `.env` and `.env.test` are git-ignored.
- Prompts contain no names, emails or student ids. The advisor receives a de-identified digest.
- The logger redacts secrets and drops fields such as `authorization`, `password`, `token` and `apiKey`.

## 4. Database and backend stability audit (§3)

| Check | Result |
|---|---|
| Connection pooling | Prisma default pool (`connection_limit` not set). At most 10 DB connections at 100 users, which is fine for local PostgreSQL. On a hosted database, set `connection_limit` to the plan's limit. |
| Concurrent logins | bcrypt cost 12 now runs in worker threads (`PASSWORD_WORKERS`, default min(4, CPUs-1)), so it no longer blocks other requests. Login latency still grows with simultaneous logins (section 5). |
| Simultaneous submissions / duplicate attempts | Advisory lock on exam start, idempotent submit, unique constraints: `tests/concurrencyGuards.test.ts` 6/6. |
| Autosave / timer / auto-submit | Server-authoritative deadline and expiry auto-submit are covered by the existing Final Test and timing suites. |
| Grading queue backlog | Measured (section 3). Grading is bounded by the RPM limiter and never blocks a submit. |
| Query performance / indexes | No slow queries at 100 users. Final Test submit p95 ≤ 220 ms. The existing indexes cover the hot paths. |
| Transactions / races | Covered by the concurrency and token-race suites. |
| DB unavailable | Now returns **503 TEMPORARILY_UNAVAILABLE** (previously 500 with internal text). New `/health/db` check with a 3 s timeout. `tests/dbUnavailable.test.ts` 6/6. |
| Backup / restore | Scripts and the restore rehearsal exist. `minova_restore_check_20261108_143306` is kept as instructed. Off-site or scheduled backups are **not** set up. |

## 5. Load tests (§4) — local PC, `minova_test`, mock Groq (30 RPM)

**Scenario per student:**
1. Log in, then load profile, courses, progress, topics and materials.
2. Start and submit an assessment.
3. Open a Final Test, make 10 autosaves, submit it and view the result.

| Students | Errors | Timeouts | p95 | p99 | Login p50 / p95 | Throughput | CPU avg / max | RSS | DB connections |
|---|---|---|---|---|---|---|---|---|---|
| 10 | 0 | 0 | 520 ms | 3.8 s | 0.5 s | – | 56 / 283 % | 159 MB | 6 |
| 30 | 0 | 0 | 105 ms | 1.5 s | 1.1 s / 1.9 s | – | 154 / 405 % | 180 MB | 10 |
| 50 | 0 | 0 | 88 ms | 3.9 s | 3.4 s / 4.1 s | – | 205 / 416 % | 200 MB | 10 |
| 100 | 0 | 0 | 662 ms | 10.0 s | 9.6 s / 10.4 s | 104 req/s | 250 / 426 % | 236 MB | 10 |

All four stages passed the pass criteria (error rate < 1 %, no 5xx, every scenario completed). There were no slow queries and no queue backlog left, and Final Test submit p95 was ≤ 220 ms.

**What this does and does not show:**
- **It shows** that the application handled 100 simultaneous students on this PC with a mock AI provider.
- **It does not show** that a hosted server, a real Groq key or a real network will behave the same.
- The p99 values are dominated by the login burst (every student logged in in the same second).
- **The tested number is 100. No higher number is claimed.**

Harness: `backend/tests/load/` (`runStages.sh`, `runLoad.ts`, `seedLoad.ts`, `loadServer.ts`, `mockGroq.cjs`).

## 6. Security audit (§5)

| Item | Finding |
|---|---|
| Student isolation / ownership | Tested: a student cannot read or start another student's attempts or grants (404). Grants are scoped to one student and one topic. |
| Roles | Developer/Admin routes are refused for students, and the author cannot self-verify (tested). |
| Protected endpoints | Authentication is required everywhere except login, register and health. |
| Sessions / logout | The client clears everything, and Back cannot reveal a protected screen (browser-tested). **Open:** JWTs are stateless (7 days, stored in localStorage) and are **not revoked server-side on logout**. Revocation needs a token-version or blocklist column, which is a schema change (approval). |
| Passwords | bcrypt cost 12, never logged, never returned. |
| Keys | Server-only; the logger redacts them. |
| SQL injection | Prisma and parameterised raw SQL. The only two interpolated SQL strings build fixed column text and numbered placeholders, never user values. |
| XSS | The frontend escapes API text with `escapeHtml` (84 uses). Because the token is in localStorage, any future XSS would expose it, so keep escaping disciplined. |
| CSRF | Not applicable (Bearer header, no cookies). |
| Rate limiting | **Fixed:** limits are now per account and per user, not per campus IP (a NAT'd class of 25 was being blocked). Login is limited to 20 per 15 min per IP+email, with a 300 per 15 min IP ceiling. `tests/stabilityHardening.test.ts` 17/17. |
| Information exposure | **Fixed:** internal error messages are no longer returned unless `NODE_ENV=test` or `EXPOSE_ERROR_DETAIL=true`. The login error shows no internal detail (browser-tested). |
| Audit logs | Question create, verify and publish, grants and grading reviews are audited. |

## 7. Browser and regression verification (§6, §9)

**Already-existing real-Chromium suites (kept):**
- Developer question bank: create, edit, preview, versions, verify, outline, publish.
- Grants: grant, extend, revoke, and the monitor.
- Final Test: card placement, locking, testing session, timer persistence, isolation.
- Course exam UI, accessibility and resilience: drops, 503, 401, clock jumps, two tabs.
- Playlist / YouTube fallbacks, practice quiz, coding UI at 375 px, and the real-origin and ngrok-style end-to-end tests.

**New `tests/v2/studentPortalBrowser.minovaTest.ts` — 39/39:**
- **Login:** loading state, wrong-password error, success.
- **Session:** refresh keeps the session and the screen; Back and Forward navigation; an invalid token falls back to login.
- **Logout:** clears the token and the form, and Back cannot reveal a protected screen.
- **Error state:** the dashboard shows a readable message on a 503, and the outage does not log the student out.
- **StudyGuard timer:** pauses when the tab is hidden, resumes when visible, a video pause combines with it, and the server stores only the active seconds.
- **Layouts:** 1280, 820 and 390 px for login, overview, My Courses, Progress, Profile, Course Selection and the topic page (Easy / Medium / Hard plus the Final Test card).

**Bug found and fixed:** a decorative glow on the login screen made the page scroll sideways by 8 px on desktop and 24 px on phones. The fix adds one CSS class (`overflow-hidden` on the login wrapper). No other UI changed.

Full regression results are in section 12.

## 8. Behaviour preserved (§9)

The following are all still covered by the suites listed above:
- A per-topic Final Test, with no course-wide exam in the Student Portal.
- Easy → Medium → Hard progression, with the Final Test unlocking per topic.
- Individual grants with extend and revoke.
- Bank-only questions, limited to VERIFIED + PUBLISHED.
- Code execution disabled; non-executable code questions supported.
- Historical attempts and versions unchanged.

## 9. Supervised pilot checklists (§7) — preparation only; nothing was created

**Before any pilot (all sizes):**
1. **Approvals:**
   - Import the drafts for the pilot topics into `studyguard` as DRAFT.
   - Have a second Developer verify and publish at least the pilot topics. Each topic needs at least the planned 10 questions (5 problem-solving + 5 theory) published.
   - Decide the AI-grading policy (section 3).
2. **Config:** `NODE_ENV=production` and `TRUST_PROXY` (set to match the hosting); `SERVE_FRONTEND` if the backend serves the page; HTTPS; `EXPOSE_ERROR_DETAIL` unset; `FINAL_TEST_SOURCE=bank`; code execution off.
3. **Backup:** take a fresh `studyguard` backup and test-restore it to a scratch database before day 1.
4. **Accounts:** students register themselves with their university email, or the owner creates the accounts (needs approval). Grants are made one by one in the Developer console.
5. **Instructions:**
   - one page: how to log in; that a Final Test is timed and server-controlled; that switching tabs is recorded; that answers autosave;
   - what to do if the page fails: refresh, because the timer and answers persist.
6. **Feedback and issues:** a short form (or a shared sheet) with name, time, screen, what happened and a screenshot. A supervisor watches the Developer monitor during sessions.
7. **Rollback:**
   - revoke the grants;
   - set the Final Test infrastructure flag off (students then see it as unavailable);
   - restore from the pre-pilot backup only if data is wrong (owner decision).

| Stage | Size | Extra conditions to move on |
|---|---|---|
| A | 5 students, 1–2 topics | No P1 bug. Each grading result is reviewed by the instructor. Collect timing feedback. |
| B | 10–15 students | Stage A fixed. Answers graded by the keyword fallback get instructor review. Watch `/health/db` and the server log. |
| C | 30+ students | Hosting chosen and load-tested on that host at ≥ the class size. AI-grading capacity decided (paid tier or async regrade). Automated off-site backups. Alerting in place. |

Pilot isolation: testing grants are separate from official attempts and do not change official progression. This is tested in `testingFinal`, `testingAccess-http` and `finalTestBrowser`.

## 10. Production readiness (§8)

| Item | Status |
|---|---|
| Question bank | Drafted, **unverified**: blocking. |
| AI reliability | Hardened; capacity limited by the Groq tier; Gemini off. |
| Grading quality | The AI grade is not human-validated. Fallback grading needs review. |
| Security | Good for a pilot. Token revocation is open. |
| Backup / recovery | Scripts and a rehearsal exist. No schedule and no off-site copy. |
| Hosting capacity | Measured only on this PC. **No host chosen or tested.** |
| Monitoring / alerting | `/health` and `/health/db` exist. No alerting. |
| Logging | Structured and redacted. No retention or rotation policy. |
| HTTPS / env | Not configured (no deployment). |
| Deployment / rollback docs | Pilot setup docs exist (`PILOT_ENVIRONMENT_SETUP.md`, `NGROK_DEMO_SETUP.md`). No production runbook. |
| Student and developer docs | Partial (pilot instructions above, developer console notes). |

**Verdict:** suitable for a supervised small pilot after approvals. **Not production-ready.**

## 11. Actions that need your approval

1. Import the 1,140 drafts into `studyguard` as DRAFT (`scripts/importBankPackage.ts`; needs an adapter for `ALL_DRAFTS.json` plus topic-id mapping).
2. Have reviewers verify and publish questions (a different person from the author).
3. Make one real Groq call to validate grading quality and limits, and one real Gemini call before enabling the advisor.
4. Decide on a paid Groq tier or higher limits, or on an async AI regrade design (may need a schema change).
5. Add a schema change for server-side token revocation on logout.
6. Set pilot configuration: `NODE_ENV=production`, `TRUST_PROXY`, `SERVE_FRONTEND`, HTTPS, hosting.
7. Create or modify student accounts and grants for the pilot.
8. Delete `minova_restore_check_20261108_143306` (kept until you say so).
9. Install a code-execution sandbox (not done; code execution stays disabled).
10. Commit and push, and deploy.

## 12. Full regression (this session)

All 72 regression suites finally passed with exit code 0, including the typecheck, migrations (90/90) and the mutation check (23/23 mutants caught).

The first full run had 6 failures. The fixes were:
- **Typecheck:** two browser globals were not declared in the new test file. They are now declared.
- **Five browser suites:** `playlistUi`, `devExamE2e`, `realOriginE2e`, `finalTestBrowser` and `studentPortalBrowser` failed because the Tailwind CDN script did not load in time ("tailwind is not defined" / page-load timeouts). This was a network problem. Rerun results: 46/46, 27/27, 15/15, 49/49 and 39/39.

**Risk to note:** the page depends on the Tailwind CDN at runtime. Before a pilot on campus Wi-Fi, consider bundling Tailwind locally (needs approval as a frontend build change).

## 13. Files changed in this phase

**Backend source:**
- `src/services/aiReliability.ts`: `RequestRateLimiter`.
- `src/services/llm.service.ts`: RPM limiter, grading reserve, fail-fast grading policy.
- `src/utils/passwordPool.ts` (new) and `src/utils/auth.utils.ts`: bcrypt in worker threads.
- `src/app.ts`: per-account and per-user rate limits, `/health/db`.
- `src/middleware/auth.middleware.ts`: 503 for DB outages, detail restricted.
- `src/services/v2/testingExam.service.ts`: static-guard fix.

**Frontend:** `frontend/index.html`, one class (`overflow-hidden` on the login wrapper).

**Tests:**
- New: `tests/stabilityHardening.test.ts`, `tests/concurrencyGuards.test.ts`, `tests/dbUnavailable.test.ts`, `tests/v2/finalTestDraftsImport.db.test.ts`, `tests/v2/studentPortalBrowser.minovaTest.ts`, `tests/load/*`.
- Changed: `scripts/mutationCheckV2.cjs` (23/23 mutants caught).

**Content:**
- Tools: `content-drafts/final-test/` (`lib.cjs`, `algos.cjs`, `validateDrafts.cjs`, `autofixFormat.cjs`, `SYLLABUS_NOTES.md`).
- Drafts: `drafts/*.cjs` and `drafts/ALL_DRAFTS.json`.

**Docs:** `docs/topic-exam/QUESTION_BANK_DRAFT_COMPLETION.md`, this report.

**Database changes:**
- None to `studyguard` and none to `minova_restore_check_*`. No migration was applied.
- `minova_test` was truncated and seeded by the test suites, as it always is.
