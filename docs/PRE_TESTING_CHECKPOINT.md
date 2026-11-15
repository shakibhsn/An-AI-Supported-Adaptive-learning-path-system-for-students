# Pre-testing checkpoint

2026-11-09, branch `feature/uiu-syllabus-alignment`. Everything here comes from code inspection, read-only database queries, mock or local tests, or documentation work.

**Not done:** no real accounts, grants, question verification or publication, real AI test calls, migrations, commits or deployments. The one real Groq Adaptive Learning call recorded today came from the owner's own use of the running app.

## 1. AI providers (Phase A)

| Feature | Provider now (`ADAPTIVE_PROVIDER=groq` in `.env`) |
|---|---|
| AI chat tutor | Groq |
| Adaptive Learning card | Groq. The server's own result-based insights are always shown, even without AI. |
| Learning plan / progress analysis | Groq |
| Short-answer / rubric grading | Groq, then keyword grading |
| Gemini | Disabled and unverified; never called. The code is kept. |

**Safety controls in place, and tested with mocks:**

| Control | Setting |
|---|---|
| Groq requests in flight at once | at most 6 (`GROQ_MAX_CONCURRENT`), queue of 20 |
| Groq circuit breaker | opens after 5 failures, 30 s cool-down |
| Groq per-minute budget | 28 (`GROQ_RPM_LIMIT`), with a 75% grading share |
| Submit-time grading | no retry, 15 s per attempt, 20 s overall limit |
| Chat, plan and analysis | up to 2 retries within a 40–45 s limit |

**No duplicate calls:**
- Unchanged evidence returns the stored recommendation (tested).
- At most 3 new recommendations per student per hour.
- Per-student AI request limit.
- Only one provider per request.

## 2. Database and backend (Phase B), from a read-only audit

The audit script is `backend/scripts/pretestReadOnlyAudit.ts`. Every query runs in a READ ONLY transaction.

| Check | `studyguard` | `minova_test` |
|---|---|---|
| Migrations | 13 applied, 0 failed or pending, latest `20261114090000_testing_topic_final` | 7 recorded (test database built by scripts), latest the same |
| Courses / topics | CA 10, DBMS 10, DSA 8, OOP 10, OS 9, SPL 10 = **57** | test fixtures |
| Users / roles | 157 users, **1 DEVELOPER** | test fixtures |
| Practice questions / active materials | 2,134 / 200 | 0 / 0 |
| **Final Test question bank** | **empty: 0 published, 0 topics with a Final Test** | test fixtures |
| Isolation checks | 0 official attempts by developers, 0 stuck in-progress attempts, 0 completed without a score | same |
| Active testing grants | 10 topic-assessment + **1 course-exam** (left from earlier work). **Correction (closure audit):** all 11 are stored as ACTIVE but have **expired** and were never used, so none can start a session. See `PRE_TESTING_CLOSURE.md` §5. | 0 |
| Scratch databases | 12 `minova_restore_check_*` / `minova_exam_migration_check_*` copies (deleting them needs approval) | — |

**Already covered by passing suites:**
- Timer, autosave, auto-submit, refresh recovery, server-side isolation and question selection: `topicFinalTest`, `topicExam`, `finalTestBrowser`, `courseExamResilience`.
- Empty question bank (Final Test reported unavailable) and unavailable materials: `topicFinalTest`, `materialResource`, and the student portal's material navigation test.

## 3. Security (Phase C)

| Item | Status |
|---|---|
| Student data isolation | Tested (ownership checks, 404 on another student's data; Adaptive Learning uses only the session's student) |
| Roles | Developer routes need authentication plus a developer/content role. Students can't self-verify or publish. Sign-up never grants a role. |
| Testing grants | Enforced on the server, per student, per topic, extend/revoke (tested) |
| API keys | Server-only; 0 key references in the frontend; the logger redacts them |
| Session expiry | JWT, 7 days (configurable with `JWT_EXPIRES_IN` after today's change; see the main report) |
| **Logout** | **The client clears the token, but the server does NOT invalidate it** (stateless JWT). See 3.1. |
| Login limits | 20 per 15 min per IP+email, 300 per IP; per-student API limits |
| Error leakage | Internal details hidden unless `NODE_ENV=test`; database outage returns 503 |
| Audit log | Question-bank lifecycle and testing grant/extend/revoke are logged. Logins, logouts and role changes are **not** logged. |

### 3.1 Server-side logout: needs a migration (not applied)

**Problem:** a token copied before logout stays valid until it expires (7 days by default).

**Proposed change** (additive, non-destructive, needs approval):
```sql
ALTER TABLE "User" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
```

**Code:**
- `signToken` adds `tv: user.tokenVersion` to the token.
- `requireAuth` rejects a token whose `tv` differs from the stored value. That's one primary-key read, which can be cached for about 30 s.
- Logout and password change do `tokenVersion = tokenVersion + 1`. This logs the user out of every device.

**Until then:** set a short `JWT_EXPIRES_IN` (for example `12h`) for the pilot, and use shared computers carefully.

## 4. Question bank and syllabus (Phase D)

- **Drafts:** 57/57 topics and 1,140 questions (855 problem-solving: 513 × 5-mark and 342 × 10-mark; 285 short-theory). The validator reports 0 errors and 795 numeric answers were recomputed by code.
- **Status:** all DRAFT / UNVERIFIED. None is in `studyguard`.
- **Review flags** (`docs/topic-exam/QUESTION_BANK_REVIEW_FLAGS.md`):

| Flag | Count |
|---|---|
| Near-duplicates | 0 |
| Possibly ambiguous wording (mostly the word "some"; reviewer to confirm) | 7 |
| Time outliers | 0 |
| Short model answers on 10-mark questions | 8 |
| Subtopics the outline doesn't confirm (reviewer decides IN or OUT) | **209** |

- **Syllabus gaps:** see `backend/content-drafts/final-test/SYLLABUS_NOTES.md`.
- **Extensibility:** courses, topics and subtopics come from data (`syllabus.json`, database rows). There is no course-specific code in the exam engine.

### Human-review checklist (per question; the reviewer must not be the author)

This matches the in-app checklist keys.

1. **Stem correct:** clear, solvable, university level, all needed data given, no contradictions.
2. **In outline:** the topic and subtopic are taught in this course. Use IN_OUTLINE with the week reference, or reject.
3. **Solution correct:** re-solve independently; check the model answer and worked solution, including every number.
4. **Rubric sums to marks:** each criterion is observable and fair, and partial credit is sensible.
5. **Difficulty appropriate:** 5-mark = MEDIUM (about 9 min), 10-mark = HARD (about 18 min), theory = 2 marks (about 3 min).
6. **No duplicate** of another question in the bank or of a practice question.
7. **Time reasonable** for a student at pass level.
8. **No answer leak** in the stem.

Then: verify (a second Developer), set the outline status, and publish explicitly.

**Minimum to open a topic's Final Test:** at least 5 problem-solving + 5 theory questions VERIFIED + PUBLISHED for that topic.

### Content blockers

- There is **no published Final Test question in `studyguard`**, so no topic's Final Test can run. This needs:
  1. approval to import the drafts as DRAFT;
  2. a second human reviewer;
  3. explicit publication.
- Only **1 DEVELOPER** account exists. Verification needs a different person, so a second Developer/reviewer account is needed (approval).

## 5. Load and performance (Phase E)

**Existing measurements** (local PC, mock AI): 10/30/50/100 simultaneous students, 0 errors, 0 timeouts.

**Bottlenecks:**
- **Login bursts:** bcrypt cost 12. At 100 simultaneous logins the median was 9.6 s; at 30 it was 1.1 s. A 5–15 student pilot is fine. For large classes, stagger logins or tune `PASSWORD_WORKERS`.
- **AI grading capacity:** about 21 AI-graded answers per minute on the current Groq key. The rest are keyword-graded and need instructor review.
- **Final Test submit:** p95 ≤ 220 ms. No slow queries, and memory was under 240 MB at 100 users.

**Not claimed:** any capacity on a hosted server. Only the local 100-user test exists.

**Campus-network risk (resolved for Tailwind, 2026-11-10):** the page used to load Tailwind from an unversioned development build at `www.gstatic.com/antigravity/web/dev/tailwindcss.min.js`; if that was blocked or slow, pages were unstyled (this happened once in a regression run). Tailwind 3.4.17 is now compiled locally and embedded in `index.html`. Still external: Google Fonts (system-font fallback) and the YouTube player (link fallback).

## 6. Pilot readiness (Phase F): checklists only, nothing created

### Developer account readiness
- [ ] Two Developer accounts (author and reviewer are different people). Currently 1 exists; the second needs approval.
- [ ] Both can open the Developer console: question bank, testing access, monitor.
- [ ] Reviewer has practised verify, outline and publish on `minova_test`.

### Pilot student accounts (5 students)
- [ ] Students self-register with their university email (or the owner approves creating accounts).
- [ ] Confirm each student's courses and that no role is attached.
- [ ] Tell each student the passwords are their own; no shared accounts.

### Individual grant test cases (run first with 1 test student)
1. Grant an Easy test session for topic X → the student sees it only on topic X; it's marked "not counted"; official progress is unchanged.
2. Extend → the new expiry is shown. Revoke → it disappears and the API refuses it.
3. A Final Test grant for topic X → the timer persists across a refresh; auto-submit at the deadline.
4. Student B tries student A's grant through the API → 404.
5. After the session, the official Easy/Medium/Hard status and attempt counts are unchanged.

### Five-student pilot scenario (about 90 minutes, supervised)
1. **10 min:** log in; open the course page; check the Adaptive Learning card.
2. **20 min:** study materials (StudyGuard timer); chat-tutor question.
3. **25 min:** Easy assessment for the assigned topic, then review answers.
4. **25 min:** a granted Final Test testing session (once questions are published).
5. **10 min:** feedback form.

The supervisor watches the Developer monitor and the server log the whole time.

### Feedback form structure
- Ease of login and navigation (1–5).
- Clarity of questions (1–5), plus the IDs of unclear questions.
- Timer fairness (1–5).
- Usefulness of recommendations and tutor (1–5).
- What confused you? What broke? Device and browser.

### Bug reporting and severity

| Severity | Meaning | Action |
|---|---|---|
| P1 | Lost answers, wrong score, access to others' data, can't log in | Stop the pilot session; fix before continuing |
| P2 | Feature broken with a workaround | Fix before the next session |
| P3 | Cosmetic or wording | Batch |

A report needs: time, student (pilot code, not name), screen, steps, screenshot, severity.

### Testing vs official separation checks
- [ ] Testing attempts are `isDevTest`/testing records and never change mastery, unlocks or official attempt counts (covered by tests; re-check in the pilot with the audit script).
- [ ] The audit script shows 0 official attempts by developers.

## 7. Backup and restore

The backup and restore-verify scripts and the rehearsal are documented (`RESTORE_REHEARSAL_PLAN_V2.md`). `minova_restore_check_20261108_143306` is kept as instructed. There is no scheduled or off-site backup yet.

**Before the pilot:** take a fresh `studyguard` backup and restore-verify it.
