# Phase 5 - Developer Testing Tools and the coding execution adapter: detailed plan

Status: **PLAN ONLY. No Phase 5 code has been written.** It needs the owner's review and approval before any implementation.
Constraints: fake provider only; no paid or external service; never run untrusted code on the main backend; production untouched.

## 1. Scope
**5a** roles + developer backend - **5b** developer UI - **5c** execution adapter, fake provider, grader - **5d** coding question UI. Each sub-phase ends with a test run and a report before the next starts.

## 2. Developer Testing Tools

### 2.1 Authorization (all must hold; re-validated on every request)
1. `DEV_TOOLS_ENABLED=true` in the server environment (default false).
2. `NODE_ENV` is explicitly `development` or `test`. `production`, or unset, is refused.
3. A valid login (the existing JWT).
4. `UserRole.role` is `DEVELOPER` or `ADMIN`, read from the database **on every request** (never from the token, a URL parameter or localStorage).
- In production the developer router is **not mounted at all** (404) and the middleware refuses as well (defence in depth).
- An email allow-list (`DEV_BOOTSTRAP_EMAILS`) is used only by `scripts/bootstrapDeveloper.ts --email=... --confirm-db=<name>`, which assigns the role once to an existing account (dry-run by default, same database allow-list as the seed script). It is never consulted during a request.
- Every developer call is logged (user id, route, topic, attempt).

### 2.2 Isolation of test attempts
- A test attempt is an `ExamAttempt` with `isDevTest = true`, owned by the developer account. The student exam engine already skips mastery, `TopicExamResult`, learning-path regeneration and analytics for it; Phase 5 adds a test that enumerates every writer.
- Dev attempts do not count toward attempts, cooldown, "already passed" or unlock for the same developer's real attempts.
- A temporary unlock (`DevExamOverride`) is read **only** by the developer start endpoint, never by the real unlock logic (`getExamUnlock`).

### 2.3 Database (one additive table, its own migration, test database first)
```
DevExamOverride { id, userId, topicId, unlockedForTesting Boolean @default(true), expiresAt DateTime, createdAt, UNIQUE(userId, topicId) }
```
FKs to User and Topic. Rollback: `DROP TABLE "DevExamOverride"` (affects only developer tooling).

### 2.4 API design (`/api/dev/exam/...`, JSON, 401/403/404 as described above)
| Method + path | Body | Result |
|---|---|---|
| `GET /me` | - | `{ allowed, role, toolsEnabled }` (the page shows the panel only when allowed) |
| `GET /topics/:topicId/preview` | - | eligibility, prerequisites, config, eligible counts per type, planned question count - **without** starting an attempt (previews the locked exam) |
| `PUT /topics/:topicId/override` | `{ enabled, minutes? }` | create/extend or delete the caller's `DevExamOverride` (default expiry 60 min) |
| `POST /topics/:topicId/attempts` | `{ durationSeconds? , distribution? }` | start a **test** attempt (needs the override, or the caller is ADMIN); short timers allowed for expiry tests; returns the same attempt view as the student API |
| `POST /attempts/:id/autofill` | `{ mcqCorrect, shortFull, problemFull }` | saves answers using the server-side key, only for the caller's `isDevTest` attempt, only while in progress |
| `POST /attempts/:id/expire-now` | - | moves the deadline into the past (dev attempts only); the real sweeper/settle path then submits it |
| `DELETE /topics/:topicId/attempts` | - | deletes **only** the caller's `isDevTest` attempts for the topic (the `WHERE` requires `isDevTest = true AND userId = caller`) |

The test attempt is then driven through the **real** student endpoints (`/api/exam-attempts/:id/...`) so the real timer, tab-switch, submit, grading and review code is what gets tested.
"Restore the original locked state" = delete the override (the real state was never changed).

### 2.5 UI (consistent with the existing Full Topic Exam card; no redesign)
A collapsed "Developer tools" section inside the existing exam card, visible only when `GET /me` says allowed: Preview, Unlock for testing, Start test attempt (timer presets 60 s / 5 min / full), Auto-fill (all correct / 80 % / 60 % / none), Expire now, Reset test attempts, Restore locked state. During a test attempt the exam screen shows a banner "Developer test attempt - not counted".

## 3. Coding execution adapter (fake provider only)

### 3.1 Architecture
```
exam UI  ->  /api/exam-attempts/:id/code/run|submit  ->  codingService  ->  CodeExecutionProvider (interface)
                                                                              |- NoneProvider  (default: "unavailable")
                                                                              |- FakeProvider  (tests only; a scripted simulator, executes nothing)
                                                                              `- <future sandbox provider> (not built; needs separate approval)
```
```ts
interface CodeExecutionProvider {
  readonly name: string;
  isConfigured(): boolean;
  languages(): string[];                       // subset of python | java | c | cpp
  run(req: { language: string; source: string; stdin: string; limits: { timeMs: number; memoryKb: number; outputBytes: number } }): Promise<RunResult>;
}
type RunStatus = 'OK' | 'COMPILE_ERROR' | 'RUNTIME_ERROR' | 'TIMEOUT' | 'MEMORY_LIMIT' | 'OUTPUT_LIMIT' | 'PROVIDER_ERROR';
interface RunResult { status: RunStatus; stdout: string; stderr: string; exitCode: number | null; timeMs: number }
```
Selection by `CODE_EXEC_PROVIDER=none|fake` (default `none`). Adding a real sandbox later means adding one class and one value; the exam UI and grader do not change.

**FakeProvider** never runs submitted code. It matches the source text against a rule table (for example the marker `FAKE_TIMEOUT`, or a registered exact source) and returns a canned `RunResult`. It exists to test the interface, the grader, limits and the UI.

### 3.2 Database (additive, own migration, test database first)
```
CodingProblem  { id, topicId, title, statement, inputFormat, outputFormat, constraints, samples Json, languages Json,
                 starterCode Json, timeLimitMs, memoryLimitKb, maxScore, contentStatus (DRAFT|UNVERIFIED|VERIFIED),
                 sampleSolutions Json? (labelled UNVERIFIED), isActive, createdAt, updatedAt }
CodingTestCase { id, problemId, input, expectedOutput, isHidden, weight, sortOrder }          // hidden cases never leave the server
CodeSubmission { id, attemptId, problemId, userId, language, source, kind (RUN|SUBMIT), providerName, status,
                 results Json, passed, total, durationMs, createdAt }
```
Rollback: drop the three tables (children first). No coding content exists yet; any AI-drafted problem would be stored as `UNVERIFIED`.

### 3.3 Exam integration
- Coding questions are selected **only** when a provider is configured and active problems exist; otherwise the shortage rule applies (reported, never faked), so a student never receives an ungradable question. With `CODE_EXEC_PROVIDER=none` the exam stays 25 questions.
- The frozen attempt snapshot holds statement, formats, constraints and **sample** cases; hidden cases stay in the database.
- Final grading runs the hidden cases through the provider server-side. If the provider is unavailable at grading time the question is reported as "not graded" and the attempt is flagged provisional (never silently scored); because coding questions are only served when the provider is configured, this is a rare failure path.

### 3.4 API
| Method + path | Body | Result |
|---|---|---|
| `POST /api/exam-attempts/:id/code/run` | `{ questionId, language, source, stdin? }` | runs the problem's **sample** cases: per-case input, expected output, actual output, status. 503 `CODE_EXEC_UNAVAILABLE` with a clear message when unconfigured |
| `POST /api/exam-attempts/:id/code/submit` | `{ questionId, language, source }` | autosaves the code as the answer (counts at final grading) and returns sample results; hidden results only as `passed/total` |
| `GET /api/exam-attempts/:id/code/:questionId` | - | the last saved source and language (restores after refresh) |

### 3.5 UI
Problem statement, input format, output format, constraints, samples, language selector, monospace editor (a plain textarea with Tab handling; no external library), **Run Code**, **Submit Answer**, per-case result table, status chip (OK / Compile error / Runtime error / Time limit / Unavailable). An "unavailable" state replaces the buttons when no provider is configured. Same card styling as the other question types.

## 4. Security boundaries
1. **No execution on the main backend**: no `child_process`, `vm`, `eval` or dynamic `require` in `services/codeExecution/*`. A test greps the folder for them.
2. Provider selection is server configuration only; the client cannot choose a provider.
3. Hidden test cases and expected outputs are never serialised to a browser (selects exclude them; a test scans every response).
4. Limits: source <= 50 KB, stdin <= 10 KB, output <= 64 KB, allow-listed languages, per-attempt run cap (30), per-user rate limit, provider call timeout.
5. Ownership and deadline checks: only the attempt's owner; refused after the deadline or once submitted; developers use dev attempts only.
6. Source is stored and displayed as text (`textContent`), never as HTML.
7. Developer routes: the authorization chain in section 2.1; unmounted in production.
8. No outbound network call is made by any new code; no paid or external service is referenced.
9. Dev attempts remain isolated: coding submissions of a dev attempt never touch mastery or results.

## 5. Affected files
**New (backend):** `middleware/requireDeveloper.ts`; `controllers/devExam.controller.ts`; `routes/devExam.routes.ts`; `services/devExam.service.ts`; `services/userRole.service.ts`; `services/codeExecution/{provider.ts,noneProvider.ts,fakeProvider.ts,registry.ts}`; `services/codingService.ts`; `controllers/code.controller.ts`; `scripts/bootstrapDeveloper.ts`; two proposed migrations + rollbacks; tests.
**Modified:** `schema.prisma` (new models), `routes/index.ts` (conditional dev mount; code routes), `services/exam.service.ts` (coding hooks; dev-attempt hooks), `services/examSelection.service.ts` (coding candidates), `frontend/index.html` (developer panel, banner, coding panel), `package.json`, `.env.example` (`DEV_TOOLS_ENABLED=false`, `CODE_EXEC_PROVIDER=none`).
**Untouched:** Topic Assessment, the Assessment Hub logic, mastery formulas, existing student UI.

## 6. Test strategy
- **Unit:** provider contract for every `RunStatus` and the unconfigured case; limit enforcement; selection with and without coding candidates; role/authorization decisions as pure functions.
- **Integration (`minova_test`):** developer authorization matrix (no flag, production env, unset env, student role, developer role, admin, stale token); dev attempt full lifecycle (start without prerequisites, timer expiry, first/second tab switch, submit, grading, review, reset); proof that dev attempts leave mastery, `TopicExamResult`, learning paths, analytics, the developer's real unlock/attempt count unchanged; code run/submit with the fake provider (success, compile error, runtime error, timeout, memory, output limit, provider error); hidden-case non-disclosure (scan all responses); caps; ownership; after-deadline refusal; unavailable state.
- **UI (Chromium):** developer panel visible only to allowed accounts; test attempt banner; coding editor, language switch, run, results, unavailable state; student UI unchanged.
- **Static:** no execution primitives in the adapter folder; no outbound network in new code.
- **Regression:** every existing suite.

## 7. Rollback strategy
Per sub-phase and independent: unset `DEV_TOOLS_ENABLED` (tools disappear) / set `CODE_EXEC_PROVIDER=none` (coding becomes unavailable and is never selected); revert the commit; each migration has a `rollback.sql` that drops only its own new tables; developer test attempts can be removed with the `isDevTest = true` filter. No student data is involved at any step.

## 8. Order of work
5a roles + bootstrap + dev backend + tests -> 5b dev UI -> 5c adapter, fake provider, grader, migration -> 5d coding UI. Migrations go to `minova_test` only until separately approved for dev.

## 9. Future provider extension plan (nothing here is built or approved)
The adapter in section 3 is the only integration point, so a real sandbox can be added later without touching the exam UI, the grader or the database.
1. **Contract first.** Any new provider must pass the same provider contract test-suite that the fake provider passes (every `RunStatus`, limits, concurrency, timeouts, large output, unavailable behaviour). A provider that fails the suite is not selectable.
2. **Isolation requirements (a checklist for the owner to approve, not an implementation):** a separate host or service, never the application server; no network access from the sandbox; a read-only root file system with a small throw-away writable area; CPU, memory, process-count, file-size and wall-clock limits; a non-root user; one fresh sandbox per run (no state between students); no access to the application's database, environment variables or files; compile and run as separate steps with separate limits.
3. **Operational requirements:** a bounded work queue with back-pressure and a per-student concurrency cap, so an exam rush cannot exhaust it; health checks that make `isConfigured()` return false when the sandbox is down (the exam then simply stops selecting coding questions); structured logs without student source in plain text; secrets only in server configuration.
4. **Cost and approval gate.** Any hosted or paid option (or a self-hosted service that needs new infrastructure) is a separate decision with its cost, data-handling and availability written down first. Nothing is purchased, subscribed to or contacted without the owner's explicit approval.
5. **Rollout.** Enable on `minova_test` with the fake provider -> enable the real provider for developer test attempts only -> enable for one low-stakes topic -> widen. Rolling back is setting `CODE_EXEC_PROVIDER=none`.
6. **Language additions** (for example another language) are one entry in the provider's `languages()` plus starter code per problem; no schema change.
