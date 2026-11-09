# Phase 5 - FINAL consolidated plan: Developer Testing Tools and the provider-neutral coding adapter

Status: **PLAN FOR REVIEW. No Phase 5 code exists and none will be written until the owner approves this document.**
This document supersedes `PHASE5_PLAN.md` (kept for history). Hard limits that apply to everything below: a **local fake provider only**; **no paid or external execution service**; **never run untrusted code on the main backend**; **no change to real student progress, mastery, achievements or analytics**; production untouched.

## 0. Requirement coverage (your list -> where it is satisfied)

| Requirement | Section |
|---|---|
| Developer-only testing tools with server-side authorization | 2 |
| Isolated test attempts and reset functionality | 3, 4 |
| Timer, tab-switch, submission, grading and expiry testing | 5 |
| Provider-neutral coding adapter using a local fake provider only | 6 |
| No paid or external execution API | 6.6, 7 (items 8-9) |
| No untrusted code execution on the main backend | 6.1, 7 (items 1-2) |
| No impact on real progress, mastery, achievements, analytics | 3, 7 (item 10), 9 |
| Existing UI design consistency | 8 |
| Database impact | 9 |
| Security tests | 7, 10 |
| Rollback | 11 |
| Future extensibility | 12 |

## 1. Architecture overview
```
Developer panel (existing exam card)            Student exam screen (unchanged design)
        |                                                   |
 /api/dev/exam/*  (DEV-ONLY, unmounted in production)       |
        |                                                   |
   devExam.service ---------- creates isDevTest ExamAttempt ---> the SAME exam engine, endpoints and UI
                                                                  (timer, tab rules, autosave, submit, grading, review)
Coding question  ->  /api/exam-attempts/:id/code/run|submit  ->  codingService  ->  CodeExecutionProvider (interface)
                                                                                      |- NoneProvider (default)
                                                                                      |- FakeProvider (scripted; executes nothing)
                                                                                      `- future sandbox provider (not built)
```
Principle: **test attempts run through the real code paths**; the only difference is the `isDevTest` flag, which makes every progress-writing step a no-op.

## 2. Developer-only authorization (server side, every request)
All four must hold; any failure returns 404 (the existence of the tools is not advertised) and is logged:
1. `DEV_TOOLS_ENABLED=true` (default false, set only in the server environment).
2. `NODE_ENV` is explicitly `development` or `test`. `production`, or unset, is refused.
3. A valid login (the existing JWT).
4. `UserRole.role` is `DEVELOPER` or `ADMIN`, **read from the database on each request**. Never taken from the token, a URL parameter, a header or localStorage.

- **Production:** the developer router is not mounted at all, and the middleware refuses as well (defence in depth).
- **Bootstrap:** the email allow-list (`DEV_BOOTSTRAP_EMAILS`) is used only by `scripts/bootstrapDeveloper.ts --email=<e> --confirm-db=<name>` (dry run by default, same database allow-list as the other scripts, refuses production). It is never consulted while serving a request.
- **Students:** a normal student account can never reach any `/api/dev` route, and cannot grant itself a role (no API writes `UserRole`).
- **Audit:** every developer call is logged with user id, route, topic and attempt.

## 3. Isolated test attempts
- A test attempt is an `ExamAttempt` with `isDevTest = true`, owned by the developer account.
- **Never written by a test attempt:** `TopicMastery`, `TopicExamResult` (achievement), learning paths / `regeneratePath`, practice or assessment analytics, `MaterialCompletion`, activity tracking. This already holds in the engine today (`finalizeExam` skips all of them when `isDevTest`); Phase 5 adds a test that **enumerates every table** and proves a full dev lifecycle changes none of them.
- **Not counted:** dev attempts do not consume attempts or start a cooldown, and do not satisfy or block "already passed", for the same developer's real attempts.
- **Temporary unlock:** `DevExamOverride` is read **only** by the developer start endpoint. The real unlock logic (`getExamUnlock`) never reads it, so a developer's real exam state is never changed by testing.
- **Separation of data:** dev attempts are filtered out of every student-facing count and list (`isDevTest = false` is already part of those queries).

## 4. Developer API (`/api/dev/exam/...`)
| Method + path | Body | Behaviour |
|---|---|---|
| `GET /me` | - | `{ allowed, role, toolsEnabled }`; the page shows the panel only when allowed |
| `GET /topics/:topicId/preview` | - | previews a **locked** exam: eligibility, prerequisites, config, eligible counts per type, planned size - without starting anything |
| `PUT /topics/:topicId/override` | `{ enabled, minutes? }` | create/extend or delete the caller's `DevExamOverride` (default 60-minute expiry) = "temporarily unlock" / "restore the locked state" |
| `POST /topics/:topicId/attempts` | `{ durationSeconds?, distribution? }` | start a **test** attempt (needs the override or ADMIN); short timers allowed; returns the same attempt view as the student API |
| `POST /attempts/:id/autofill` | `{ mcqCorrect, shortFull, problemFull }` | saves answers using the server-side key; only the caller's own `isDevTest` attempt, only while in progress |
| `POST /attempts/:id/expire-now` | - | moves the deadline into the past (own `isDevTest` attempt only); the real settle/sweeper path then submits it |
| `DELETE /topics/:topicId/attempts` | `{ confirm: true }` | **reset**: deletes only the caller's `isDevTest` attempts for that topic; returns the number removed |

**Reset safety.** The delete predicate is `userId = caller AND topicId = ? AND isDevTest = true`, evaluated in one statement; it cannot match a real attempt. `confirm: true` is required. Dev attempts are the only exam rows ever deleted by any code path, and they can be reset again at any time. Tests prove a real attempt of the same user and topic survives a reset.

## 5. Testing the exam behaviour (what a developer does, and what the automated suite proves)
| Behaviour | Manual (developer panel) | Automated (`minova_test`, fake clock + Chromium) |
|---|---|---|
| Timer | start a test attempt with a 60-second timer; watch the server-driven countdown; refresh mid-way | remaining time comes from the server and survives refresh; no client clock authority |
| Expiry | press **Expire now** (or wait) | auto-submit with saved answers (`AUTO_SUBMITTED_TIMEOUT`); no answers -> `EXPIRED_EMPTY`; late saves refused; the 5-second grace never adds answering time |
| Tab switching | switch tabs: first time the dialog appears on return (YES/NO); second time immediate submit | first leave = warning, YES continues with the original deadline, NO submits, second leave submits; reload is not a tab switch; duplicate events counted once |
| Submission | Submit button + confirmation | manual submit, concurrent double submit = one result |
| Grading | **Auto-fill** (all correct / 80 % / 60 % / none) then submit | exact scores, 80 % boundary, per-type and per-subtopic breakdowns |
| Results and review | open result and review | pass screen / support screen; review rules (pass, attempts left, exhausted) |
| Reset | **Reset test attempts**, **Restore locked state** | only `isDevTest` rows removed; real data and real unlock state identical before and after |
Because test attempts use the real endpoints, a pass here exercises exactly the code students will use.

## 6. Provider-neutral coding adapter (local fake only)
### 6.1 Interface and providers
```ts
interface CodeExecutionProvider {
  readonly name: string;
  isConfigured(): boolean;
  languages(): string[];                         // subset of python | java | c | cpp
  run(req: { language: string; source: string; stdin: string;
             limits: { timeMs: number; memoryKb: number; outputBytes: number } }): Promise<RunResult>;
}
type RunStatus = 'OK' | 'COMPILE_ERROR' | 'RUNTIME_ERROR' | 'TIMEOUT' | 'MEMORY_LIMIT' | 'OUTPUT_LIMIT' | 'PROVIDER_ERROR';
interface RunResult { status: RunStatus; stdout: string; stderr: string; exitCode: number | null; timeMs: number }
```
- `NoneProvider` (default, `CODE_EXEC_PROVIDER=none`): `isConfigured()` is false; the UI shows "Code execution is not available" and nothing pretends to run.
- `FakeProvider` (`CODE_EXEC_PROVIDER=fake`, development/test only): **a scripted simulator that executes nothing**. It looks the submitted source up in a rule table (exact text, or markers such as `FAKE_TIMEOUT`, `FAKE_COMPILE_ERROR`) and returns a canned `RunResult`. Its purpose is to test the interface, the grader, limits and the UI.
- The provider is chosen by server configuration only; the client can never select or influence it. In production the fake is refused.

### 6.2 Data (additive; see section 9)
`CodingProblem` (statement, input/output format, constraints, **sample** cases, starter code per language, limits, `contentStatus` DRAFT/UNVERIFIED/VERIFIED, optional sample solutions labelled UNVERIFIED), `CodingTestCase` (input, expected output, **isHidden**, weight), `CodeSubmission` (attempt, problem, user, language, source, kind RUN/SUBMIT, status, results).
The long-term target stays 30 questions (15/5/5/5); coding problems are authored later, as UNVERIFIED unless an instructor verifies them.

### 6.3 Exam integration
- A coding question is selected **only if** a provider is configured **and** active problems exist for the topic. Otherwise the existing shortage rule applies and is reported - the exam stays at 25 and the student never receives an ungradable question.
- The frozen attempt snapshot contains statement, formats, constraints and **sample** cases only. Hidden cases stay in the database.
- Final grading runs the hidden cases through the provider server-side and stores only pass/fail counts; if the provider is unavailable at grading time the question is reported as "not graded" and the attempt is flagged provisional - never silently scored.

### 6.4 API
| Method + path | Body | Result |
|---|---|---|
| `POST /api/exam-attempts/:id/code/run` | `{ questionId, language, source, stdin? }` | runs the **sample** cases: per case input, expected, actual, status. `503 CODE_EXEC_UNAVAILABLE` when unconfigured |
| `POST /api/exam-attempts/:id/code/submit` | `{ questionId, language, source }` | saves the code as the answer (graded at final grading); returns sample results and only `passed/total` for hidden cases |
| `GET /api/exam-attempts/:id/code/:questionId` | - | last saved source and language (restores after refresh) |

### 6.5 UI
Problem statement, input format, output format, constraints, sample input/output, a monospace editor (plain textarea with Tab handling, **no new library**), language selector, **Run Code**, **Submit Answer**, a per-case results table and status chip (OK / Compile error / Runtime error / Time limit / Unavailable). When no provider is configured the buttons are replaced by a clear unavailable notice.

### 6.6 No paid or external service
No SDK, HTTP client, account, key or network call to any execution service is added. A test asserts that the new folder contains no network or process-spawning code. Any real provider is a separate owner decision (section 12).

## 7. Security boundaries and the tests that prove them
| # | Boundary | Proving test |
|---|---|---|
| 1 | No `child_process`, `vm`, `eval`, `Function(`, dynamic `require` in `services/codeExecution/*` | static scan of the folder |
| 2 | The main backend never runs student code; the fake only looks up canned results | provider contract test + code review checklist |
| 3 | Hidden test cases / expected outputs never reach a browser | every API response in the integration suite is scanned for the hidden strings |
| 4 | Limits: source <= 50 KB, stdin <= 10 KB, output <= 64 KB, allow-listed languages, 30 runs per attempt, per-user rate limit, provider call timeout | one test per limit |
| 5 | Ownership: only the attempt's owner; refused after the deadline or once submitted | 404 / 409 tests |
| 6 | Source is stored and shown as text (`textContent`), never HTML | UI test with markup in the source |
| 7 | Developer routes: the four-condition chain; unmounted in production | authorization matrix: flag off, production env, unset env, student, developer, admin, stale/forged token, role changed in the database between two requests |
| 8 | No outbound network from new code | static scan |
| 9 | No paid/external provider selectable | configuration test: only `none` and `fake` are accepted; `fake` refused in production |
| 10 | Test attempts never touch real progress | enumerate-all-tables test (before/after row counts and checksums of every other table) |
| 11 | A student cannot assign or escalate a role | no endpoint writes `UserRole`; test that body fields like `role` are ignored |

## 8. Existing UI consistency
No redesign. The developer panel is a collapsed section **inside the existing Full Topic Exam card** using the same `hub-card`, buttons and spacing. Test attempts use the same exam screen with one added banner ("Developer test attempt - not counted"). The coding panel reuses the question-card layout of the other question types. The Student UI is unchanged for students (the panel does not render without server permission). Existing UI tests must still pass unchanged.

## 9. Database impact (two additive migrations, each with its own `rollback.sql`, rehearsed on `minova_test` first)
1. `..._dev_exam_tools`: `DevExamOverride { id, userId -> User, topicId -> Topic, unlockedForTesting, expiresAt, createdAt, UNIQUE(userId, topicId) }`.
2. `..._coding`: `CodingProblem`, `CodingTestCase`, `CodeSubmission` (FK to `ExamAttempt` with `ON DELETE CASCADE` so resetting a dev attempt removes its submissions).
No existing table or column changes. Nothing is applied to dev without a separate approval and the same backup/restore/rollback review as the exam migration.

## 10. Affected files
**New (backend):** `middleware/requireDeveloper.ts`; `controllers/devExam.controller.ts`; `routes/devExam.routes.ts`; `services/devExam.service.ts`; `services/userRole.service.ts`; `services/codeExecution/{provider.ts,noneProvider.ts,fakeProvider.ts,registry.ts}`; `services/codingService.ts`; `controllers/code.controller.ts`; `scripts/bootstrapDeveloper.ts`; two migrations + rollbacks; tests.
**Modified:** `schema.prisma`, `routes/index.ts` (conditional dev mount; code routes), `services/exam.service.ts` (coding hooks), `services/examSelection.service.ts` (coding candidates), `frontend/index.html` (developer panel, banner, coding panel), `package.json`, `.env.example` (`DEV_TOOLS_ENABLED=false`, `CODE_EXEC_PROVIDER=none`).
**Untouched:** Topic Assessment, the Assessment Hub, mastery formulas, the existing student UI behaviour.

## 11. Rollback (independent per sub-phase)
Unset `DEV_TOOLS_ENABLED` -> the developer tools vanish. Set `CODE_EXEC_PROVIDER=none` -> coding becomes unavailable and is never selected. Revert the commit. Each migration's `rollback.sql` drops only its own new tables. Developer test data is removable with the `isDevTest = true` predicate. No student data is involved at any step.

## 12. Future extensibility (nothing here is built or approved)
- **Contract tests first:** any future provider must pass the same contract suite as the fake (every `RunStatus`, limits, concurrency, timeouts, large output, unavailable behaviour).
- **Isolation checklist for a real sandbox (owner approval required):** separate host or service, never the application server; no network from the sandbox; read-only root file system with a small throw-away writable area; CPU / memory / process / file-size / wall-clock limits; non-root user; one fresh sandbox per run; no access to the application's database, environment or files; compile and run as separate steps.
- **Operations:** bounded queue with back-pressure and a per-student concurrency cap; health checks that make `isConfigured()` false when down (the exam then stops selecting coding questions); structured logs; secrets only in server configuration.
- **Cost gate:** any hosted, paid or newly hosted option is a separate decision with cost, data handling and availability written down first.
- **Rollout:** `minova_test` with the fake -> real provider for developer test attempts only -> one low-stakes topic -> widen. Rollback = `CODE_EXEC_PROVIDER=none`.
- **Languages:** adding one is an entry in the provider's `languages()` plus starter code per problem; no schema change.

## 13. Phases and exit criteria
| Phase | Scope | Exit criteria |
|---|---|---|
| 5a | roles table use, `requireDeveloper`, bootstrap script, dev API, migration 1 on `minova_test` | authorization matrix passes; dev lifecycle + enumerate-all-tables isolation test passes |
| 5b | developer panel + banner | Chromium tests pass; existing UI suites unchanged |
| 5c | adapter, None/Fake providers, grader, migration 2 on `minova_test` | provider contract + limits + non-disclosure tests pass |
| 5d | coding question UI | Chromium tests incl. unavailable state pass |
Each sub-phase ends with the full regression run and a short report; the owner approves before the next starts.

## 14. Decisions requested
1. Approve (or amend) this final plan for implementation, sub-phase by sub-phase.
2. Confirm that the first developer account is bootstrapped by name/email you give me, on `minova_test` first.
3. Choose the Forgot Password option (section 15.4).
4. Confirm the reset rule (deletes only the caller's own `isDevTest` attempts) and the 30-runs-per-attempt cap, or change them.

## 15. Developer account: setup and verification (added after owner review; PLAN ONLY, nothing executed)
Account: `dev@bscse.uiu.ac.bd` (an email address, not a secret). **The password is never written to source, scripts, logs, docs, fixtures, test output or Git.** The owner types it at the login screen during manual testing. Automated tests create their own throwaway users with random passwords generated at run time and discarded.

### 15.1 Lookup and duplicate prevention
- `scripts/bootstrapDeveloper.ts --email=<e> --confirm-db=<name>`; dry run by default.
- Looks the user up by lower-cased email (`User.email` is `@unique`, so a duplicate cannot exist). Found: only the `UserRole` row is created/updated to `DEVELOPER` (upsert on `userId`). Not found: the script reports and STOPS. It never creates a user and never accepts a password.
- If the account does not exist yet, the owner registers it through the normal Register screen (typing the password), then the script assigns the role.
### 15.2 Secure server-side assignment
- Only this script writes a developer/admin role. No API endpoint, UI control, token claim or header can grant it; students cannot self-assign.
- Database allow-list: writes freely on `minova_test` only; any other database needs `--approved-for-db=<exact name>` AND a separate owner approval. Production names are refused.
- Idempotent (second run changes nothing) and prints the before/after role.
- Needs migration 1 (`UserRole` table, `prisma/proposed/20261107090000_topic_exam`) in the target database. On dev that is part of the migration that is still awaiting approval, so the dev role is assigned only AFTER that approval.
### 15.3 Verification steps
| Step | Where | Check |
|---|---|---|
| 1 | `minova_test` | lookup finds / does not find; no duplicate; upsert sets DEVELOPER; re-run is a no-op; unknown email creates nothing |
| 2 | `minova_test` | script refuses `studyguard` without `--approved-for-db`, and production names always |
| 3 | `minova_test`, manual | owner logs in as the developer; dashboard loads with the same Student UI; the developer panel appears only for this account |
| 4 | automated | a student account gets 404 on every `/api/dev/*` route; the role is read from the database per request (change the role between two requests and the next request reflects it); forged/stale tokens refused |
| 5 | `minova_test`, manual | change-password works for the developer account and the old password stops working (existing feature) |
| 6 | automated | login / tokens never log or echo passwords (log scan) |
### 15.4 Forgot Password / account recovery - FINDING
The application has **no Forgot Password feature**. The auth routes are register, login, me, logout, change-password and profile only; there is no reset token, no reset email and no email delivery. So "Forgot Password testing" cannot be tested as it does not exist. Options (owner decides; none is started):
1. **Test only what exists:** change-password and re-login (step 5). Recovery for a locked-out developer is the server-side script setting a new password hash (never printed), run by an administrator on the database.
2. **Build Forgot Password as a separate feature:** a reset-token table (hashed, single-use, expiring), request/confirm endpoints that never reveal whether an email exists, rate limiting, and an email sender. It needs an email provider decision (an external service) and is outside Phase 5. I would plan it separately with its own migration and review.
### 15.5 Boundaries
No role or database change on dev or production without separate explicit approval. Phase 5 implementation has not started.

## 16. Status: Phase 5a IMPLEMENTED and tested on minova_test (2026-11-06); 5b-5d NOT started
Built: `DevExamOverride` migration + rollback (`prisma/proposed/20261108090000_dev_exam_tools`, rehearsed 10/10, applied to `minova_test` only), `userRole.service`, `requireDeveloper`, `devExam.{service,controller,routes}` (`/api/dev/exam/*`, mounted only when NODE_ENV is not production), `scripts/bootstrapDeveloper.ts`, small engine hook `distributionOverride` (developer start only). Tests: `npm run test:dev-exam` (84/84, 3 consecutive runs), `npm run test:migration:dev-exam`. Dev (`studyguard`) and production: untouched; the tools are off unless `DEV_TOOLS_ENABLED=true` AND NODE_ENV is development/test AND the database role is DEVELOPER/ADMIN. `dev@bscse.uiu.ac.bd` has NOT been given any role anywhere (the script was proven on `minova_test` with a throwaway fixture, since removed).

## 17. Status: Phase 5c IMPLEMENTED and tested on minova_test (2026-11-06); 5d (coding question UI) NOT started
Built (backend only; no UI change): `services/codeExecution/{provider,noneProvider,fakeProvider,registry}.ts` (only `none` and `fake` can be selected; `fake` only in development/test; the fake is a scripted simulator that executes nothing), `services/codingService.ts` (limits, output comparison, sample runs, submit, final grading, exam selection/snapshot), `controllers/code.controller.ts`, routes `POST /api/exam-attempts/:id/code/run|submit` and `GET .../code/:questionId` (503 `CODE_EXEC_UNAVAILABLE` without a provider), per-user rate limit, migration 2 (`prisma/proposed/20261109090000_coding`: `CodingProblem`, `CodingTestCase`, `CodeSubmission`; rehearsed 12/12 and applied to `minova_test` only). Exam hooks are additive: a coding question is selected only if a provider is configured and active, non-draft problems with test cases exist; the frozen attempt holds statement + SAMPLE cases only; if the runner is unavailable at grading the question is left out of the totals, the result is marked provisional and records no mastery or achievement. Tests: `npm run test:coding` (52), `tests/codeExecution.test.ts` (55, in `npm test`), `npm run test:migration:coding` (12). The distribution default stays CODING = 0, so nothing changes for students until problems are authored and a provider is approved. Dev (`studyguard`) and production untouched.

## 18. Status: Phase 5d IMPLEMENTED and tested (2026-11-06) - the coding question UI. Phase 5 (a-d) is complete
Built in `frontend/index.html` (additive; the only existing lines replaced are the old "Coding questions are not available yet" placeholder and the final-submit answer list): statement, input/output format, constraints, sample cases, language selector (only the languages the server allows), monospace plain textarea (no library; Tab inserts spaces, Esc then Tab leaves the editor), Run Code, "Test with your own input", Submit Answer, per-case results table and status chips (OK / Compile error / Runtime error / Time limit / Memory limit / Output limit / Unavailable), restore of submitted code after a refresh, an unsaved-code warning (also in the exam-submit confirmation), and a clear notice replacing the buttons when the runner is unavailable. Everything is rendered as text. Code is saved as the answer ONLY by Submit Answer.
Bug found and fixed while building it: the page's final exam submit sent a blank entry for every non-MCQ question, which would have erased submitted code (score 23.1 % instead of 100 % in the test). Now (1) the server ignores generic answer saves for coding questions (`applyExamSaves`), and (2) the page no longer sends coding entries. Proven by removing the guard and watching 5 checks fail.
Tests: `npm run test:coding:ui` (52, fake API), `npm run test:coding:e2e` (29, real Chromium + real backend + local fake provider, 8 consecutive runs), `npm run test:coding` (53). Nothing applied to dev (`studyguard`) or production.
