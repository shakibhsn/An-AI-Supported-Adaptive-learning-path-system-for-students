# Unified architecture v2 - owner decisions applied (DESIGN ONLY)
Supersedes `UNIFIED_ARCHITECTURE.md` (v1) where they differ; v1 section 1 (verified findings about the existing system) still applies and is not repeated. Nothing here is implemented. No code, database, migration, import, seed, role, scratch database, Git or deployment action was taken. Tags: **[EXISTS]** verified in code/data; **[PROPOSED]** not built.

## 0. Owner decisions and where they are applied
| # | Decision | Applied in |
|---|---|---|
| 1 | 120 min for 40 questions, adjustable per course after real-student testing | s2 |
| 2 | 24 problem-solving x 5 marks + 16 short-theory x 2 marks; marks-based partial credit | s2, s3, s5 |
| 3 | Zero verified content is a critical blocker; draft the 174 OS/CA/DBMS solutions in parallel; drafting is not verification | s11, s12 |
| 4 | Asynchronous grading with review queue; not the 60 s synchronous call; no blind concurrency increase; keep status, retries, partial results, audit | s5 |
| 5 | Separate database tables for real-student testing attempts; shared engine where practical; strict DB- and service-level separation | s4 |
| 6 | `topicId` relaxation not applied. **Option B APPROVED (architecture only)**: `ExamAttempt` and all its constraints stay unchanged; a separate `CourseExamAttempt` architecture; per-topic exam code and APIs preserved; course migrations designed independently | s2B, s2F (new), `TOPICID_RELAXATION_REVIEW.md` |
| 7 | Narrow Developer-granted use of explicitly selected unverified questions, testing sessions only, audited | s6.3 |
| 8 | Limited, audited Admin verifier exception; production disabled | s6.2 |
| 9 | Revocation blocks new attempts/grants; started attempt may finish; documented and audited | s7.4 |
| 10 | No coding in Course Exam v1 | s2, s9 |
| 11 | Two-day phases as baseline; verification in parallel; never claim exam-ready before verification | s12 |

## 1. Course exam configuration (defaults are data, not code) [PROPOSED]
Seed values (stored in `CourseExamConfig`, editable per course; `enabled` defaults to **false**):
```
durationSeconds 7200 (120 min) | passPercentage 80 | maxAttempts 3 | cooldownHours 24 | minPoolDepth 2
structure.sections = [
  { "type": "PROBLEM_SOLVING", "count": 24, "marksEach": 5, "expectedMinutes": 3.5 },
  { "type": "SHORT_ANSWER",    "count": 16, "marksEach": 2, "expectedMinutes": 1.5 } ]   // total 152 marks, MCQ 0
```
Validation errors (the exam never unlocks while any applies; students see only "not available yet", developers see the code): `CONFIG_MISSING`, `CONFIG_NO_TOPICS`, `CONFIG_INCONSISTENT` (topic not in course/inactive/not core/duplicate; a section type the course has no questions for; marks or rubric sums wrong), `COVERAGE_SHORTAGE`, `TIME_INFEASIBLE`, `CODING_NOT_SUPPORTED` (decision 10: a CODING section is rejected in v1).
Timing rule: error if sum(expectedMinutes) > duration; warning if sum x 1.10 > duration. With the seed values: 24 x 3.5 + 16 x 1.5 = 108 min of work, x 1.10 = 118.8 <= 120 min, so it validates but with only a ~10 % buffer; the real-student pilot (testing sessions) decides whether to adjust duration per course.
Marks: stored per question version as decimal marks; a rubric's criteria marks must sum to the question's marks (PS 5, SA 2; criteria may use 0.5 steps; partial credit per criterion in {0, 0.5, 1} of its marks). Short-theory is graded on concepts, never exact wording. Retake/cooldown stay per-course configuration (default 3 attempts, 24 h); extra attempts only by an audited grant.
Selection: pool = VERIFIED + PUBLISHED + IN_OUTLINE versions on ACTIVE questions of the required topics; per-section counts allocated round-robin across required topics (every topic >= 3 questions in total); unseen first; no duplicates; shortage => `COVERAGE_SHORTAGE`, never padded. `CourseExamTopic` is the explicit required-topic list generated from the manifests' literal `exam.eligible` fields.
Completion: official pass writes `CourseExamResult` (course completion + "Course Master"), calls the existing `regeneratePath(userId, courseId)`; topic mastery is never written.

## 2. Exact schema (Prisma-style, EXPAND-ONLY; none applied)
All new tables; no existing table is altered (decision 6, Option B). Existing per-topic tables stay, deprecated.
### A. Question bank and audit
```
model ExamQuestion {
  id String @id @default(cuid()); courseId String; topicId String; subtopic String?
  questionType String               // existing bank values: PROBLEM_SOLVING | SHORT_ANSWER (shown as "Short theory"); future: MCQ ...
  lifecycle String @default("ACTIVE") // ACTIVE | DISABLED | ARCHIVED
  legacyPracticeQuestionId String? @unique
  currentPublishedVersionId String? @unique   // FK ExamQuestionVersion, DEFERRABLE
  createdById String; createdAt DateTime @default(now()); archivedAt DateTime?; archivedById String?
  @@index([courseId, topicId, questionType, lifecycle]) }
model ExamQuestionVersion {
  id String @id @default(cuid()); questionId String; versionNo Int
  stem String; options Json?; difficulty String; marks Float; expectedMinutes Float
  rubric Json; expectedConcepts Json?; workedSolution Json?
  solutionStatus String @default("NONE")        // NONE | UNVERIFIED | VERIFIED
  outlineStatus String @default("UNKNOWN"); outlineRef String?   // IN_OUTLINE | OUT_OF_OUTLINE | UNKNOWN
  verificationStatus String @default("UNVERIFIED")               // UNVERIFIED | VERIFIED
  publicationStatus String @default("DRAFT")                     // DRAFT | PUBLISHED
  verifiedUnderExceptionId String?                               // FK VerificationException
  stemHash String; authorId String; verifiedById String?; verifiedAt DateTime?
  publishedById String?; publishedAt DateTime?; solutionVerifiedById String?; solutionVerifiedAt DateTime?
  createdAt DateTime @default(now())
  @@unique([questionId, versionNo]); @@index([verificationStatus, publicationStatus]); @@index([stemHash]) }
  // DB CHECKs: marks > 0; expectedMinutes > 0;
  //   publicationStatus <> 'PUBLISHED' OR (verificationStatus = 'VERIFIED' AND outlineStatus = 'IN_OUTLINE')
  // DB TRIGGER: content columns (stem, options, rubric, marks, ...) cannot change once VERIFIED or once referenced by any attempt-question row
model ExamQuestionVerification { id; versionId; reviewerId; outcome ("APPROVED"|"CHANGES_REQUESTED"); checklist Json
  // {stemCorrect, inOutline, solutionCorrect, rubricSumsToMarks, difficultyAppropriate, noDuplicate, timeReasonable, noAnswerLeak}
  note String?; exceptionId String?; at DateTime @default(now()); @@index([versionId]) }
model VerificationException { id; versionId; authorId; approvedById (ADMIN); reason String (>= 20 chars); status ("USED"|"WITHDRAWN"); createdAt
  // one row per verification that bypassed the author != reviewer rule; reported; re-review recommended
  @@unique([versionId, createdAt]) }
model AuditLog { id; at DateTime @default(now()); actorId String; actorRole String; action String; entityType String; entityId String
  before Json?; after Json?; reason String?; requestId String?; @@index([entityType, entityId, at]); @@index([actorId, at]) }
  // DB TRIGGER: UPDATE and DELETE are rejected (append-only)
```
### B. Course exam (official)
```
model CourseExamConfig { id; courseId String @unique; enabled Boolean @default(false); durationSeconds Int @default(7200)
  passPercentage Float @default(80); structure Json; maxAttempts Int @default(3); cooldownHours Int @default(24)
  reviewMode String @default("PASS_OR_EXHAUSTED"); minPoolDepth Float @default(2); achievementTitle String?; passMessage String?; supportMessage String?
  schemaVersion Int @default(1); updatedById String?; createdAt; updatedAt }
model CourseExamTopic { courseId String; topicId String; sortOrder Int @default(0); @@id([courseId, topicId]) }
model CourseExamAttempt {                    // OFFICIAL attempts and the developer's own isDevTest attempts ONLY
  id String @id @default(cuid()); userId String; courseId String; attemptNumber Int @default(1); isDevTest Boolean @default(false)
  status String @default("in_progress")      // in_progress | submitted | grading | review_pending | completed | expired
  startedAt; deadlineAt; submittedAt?; submitReason?; autoSubmitted; configSnapshot Json; servedQuestions Json   // frozen version snapshots incl. rubric (server-side only)
  savedAnswers Json @default("{}"); rev Int @default(0); tabSwitchCount; warningState; warningShownAt?; warningAnsweredAt?; eventIds Json @default("[]")
  gradingStartedAt?; gradedAt?; finalizedAt?; score Float?; maxScore Float?; percentage Float?; passed Boolean?; results Json?; resultSummary Json?
  shortage Json?; createdAt; updatedAt
  @@index([userId, courseId]); @@index([status, deadlineAt]) }
model CourseExamAttemptQuestion { id; attemptId (FK cascade); position Int; questionVersionId (FK restrict); topicId String
  marks Float; awardedMarks Float?; graded Boolean @default(false); @@unique([attemptId, position]); @@unique([attemptId, questionVersionId]); @@index([questionVersionId]) }
model CourseExamResult { id; userId; courseId; bestPercentage Float; bestAttemptId (FK CourseExamAttempt); passed Boolean; passedAt DateTime?; attemptsUsed Int; achievementTitle String?
  @@unique([userId, courseId]) }
  // DB TRIGGER: bestAttemptId must reference an attempt with isDevTest = false
```
### C. Asynchronous grading
```
model AnswerGradingJob { id; courseAttemptId String?; testingAttemptId String?; questionVersionId String
  status String @default("QUEUED")   // QUEUED | RUNNING | DONE | NEEDS_REVIEW | CANCELLED
  reason String?                     // LLM_UNAVAILABLE | LOW_CONFIDENCE | DISAGREEMENT | EVIDENCE_CAP | MAX_RETRIES | MANUAL
  attempts Int @default(0); maxAttempts Int @default(4); nextRunAt DateTime @default(now()); priority Int @default(0)
  lockedBy String?; lockedAt DateTime?; answerText String          // answer frozen at submit time
  deterministic Json?; llm Json?; criterionMarks Json?; awardedMarks Float?; maxMarks Float
  source String?                     // DETERMINISTIC | LLM | HYBRID | MANUAL
  confidence Float?; lastError String?; createdAt; startedAt?; finishedAt?
  @@unique([courseAttemptId, questionVersionId]); @@unique([testingAttemptId, questionVersionId]); @@index([status, nextRunAt]) }
  // DB CHECK: exactly one of courseAttemptId / testingAttemptId is set; FKs to CourseExamAttempt / TestingExamAttempt (cascade)
model GradingEvent { id; jobId (FK cascade); at; event String; actorId String?; detail Json?  @@index([jobId, at]) }   // append-only trigger
```
### D. Real-student testing (separate tables, decision 5)
```
model TestingOverride { id; studentId; grantedById; courseId; scopeType String   // COURSE_EXAM | TOPIC_ASSESSMENT
  topicId String?; difficulty String?       // EASY|MEDIUM|HARD for TOPIC_ASSESSMENT
  reason String (required); expiresAt DateTime; maxSessions Int @default(1); sessionsUsed Int @default(0)
  unverifiedPolicy String @default("NONE")  // NONE | LISTED_ONLY  (only COURSE_EXAM scope; see s6.3)
  status String @default("ACTIVE")          // ACTIVE | REVOKED | EXPIRED | EXHAUSTED
  revokedAt DateTime?; revokedById String?; revokeReason String?; firstUsedAt?; lastUsedAt?; createdAt
  @@index([studentId, status, expiresAt]) }
  // DB CHECK: TOPIC_ASSESSMENT needs topicId + difficulty; COURSE_EXAM needs neither; unverifiedPolicy <> 'NONE' only for COURSE_EXAM
model TestingOverrideQuestion { overrideId; questionVersionId; addedById; addedAt; @@id([overrideId, questionVersionId]) }   // explicit, bounded (<= 20)
model TestingExamAttempt { same columns as CourseExamAttempt (without isDevTest) + overrideId String (NOT NULL, FK restrict) + studentId; no FK to any result table }
model TestingExamAttemptQuestion { same as CourseExamAttemptQuestion + verificationAtServe String }   // UNVERIFIED rows are the audited exceptions
model TestingAssessmentAttempt { id; overrideId (NOT NULL FK); userId; courseId; topicId; difficulty; questionIds Json; servedQuestions Json?; status String @default("in_progress")
  startedAt; completedAt?; score?; maxScore?; percentage?; answers Json?; subtopicBreakdown Json?; createdAt  }   // mirrors AssessmentAttempt's columns
```
### F. Option B - how the course exam sits beside the per-topic exam (APPROVED architecture; nothing applied)
- **`ExamAttempt` is never altered**: `topicId TEXT NOT NULL`, `ExamAttempt_topicId_fkey`, `ExamAttempt_userId_topicId_idx`, its 31 columns and the inbound `CodeSubmission.attemptId` foreign key stay exactly as on dev today (0 rows).
- **Course attempts live only in `CourseExamAttempt`** (+ `CourseExamAttemptQuestion`, `CourseExamResult`). Its foreign keys: `userId -> User`, `courseId -> Course` (the course's `CourseExamConfig` is found by `courseId`, and its values are frozen into `configSnapshot`); each served question references `ExamQuestionVersion`, never a `Topic` as the attempt's scope (topics appear per question for reporting only). No foreign key goes between `CourseExamAttempt` and `ExamAttempt`, and no official table references any `Testing*` table.
- **Preserved, unchanged**: `exam.service.ts`, `devExam.service.ts`, `examEligibility.service.ts`, `exam.routes.ts`, `/topics/:id/exam/*`, `/dev/exam/topics/:id/*`, the coding tables and `TopicExamSettings`. They keep working for any caller and stay dark in the UI once the course UI is live (soft switch `examEligible=false` is still a separate approval). They become dormant, not deleted.
- **New code is additive**: new service files and routes only (`/course-exams/*`, `/final-exam-attempts/:id/*`, `/testing-attempts/:id/*`, `/dev/question-bank/*`). Shared pure logic (timing, autosave merge, tab-switch rules) is extracted into helpers that both old and new code call; the old code path is not rewritten, and its tests stay green as the regression guard.
- **The store interface** (`OfficialStore` vs `TestingStore`) is implemented for `CourseExamAttempt*` and `Testing*`; there is no implementation for `ExamAttempt`, so nothing can reach the old table by accident.
- **Independent migrations** (each expand-only, own rollback, own rehearsal, own approval). Dependencies are foreign keys only: M4a (question bank, audit) depends on nothing new; M4b (course exam, grading) depends on M4a (`ExamQuestionVersion`); M5 (testing) depends on M4a and M4b (`ExamQuestionVersion`, `CourseExamConfig`); M6 (restricted role) depends on M5. Each can be rehearsed on a restored copy by applying only its predecessors. None touches an existing table, so the existing per-topic tables need no guard against emptiness.

### E. Unchanged / deprecated
Untouched: `AssessmentAttempt` (58 real rows), `TopicMastery`, `LearningPath`, `LearningActivity`, `ExamAttempt`, `CodeSubmission`, `PracticeQuestion`, `UserRole`, `TopicExamSettings`. Deprecated and not read by new code (never deleted now): `ExamConfig`, `TopicExamResult`, `DevExamOverride`, legacy `ContentReview`.

## 3. Relationships
Course 1-N CourseExamTopic N-1 Topic; Course 1-1 CourseExamConfig; Course/Topic 1-N ExamQuestion 1-N ExamQuestionVersion 1-N ExamQuestionVerification (+ VerificationException); CourseExamAttempt 1-N CourseExamAttemptQuestion N-1 ExamQuestionVersion; CourseExamAttempt 1-N AnswerGradingJob 1-N GradingEvent; User 1-N CourseExamAttempt; CourseExamResult N-1 CourseExamAttempt (official only); TestingOverride 1-N TestingExamAttempt / TestingAssessmentAttempt / TestingOverrideQuestion; AuditLog references entities by type+id (no FK, append-only).

## 4. Testing separation: three layers [PROPOSED]
1. **Database.** Real-student testing attempts live only in `TestingExamAttempt` / `TestingAssessmentAttempt`. No official table has a foreign key to them; `CourseExamResult.bestAttemptId` can only point to `CourseExamAttempt` (and a trigger rejects dev-test attempts). `AssessmentAttempt`, `TopicMastery`, `LearningPath`, `LearningActivity` and every official reader are never queried by testing code. Optional hardening (recommended, a DB change that needs its own approval): a restricted PostgreSQL role for the testing code path with INSERT/UPDATE/SELECT only on the testing tables and SELECT on question/config tables, used by a second Prisma client (`TESTING_DATABASE_URL`); then even a code bug cannot write an official table (permission denied). Required in production, optional in development.
2. **Service.** The shared engine is reached through one store interface (create, load, lock-for-update, save answers, claim submit, finalize). `OfficialCourseStore` and `TestingExamStore` (and the two assessment stores) implement it. Pure logic is shared: timing/tab rules, selection, rubric scoring, answer validation. **Finalization is not shared:** `finalizeOfficial` (the only code that writes results, completion, achievements, learning path) lives in the official module; `finalizeTesting` writes only testing tables. Code under `services/testing/**` may not import mastery, learning-path, profile, analytics or result modules (a static import test fails the build if it does); official modules never import testing modules.
3. **Routes.** Separate URL namespaces: `/final-exam-attempts/:id/*` (official) and `/testing-attempts/:id/*` (testing), so the URL itself selects the store; both are served by the same parameterised handlers.
Never affected by testing sessions: topic mastery, official progress, learning paths, achievements, course completion, analytics, profile counts, unlock calculations (they never count as prerequisites), official attempts used, cooldown, official seen-question tracking.

## 5. Asynchronous grading design [PROPOSED]
**Why not the current path:** [EXISTS] grading today is synchronous inside the submit request: `MAX_PARALLEL_GRADING = 3`, `GRADING_DEADLINE_MS = 60 s`, one LLM call per written answer through a `ConcurrencyGate` of 6 concurrent / 20 queued / 10 s queue wait and a circuit breaker (5 failures, 30 s). 40 written answers per submission do not fit, and raising concurrency would also starve the interactive AI features that share the same gate and the provider's limits.
**State machine.** Attempt: `in_progress -> submitted -> grading -> completed`, or `-> review_pending -> completed` when any answer needs a human. Submit atomically locks answers (claim `in_progress -> submitted`), creates one `AnswerGradingJob` per answered question (answer text frozen), marks unanswered questions 0/DONE immediately, computes an instant deterministic provisional score, and returns at once (no waiting for the LLM).
**Official consequences only when `completed`:** `CourseExamResult`, pass/fail, "Course Master", completion, path regeneration. An attempt with unresolved jobs never passes or fails officially; the student sees "provisional: x of y marks graded so far", per-question statuses (graded / pending / needs review) and an ETA, never a silent score.
**Worker.** An in-process background loop (the same pattern as the existing exam sweeper) claims jobs with `UPDATE ... WHERE id IN (SELECT id FROM "AnswerGradingJob" WHERE status='QUEUED' AND "nextRunAt" <= now() ORDER BY priority, "createdAt" FOR UPDATE SKIP LOCKED LIMIT n)`. It needs no new infrastructure, survives restarts (jobs are rows), and several processes could share it safely.
**Resource limits (checked against the existing gate).**
- Worker concurrency `GRADING_WORKER_CONCURRENCY` default 2, and never more than `GROQ_MAX_CONCURRENT - 2` so at least two gate slots stay free for interactive features.
- Token-bucket limiters `GRADING_RPM_BUDGET` and `GRADING_TPM_BUDGET`. **The real Groq account limits are not known to me and must be supplied; the defaults are deliberately conservative.** Backoff honours `Retry-After` on 429.
- Circuit breaker open => the worker pauses; jobs stay QUEUED (they are not failed).
- Capacity formula (to be filled with the real limits): calls per submission <= 40; tokens per call about prompt 500 + output budget 600 = ~1,100 (`shortAnswerEval` budget is 600, including reasoning tokens) => up to ~44k tokens per submission; submissions per minute = min(RPM / 40, TPM / 44,000). Backpressure: submissions are always accepted (answers are safe), grading ETA is derived from queue depth; a developer dashboard shows depth, oldest job age, failure rate and NEEDS_REVIEW count.
**Retries and partial results.** Retryable errors (rate limited, timeout, 5xx, network) retry with exponential backoff + jitter (15 s, 1 min, 4 min, 15 min), `maxAttempts` 4, then NEEDS_REVIEW with reason MAX_RETRIES and the deterministic provisional marks. Malformed JSON twice => NEEDS_REVIEW. A job stuck RUNNING longer than 3 x the call timeout is re-queued. Each finished job is committed on its own, so a crash loses nothing. Results are idempotent: writes require `status = RUNNING AND lockedBy = me`; `UNIQUE(attempt, question)` prevents duplicates; finalization is one atomic claim.
**Marking pipeline per answer.** (1) deterministic matcher gives evidence per rubric criterion (normalised tokens, stemming, synonyms); (2) the LLM judges each criterion with the rubric, returning strict JSON `{criterionId, awardedFraction, quote}`; it cannot exceed a criterion's marks or add criteria; (3) reconcile: no deterministic evidence for a mandatory term + LLM full marks => capped and NEEDS_REVIEW (EVIDENCE_CAP); large disagreement => NEEDS_REVIEW (DISAGREEMENT); low confidence => NEEDS_REVIEW; LLM unavailable => deterministic provisional + NEEDS_REVIEW (LLM_UNAVAILABLE).
**Review queue.** A Developer/Admin reviewer sees the question, rubric, student answer, deterministic evidence and LLM output, sets per-criterion marks with a reason; every action is a `GradingEvent` and an `AuditLog` entry; resolution may complete the attempt (finalization runs once). Later adjustments of a completed attempt are ADMIN-only, reasoned, audited, and recompute the result (a pass/fail change needs explicit confirmation).
Existing synchronous grading stays for the legacy per-topic exam and Topic Assessments (unchanged).

## 6. Question bank governance [PROPOSED]
### 6.1 Normal workflow
Draft -> automatic checks -> optional AI pre-review (assistive, never sets a status) -> human review by someone other than the author -> VERIFIED -> publish by ADMIN -> coverage gate. A new edit is a new version; the old one stays live until the new one is verified and published. Only VERIFIED + PUBLISHED + IN_OUTLINE versions of ACTIVE questions enter OFFICIAL exams (enforced in the selection query, in the service, and by the database CHECK on publication).
### 6.2 Limited Admin verifier exception (decision 8)
Default OFF (`VERIFIER_EXCEPTION_ENABLED=false`); never active when `NODE_ENV=production` until separately approved. When enabled: ADMIN only; one exception per version; mandatory reason (>= 20 characters); a `VerificationException` row records the author, the approving admin, the reason and the content (version id); the checklist is still mandatory; the version carries a visible "verified under exception" mark and appears in an exception report; a daily cap (default 25) stops bulk bypass; a second-person re-review is recommended later. It is never automatic and never used by any bulk action.
### 6.3 Unverified questions in real-student testing (decision 7)
Only for `COURSE_EXAM` testing overrides with `unverifiedPolicy = LISTED_ONLY`. The granting Developer selects specific question versions (`TestingOverrideQuestion`, at most 20, each must exist, not archived, not OUT_OF_OUTLINE); only those unverified versions may be served, all others still come from the verified pool. The attempt is `TESTING_SESSION`; each such question is marked "unreviewed - testing" to the student; `verificationAtServe` is stored per question. Audit entries: grant (developer, student, scope, version ids, expiry, reason), start (served unverified version ids), completion. The selection function takes a `purpose` argument: for OFFICIAL it ignores every override and filters to verified only; tests prove no path serves an unverified version in an official exam.

## 7. API behaviour and status rules [PROPOSED]
### 7.1 Student
- `GET /courses/:courseId/final-exam/state` -> `{ configError?, eligible, unlocked, topics:[{id,name,easy,medium,hard,complete}], completedTopics, totalTopics, structure:{sections:[{type,count,marksEach}], totalMarks, durationMinutes, passPercentage}, attempts:{used,max,cooldownEndsAt}, activeAttempt, lastResult, testingOverride?:{id,scope,expiresAt,sessionsLeft,label:"TESTING_SESSION",unverifiedQuestionsIncluded} }`. Config errors show students only a neutral "not available yet".
- `POST /courses/:courseId/final-exam/start { mode: "OFFICIAL" | "TESTING_SESSION", overrideId? }`. OFFICIAL: unlock recomputed on the server inside the transaction; errors `LOCKED` (with missing topics), `CONFIG_*`, `COVERAGE_SHORTAGE`, `COOLDOWN`, `ATTEMPTS_EXHAUSTED`, `ALREADY_PASSED`. TESTING_SESSION: needs an ACTIVE, unexpired, non-exhausted override for exactly this student and scope (`OVERRIDE_REQUIRED | EXPIRED | REVOKED | EXHAUSTED`); increments `sessionsUsed` atomically; creates a `TestingExamAttempt`; official counters, cooldown and attempt limits are not consulted or changed; a testing start does not require official prerequisites but never records them.
- Attempt routes: `/final-exam-attempts/:id/{answer,visibility,tab-warning,submit,result,review,grading-status}` and the same under `/testing-attempts/:id/...`. Ownership is enforced; answers/rubrics/solutions are never in any response while the attempt is `in_progress`, `submitted` or `grading`.
- `submit` returns immediately `{ status:"submitted", provisional:{markedSoFar,gradedQuestions,pendingQuestions}, etaSeconds }`; `grading-status` is pollable.
### 7.2 Developer/Admin (`/api/dev/...`, DB role per request, audited, rate-limited)
Questions: list/create/edit-draft/new-version, `submit-review`, `verify {checklist, note, exception?}`, `request-changes`, `publish`, `unpublish`, `disable`, `archive`, `restore`, guarded `delete`, `history`, `import` (DRAFT only), reports `coverage | shortage | quality | exceptions`. Course exams: `GET/PUT /course-exams/:courseId/config` (ADMIN), `POST .../validate`, `POST .../enable` (only when validation and the coverage gate pass). Grading: `GET /grading/queue`, `GET /grading/review`, `POST /grading/jobs/:id/resolve {criterionMarks, reason}`, `POST /grading/jobs/:id/requeue`. Testing overrides: `GET /students?query=` (minimal fields), `POST /testing-overrides {studentId, courseId, scopeType, topicId?, difficulty?, expiresInMinutes, maxSessions, reason, unverifiedVersionIds?}`, `GET /testing-overrides`, `POST /testing-overrides/:id/revoke {reason, terminateInProgress?}`, `GET /testing-overrides/:id/sessions`, `DELETE /testing-overrides/:id/attempts {confirm:true}`. Audit: `GET /audit`.
### 7.3 Authorization rules
| Action | STUDENT | DEVELOPER | ADMIN |
|---|---|---|---|
| take official exam / own testing session | yes (own account) | yes | yes |
| create/edit draft questions, preview, reports | no | yes | yes |
| verify a version | no | yes, if not the author | yes, if not the author; exception only with s6.2 |
| publish/unpublish, archive, guarded delete, course exam config/enable | no | no | yes |
| grant/revoke testing overrides, reset testing attempts | no | yes | yes |
| resolve review queue | no | yes | yes (adjust a completed attempt: ADMIN only) |
Always server-side, role read from the database on each request; a student can never reach `/api/dev/*` (404) or grant anything; the tools/testing switches and `NODE_ENV` gates apply (development/test only until production use is approved).
### 7.4 Revocation policy (decision 9)
Revoke (or expiry) immediately blocks NEW starts and any new access grant on that override. An attempt already started continues until its own deadline and is graded normally; `terminateInProgress` exists as an explicit, audited choice but is off by default. Every revoke/expiry/use writes an `AuditLog` entry naming the actor, student, scope, any in-progress attempt id and the time.

## 8. Test cases (to be written with the implementation)
**Progression/unlock:** Easy 79 %/80 % boundary; Medium 84 %/85 %; Hard unsubmitted/in-progress/EXPIRED_EMPTY not counted; each of the 3 tiers missing for ONE topic keeps the exam locked; all topics complete unlocks; Hashing/inactive topics ignored; a newly eligible topic re-locks an unpassed exam; zero topics; missing/disabled/inconsistent config; coverage shortage; infeasible timing; CODING section rejected; forged client state, direct `POST start`, another student's attempt id, replayed submit => refused.
**Question bank:** DB CHECK blocks PUBLISHED unless VERIFIED + IN_OUTLINE; verified/used versions immutable (trigger); edit creates a new version; old attempts and reviews unchanged after edit/disable/archive (snapshot); delete refused when referenced; author != reviewer; exception disabled by default, ADMIN-only, reason length, daily cap, refused in production, listed in report; duplicates blocked; coverage and shortage numbers correct; verified-only selection in official exams (drafts, disabled, archived, out-of-outline, unverified excluded).
**Unverified-in-testing:** official exam never serves unverified even with an active override; only listed versions served; > 20 rejected; wrong scope rejected; labels shown; audit rows at grant, start, completion; other students unaffected.
**Grading (fake provider with latency, 429, malformed JSON, outage - no external calls):** partial marks per criterion; SA concept/synonym handling; LLM cannot exceed criterion marks; evidence cap; disagreement and outage => review queue; retry/backoff schedule; stuck RUNNING re-queued; duplicate delivery idempotent; crash mid-batch keeps finished jobs; breaker open pauses without failing jobs; limits never exceed `GROQ_MAX_CONCURRENT - 2`; submit returns immediately; an attempt with open jobs never passes officially; adjustments audited and recomputed; 40-answer load run measures queue time and gate usage.
**Leakage:** scan every response of an active attempt for rubric, concepts, solution, key text.
**Testing isolation:** enumerate-all-tables checksum test: a full testing session (exam and each assessment tier) changes none of the official tables (mastery, paths, progress, analytics, profile, results, achievements, completion, official attempts, cooldown); testing never counts as a prerequisite; reset removes only that override's testing rows; static import test for `services/testing/**`; with the restricted DB role, an attempted official write fails with permission denied; internal DEV_TEST attempts remain isolated.
**Overrides:** expiry, revocation (new starts blocked, started attempt finishes), exhaustion, wrong student/course/scope/tier, student self-grant impossible, audit entries complete.
**Regression:** existing Topic Assessment, hub unlock, practice, materials, review and all Chromium suites stay green; the per-topic exam suites are retired or rewritten for the course architecture; migration rehearsal on a fresh restore (existing tables byte-identical, new tables only, rollback + re-apply).

## 9. Migration, compatibility and rollback implications (expand-only; nothing applied)
| Migration | Adds | Rollback | If data exists |
|---|---|---|---|
| M4a question bank | ExamQuestion, ExamQuestionVersion, ExamQuestionVerification, VerificationException, AuditLog, triggers | drop those tables and functions | export first (`pg_dump -t`); dropping loses question versions and the audit trail, so rollback after authoring begins is a deliberate data-loss decision |
| M4b course exam + grading | CourseExamConfig, CourseExamTopic, CourseExamAttempt(+Question), CourseExamResult, AnswerGradingJob, GradingEvent | drop (children first) | course attempts/results lost; official student data in other tables unaffected |
| M5 testing | TestingOverride, TestingOverrideQuestion, TestingExamAttempt(+Question), TestingAssessmentAttempt | drop | only testing records are lost |
| M6 (optional) | restricted DB role + grants | revoke/drop role | none |
Each: fresh verified backup, rehearsal on a fresh restore with the exact `migrate deploy` command, existing tables byte-identical, a guard that the migration only creates objects, rollback file drops only its own objects. Compatibility: new code probes for its tables (the pattern the exam code already uses), `CourseExamConfig.enabled` defaults to false, per-topic UI removed only when the course UI is live, deprecated tables stay. No existing table (including `ExamAttempt`) is altered, so none of these rollbacks can affect any older data. Dev and production databases and every scratch database stay unchanged until you approve each step.

## 10. Content preparation plan (decision 3) - DRAFTS DONE (174/174, UNVERIFIED, in backend/content-drafts/; see CONTENT_REVIEW_PACKAGE.md)
174 missing solutions: OS 54, CA 60, DBMS 60 (156 on eligible topics: OS 54, CA 48, DBMS 54). Format: same file structure as the existing `workedSolutions.json` (status UNVERIFIED, steps, example), drafted course by course, with a rubric proposal derived from the question's expected concepts. Quality gates on every draft: matches exactly one bank question; steps >= 3; examples recomputed; risky-idiom scan; cross-check against expected concepts. **Drafting is content work in repository files, not database work, but I have not started it because this round is documentation-only.** On your go: OS first (54), then DBMS, then CA. Drafts stay UNVERIFIED; only a reviewer's checklist can make anything VERIFIED. Reviewer effort estimate: about 8-13 hours per course for roughly 80-100 items.

## 11. Roadmap (two-day phases; planning baseline)
| Phase | Days | Scope | Exit criteria |
|---|---|---|---|
| 0 | parallel | draft 174 solutions; reviewers start SPL | drafts delivered as UNVERIFIED; first verified items |
| 1 | 1-2 | M4a schema + services (versions, states, verification, exception, audit, immutability triggers) on `minova_test`; snapshot fix so review reads only the snapshot | s8 question-bank tests green |
| 2 | 3-4 | Developer Panel: bank UI, review, publish, coverage/shortage/exception reports | Chromium + role tests |
| 3 | 5-6 | rubric engine + async grading infrastructure (jobs, worker, limits, review queue) with a fake provider | grading + load tests green |
| 4 | 7-8 | M4b course exam backend with the store interface, official finalize | unlock/selection/bypass tests |
| 5 | 9-10 | student UI, course config UI, grading-status UI, review-queue UI | Chromium + e2e |
| 6 | 11-12 | M5 testing: TestingOverride, TestingExamAttempt, unverified-question grant, audit, panel (+ optional restricted DB role) | isolation tests |
| 7 | 13-14 | testing for Easy/Medium/Hard: TestingAssessmentAttempt + assessment store | contamination tests |
| 8 | 15-16 | hardening: regression, load, security review, migration rehearsals, readiness report | owner review |
Each application of a migration, any import, seed, role assignment, commit or deployment needs your separate approval.
**Readiness rule:** a course is reported `ENGINEERING_COMPLETE` and `CONTENT_READY` separately. The system must not be called exam-ready for a course until its coverage gate passes with VERIFIED + PUBLISHED questions (pool depth, per-topic minimums) and the real-student pilot has confirmed timing and grading quality.

## 12. Still open (genuinely needed from you)
Decided: (1) `topicId` - **Option B approved** (architecture only). (3) Restricted database role - **design approved, execution on hold** (`RESTRICTED_TESTING_DB_ROLE.md`). (4) The 174 drafts exist and **stay UNVERIFIED in `backend/content-drafts/`** (review package: `CONTENT_REVIEW_PACKAGE.md`); promotion/import is a separate approval.
Still open (waiting on you, no reminder needed):
1. Real Groq limits for the grading model: RPM, TPM, RPD, TPD (found in Groq Console -> Settings -> Limits). Until then budgets are configurable defaults (`GRADING_BUDGETS_AND_GROQ_LIMITS.md`). The API key is never needed.
2. Your review of the role execution plan and a separate approval to run it on the named scratch database.
3. Instructor review of the drafts and the convention decisions listed in the review package.
