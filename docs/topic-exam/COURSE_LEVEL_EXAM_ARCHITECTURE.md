# Course-level Full Topic Exam - architecture proposal (design only; nothing implemented, migrated or seeded)

Owner requirement: ONE final exam PER COURSE (DSA, OOP, SPL, OS, CA, DBMS, future courses), unlocked only when the student has completed Easy, Medium and Hard for EVERY eligible topic of that course; mixed questions across the whole syllabus; the per-topic exam card is removed; a course-wide checklist is shown; the server decides everything.

"Completed" for one topic = exactly today's progression: Easy best >= 80 %, Medium best >= 85 %, and at least one genuinely submitted (completed) Hard attempt of any score. Thresholds come from the existing `ASSESSMENT_CONFIG`; nothing is redefined.

## 1. Existing (per-topic) architecture - what is keyed on a topic today
| Layer | Today |
|---|---|
| Tables (all created last migration, all EMPTY on dev) | `ExamConfig(topicId unique)`, `ExamAttempt(topicId NOT NULL, FK Topic, index userId+topicId)`, `TopicExamResult(unique userId+topicId)`, `DevExamOverride(unique userId+topicId)`; `TopicExamSettings(topicId PK)` holds the per-topic eligibility flags (57 rows seeded); `CodingProblem(topicId)` |
| Routes | `GET /topics/:id/exam/state`, `POST /topics/:id/exam/start`; attempt routes `/exam-attempts/:id/*` (answer, visibility, tab-warning, submit, result, review, code/*) are attempt-id based already; developer API `/dev/exam/topics/:topicId/...` |
| Eligibility / unlock | `examEligibility.service`: `getTopicEligibility(topicId)`, `getExamUnlock(userId, topicId)` (3 queries per topic) |
| Engine | `exam.service`: `loadPool(topicId)`, `seenQuestionIds(userId, topicId)`, `realCompleted(userId, topicId)`, attempt limit / cooldown / "already passed" per (user, topic), advisory lock key `user:topic`, one `TopicMastery` blend and one `TopicExamResult` upsert on pass, result/review carry `topicName` |
| Selection | `examSelection`: per-type counts, round-robin over SUBTOPICS of one topic, unseen first, never duplicates, reports shortage |
| UI | per-topic card in the assessment hub (`#examCard`, `loadExamCard`, `renderExamCard`) fed by `/topics/:id/exam/state`; developer panel under it; intro/exam/result/review screens are generic but read `assessTopicId/Name/Course` |
| Config / seed | `scripts/seedTopicExamSettings.ts` seeds `TopicExamSettings` from each manifest's literal `exam.eligible` (48 true / 9 false) |
What does NOT depend on a topic and is reused as is: server timer, autosave, tab-switch rules, grading, EXPIRED_EMPTY, 3 attempts / 24 h cooldown / 80 % pass (their VALUES come from config), review gating, coding adapter, sweeper, `regeneratePath(userId, courseId)` (already course-level).
Measured size of the change: `topicId`/topic appears on 74 lines of `exam.service.ts`, 23 of `devExam.service.ts`, 17 of `examEligibility.service.ts`, 9 of `codingService.ts`, and in 6+6 controller lines.

## 2. Proposed course-level architecture
- **The unit becomes the course.** A student has at most one real exam history per course: attempts, cooldown, 3-attempt limit, "already passed" and the achievement are keyed by (user, course).
- **Which topics count = existing metadata, no names in code.** A course's required topics = topics of that course whose `TopicExamSettings` row says `examEligible AND isActive AND studentVisible` (today: DSA 7, OOP 10, SPL 5, OS 9, CA 8, DBMS 9 = 48; Hashing and the 8 inactive topics are not required). The seeded rows and the manifest `exam.eligible` literals are reused unchanged; their meaning becomes "required for / included in the course final exam".
- **Fail-closed inclusion (change of today's default).** Today "no settings row = eligible". For a course-wide requirement that is dangerous (a topic added later silently becomes a prerequisite). Proposal: a topic with no row is NOT included until the seed/admin creates its row.
- **Course exam config** replaces per-topic config: same fields (enabled, duration, pass %, distribution, max attempts, cooldown, review mode, achievement/pass/support messages), keyed by course; a missing row = defaults. Optional `finalExam` block in `course.json` can seed it (keys there today: code, name, description, topics).
- **Unlock is computed on the server every time** (state, start, and again inside the start transaction), from the student's real `AssessmentAttempt` rows only; the browser's state is never trusted.
- **API:** `GET /courses/:courseId/final-exam/state` and `POST /courses/:courseId/final-exam/start`; `/exam-attempts/:id/*` unchanged. The old `/topics/:id/exam/*` routes are removed (nothing is live: 0 attempts exist). Developer API moves to `/dev/exam/courses/:courseId/...` (preview shows the per-topic checklist; temporary unlock is per course).
- **UI:** topic pages keep ONLY Easy / Medium / Hard (the per-topic card and its dev panel are removed). The course's Assessments tab (`renderAssessmentsHub`, which already lists topics with Easy/Medium/Hard chips) gets ONE "Full Topic Exam" card between "Topic Assessments" and "Follow-up": progress "5 of 7 topics complete", a checklist per required topic with Easy / Medium / Hard ticks (and the best %), a Locked / Unlocked badge, the same rules dialog, Start / Resume / Retake and last result. It unlocks automatically: every time the tab is opened (and when the student returns from an assessment) the server recomputes it. Exam, result and review screens are reused with the course name as the title.

## 3. Schema and migration changes (one new migration; NOT written yet)
All affected tables are empty on dev today (ExamAttempt 0, ExamConfig 0, TopicExamResult 0, DevExamOverride 0, CodeSubmission 0, CodingProblem 0). `TopicExamSettings` (57 rows), `UserRole`, `ContentReview`, `CodingProblem/TestCase` stay as they are.
| Table | Change |
|---|---|
| `ExamAttempt` | drop `topicId` (+ its FK and index); add `courseId NOT NULL` FK Course; index (userId, courseId) |
| `ExamConfig` | replaced by `CourseExamConfig` (courseId unique, FK Course cascade; same columns) |
| `TopicExamResult` | replaced by `CourseExamResult` (unique userId+courseId; same columns) |
| `DevExamOverride` | drop `topicId`; add `courseId`; unique (userId, courseId) |
| Prisma models | relations move from `Topic` to `Course`; `Topic` keeps only `examSettings` and `codingProblems` |
Safety: the migration starts with a guard (`DO $$ ... RAISE EXCEPTION`) that ABORTS if any of those tables contains a row; so it can never destroy data. Two ways to do it: (1) recommended, one guarded rewrite (clean schema); (2) "expand only": add the new columns/tables and leave the empty topic tables unused, dropping them in a later migration. Both are additive/rewrite on empty tables; (1) drops columns and two empty tables, which is a destructive-type operation needing the owner's explicit approval at execution time.
`TopicMastery`, `AssessmentAttempt` and every other existing table: untouched.

## 4. How all-topic completion is verified (server side)
`getCourseExamUnlock(userId, courseId)`:
1. Load the required topics of the course (settings: eligible AND active AND visible AND topic belongs to the course). If the list is empty, or the course exam is disabled: NOT eligible (never "vacuously unlocked").
2. One grouped query over the student's `AssessmentAttempt` rows with `status = 'completed'` for those topics: best percentage per (topic, difficulty). In-progress, abandoned and EXPIRED_EMPTY attempts never count. (1 query instead of 3 per topic.)
3. Per topic: easy >= 80, medium >= 85, hard submitted. Unlocked iff EVERY required topic meets all three. The result lists each topic with its three ticks, best scores, and `completedTopics / totalTopics`.
4. Enforced again at start inside the locked transaction; the existing checks (3 attempts, 24 h cooldown, already passed, one open attempt, advisory lock keyed user:course) follow.
5. Edge cases decided: a topic made eligible later re-locks an exam the student has not yet passed (a passed exam stays passed); a topic made inactive stops being required; the 9 non-eligible topics never block; completing Array alone, or Array + Linked List, keeps it locked.

## 5. How the course-wide question set is selected
- Pool = valid, in-outline questions of ALL required topics (the existing validity rules and the out-of-outline list still apply), each tagged with its topic. Sizes today: DSA 201, OOP 300, SPL 150, OS 270, CA 240, DBMS 270 questions; the smallest single-topic pool is 24 (Graphs).
- Algorithm (pure, unit-testable): (a) allocate the configured per-type counts (default 15 MCQ / 5 SA / 5 PS) across topics round-robin from a random starting topic, so every required topic gets at least one question and no topic more than one above another; (b) inside each topic reuse the EXISTING selector (subtopic round-robin, unseen-first, no duplicates); (c) if a topic cannot supply its share the remainder goes to topics with spare questions and the shortage is reported, never padded with duplicates; (d) final order shuffled; (e) config validation refuses a total smaller than the number of required topics (coverage could not be guaranteed).
- With the default 25 questions: DSA 3.6 per topic, OOP 2.5, SPL 5, OS 2.8, CA 3.1, DBMS 2.8 (2-4 per topic). Size and time are configuration, not code (decision 2 below).
- Each served question is frozen with its `topicId` and `topicName`; the result adds a per-TOPIC breakdown and weak topics next to the subtopic breakdown; "seen" tracking is per (student, course). The DSA Graphs 23-question shortage disappears (Graphs is one of seven topics).

## 6. Impact on existing tests and data
- Data: nothing to migrate (all affected tables empty on dev; `minova_test` is disposable). No student data (`TopicMastery` 329 rows, `AssessmentAttempt` 58 rows) is touched.
- Behaviour kept: timer, tab rules, grading, attempt limits, cooldown, review gating, coding adapter; Easy/Medium/Hard rules and thresholds; the hub unlock suite.
- Tests that must change (checks): `topicExam` 111, `topicExamUi` 61, `devExam` 70, `devExamUi` 43, `devExamE2e` 26, `codingExam` 52, `codingUi` 51, `codingE2e` 31 = about 445, mostly mechanical (course fixture with several topics all completed, new routes, card moves to the course tab). Pure/engine checks (timer, integrity, grading, mastery rules, review) keep their logic. `examSelection` 24 stays and gains the topic-stratified allocation tests; `examSeedRules` 19 and the seed script stay (they seed `TopicExamSettings`); three migration rehearsal scripts are updated and a fourth added.
- New tests: course unlock (partial topics, one tier missing, Hashing and inactive topics ignored, newly added topic re-locks, zero eligible topics, other student unaffected, API refuses start while locked even with forged client state), selection coverage (every topic represented, quotas, no duplicates, unseen-first, shortage reporting), UI (course card with checklist and progress, locked then unlocked, topic hub shows only Easy/Medium/Hard), and the migration (empty-table guard aborts when a row exists).
- Dev app today: per-topic cards are live but locked for everyone (0 unlocked). They stay until this is built unless the owner approves the soft switch `UPDATE "TopicExamSettings" SET "examEligible" = false` (a data change, not done).

## 7. Safe migration and rollback plan
1. Build and test on `minova_test` only (new unit, integration, browser suites; the old topic-level suites are retired/rewritten). Dev and the running app are untouched meanwhile.
2. Rehearse the new migration on a fresh restore of a fresh backup (guard abort test, existing tables byte-identical, `migrate deploy`, schema diff = only the dormant `AssessmentTiming` statements, rollback and re-apply).
3. Only with explicit approval: stop the backend, fresh verified backup, `prisma migrate deploy` (one new migration), verify all existing tables byte-identical, re-run the seed dry run (57 rows kept; nothing to create), smoke test as a student, restart; stop immediately on any unexpected difference.
4. Rollback: the migration's `rollback.sql` restores the previous empty topic-level shape (valid because the tables are empty); the fresh dump is the last resort (restore into a new database and compare). No student data is ever at risk because none of the tables involved holds student data.

## Decisions needed from the owner
1. **Mastery on passing the course exam.** Recommended: record the achievement and regenerate the learning path (already course-level) but do NOT change per-topic mastery (the existing blend is defined for a full topic assessment; 2-4 questions per topic is a noisy sample, and mastery formulas stay untouched unless you approve). Alternative: apply the existing blend once per topic from that topic's in-exam score (topics with at least 3 questions only).
2. **Size and time of the course exam.** Keep 25 questions / 60 minutes (what you approved; thin: 2-4 per topic) or raise the default for course exams (for example 40 / 90). Configuration only.
3. **Achievement wording** (today "Topic Master"): suggest "Course Master" with course-level wording; configurable.
4. **Schema approach:** guarded single rewrite (recommended) or expand-only.
5. **Fail-closed topic inclusion** (a topic without a settings row is not required): recommended yes.
6. **Cards on dev meanwhile:** leave (all locked) or approve the soft switch.
