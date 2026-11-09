# Supervised student pilot - preparation

Prepared by read-only inspection (code, docs, and SELECT-only queries on `studyguard`). **Nothing was changed**: no migration, no database or role write, no import, no Git action. Facts below were read on 2026-11-07.

## 1. Current readiness (one paragraph)
The software is ready for a supervised pilot **in a database that has the v2 tables**. `studyguard` (the database the real app and its 156 users use) does **not** have them, has **no Developer/Admin role assigned to anyone**, and holds **no verified exam content**. So the pilot is blocked only by environment and approval steps, not by code.

| Fact (read-only) | Value |
|---|---|
| Database the backend uses | `studyguard` |
| v2 tables present | **0 of 17** (only in `minova_test`) |
| Applied migrations in `studyguard` | 9 (`init` ... `20261109090000_coding`); none of M4a/M4b/M5 |
| Users / role rows | 156 users, **0 rows in `UserRole`** (nobody is Developer/Admin) |
| Account `dev@bscse.uiu.ac.bd` | **does not exist** in `studyguard` |
| Students with any completed assessment | 6 (DSA 3, OOP 2, SPL 1; CA/DBMS/OS none) |
| Students with a completed **Hard** on any topic | **0** - nobody is eligible for the course exam through normal progression |
| Easy/Medium/Hard pools (all 6 courses, every topic) | >= 10 usable questions per level per topic |
| Exam question bank (`ExamQuestion`) | does not exist yet; candidate bank (dry run): 684 questions, all would import cleanly, all would be UNVERIFIED |
| Groq key / limits | not verified by this task (I did not read `.env`); the four limits are not provided |

**Two consequences that shape the pilot**
1. Real eligibility cannot be used for the pilot (0 students have Hard on any topic; DSA alone needs Easy>=80, Medium>=85, Hard on 8 topics). The pilot therefore uses **Developer-granted testing sessions**, which need no prerequisites and never change official records.
2. Easy/Medium/Hard testing sessions need **no new content** (they use the existing, already-used question pools). Course-exam testing sessions need questions in the new bank (see section 4).

## 2. Migrations (inspect-only; not applied, rehearsed or registered)
Folder: `backend/prisma/proposed/v2/migrations/` (deliberately NOT in `prisma/migrations`). Full SQL: `MIGRATION_SQL_FULL_V2.md`; safety pack: `MIGRATION_SAFETY_PACK_V2.md`; rehearsal plan: `RESTORE_REHEARSAL_PLAN_V2.md`.

| Order | Migration | Creates | Depends on | Rollback |
|---|---|---|---|---|
| 1 | `20261110090000_question_bank` | 5 tables (ExamQuestion, ExamQuestionVersion, ExamQuestionVerification, VerificationException, AuditLog), 4 triggers, 2 functions | existing User, Course, Topic | `rollback.sql` (drops only these) |
| 2 | `20261111090000_course_exam` | 7 tables (config, topics, attempts, attempt questions, results, grading jobs, grading events), 4 triggers, 3 functions | M4a | `rollback.sql` |
| 3 | `20261112090000_testing` | 5 tables (TestingOverride, TestingOverrideQuestion, TestingExamAttempt, TestingExamAttemptQuestion, **TestingAssessmentAttempt**), 3 triggers, 3 functions | M4a + M4b | `rollback.sql` |

- **Order is fixed by foreign keys**: M4a -> M4b -> M5; rollback in reverse. **All three are needed even for Easy/Medium/Hard-only testing** (the assessment testing table is in M5, which depends on the other two).
- **Existing tables touched: none** (new tables only reference User/Course/Topic by foreign key). Existing rows: unchanged. Verified on `minova_test`: drift check empty, 90/90 in-memory checks.
- **Risks**: (a) the new tables sit beside live data - a mistake in the apply method is the main risk, hence the rehearsal; (b) triggers/functions are new objects in the schema; (c) `AuditLog` is append-only by design (cannot be truncated in tests or cleanup); (d) turning on `COURSE_EXAM_V2_ENABLED` mounts new routes and a background grading timer in the API process; (e) rollback after pilot data exists would delete that data - export first.
- **Environment that needs them**: the database the pilot students actually log in to = **`studyguard`** (or whatever database the pilot backend's `DATABASE_URL` points to). Only `minova_test` has them now.
- **Gap to fix before the rehearsal**: the safety pack's pre-checks were written for `minova_test` (6 history rows, 28 pre-existing tables). `studyguard` has 9 history rows (the topic-exam, dev-exam-tools and coding migrations are applied there). Refresh the pre/post-check baselines against the restored copy; the migrations themselves reference only User/Course/Topic, so they are not affected.
- **Required order of gates** (all separate approvals): backup of `studyguard` -> restore into a new check database -> apply M4a/M4b/M5 there and run post-checks plus the v2 suites -> only then `studyguard`. Registration into `prisma/migrations` follows the successful apply.

## 3. Course and topic configuration checklist (not applied)
Proposal with real topic ids: `COURSE_EXAM_TOPIC_CONFIG_PROPOSAL.md` (CA 10, DBMS 10, DSA 8, OOP 10, OS 9, SPL 10 topics).
For each course the Developer does this in the existing Developer tools (Course exam configuration):
- [ ] Topic list saved = every topic of the course (rule: eligible across every topic). Empty list fails closed (`NO_TOPICS_CONFIGURED`).
- [ ] Easy/Medium/Hard prerequisites understood: Easy >= 80, Medium >= 85, Hard submitted, on **every** listed topic (read from official assessments only).
- [ ] Structure 24 x 5 + 16 x 2 marks (152), 120 min, pass 80%, 3 attempts, 24 h cooldown - confirm or adjust; the page shows warnings if time is too tight.
- [ ] Exam left **disabled** until content readiness shows CONTENT_READY (or until only testing sessions are used).
- [ ] Pool depth check: exam needs 24 PS + 16 SA per sitting, with a 2x pool = 48 PS + 32 SA **published per course**, spread over the topics. Candidate counts (dry run): DSA 48/48, OOP 60/60, SPL 60/60, OS 54/54, CA 60/60, DBMS 60/60 - **DSA has zero spare**, so one rejected DSA problem question leaves it short.
Findings: no missing or inconsistent topics - all 6 courses have topics with Easy/Medium/Hard pools of >= 10 each. Inconsistency to be aware of: nobody currently meets the prerequisites, so the course-exam card will show Locked for every real student (correct, fail-closed).

## 4. Question verification workflow
- **What exists**: the 174 UNVERIFIED worked-solution drafts (OS 54, CA 60, DBMS 60) in `backend/content-drafts/` (outside `src/`), the review package (`CONTENT_REVIEW_PACKAGE.md`, `QUESTION_SOLUTION_MAPPING.csv` with 174 rows, `MARKING_CRITERIA.csv` with 659 criteria, calculation evidence 60/60), OOP 60 and SPL 60 earlier drafts (UNVERIFIED), DSA 48 mapped. The Developer tools verification queue (checklist, approve/changes requested, author cannot verify own question, outline confirm, publish).
- **Important**: these drafts are *solutions attached to existing problem questions*. For the course exam, the **questions themselves must first be loaded into the new bank** (import, gated) and then verified. Nothing is imported.
- **No Instructor role/panel exists** (`INSTRUCTOR_REVIEW_STATUS.md`). Until one is built, an instructor reviews via a Developer/Admin account or offline on the CSVs.
- **Instructor checklist (per question)**: [ ] question text correct and unambiguous; [ ] inside the course outline (mapping decision recorded); [ ] model solution correct (recompute if numeric); [ ] marking criteria add up to the marks and are gradeable; [ ] difficulty and time realistic (5 marks ~3.5 min); [ ] not a duplicate; [ ] no answer leak in the stem; record accept / edit / reject.
- **Needs special attention**: **CA #52** (stall convention 2 vs 3), **CA #17** (K-map has two equally minimal answers - marking must accept both), the mark split for multi-part answers, the textbook assumptions in review-package section 6 (OS inode/scheduling, CA MIPS pipeline and datapath, DBMS SQL dialect e.g. #58 SQL Server `INCLUDE/CLUSTERED`, #59 B+ tree convention), marking-criteria lists that had to be merged because there are more concepts than 0.5-mark units (136 questions: DSA 16, OOP 60, SPL 60), and DSA having no spare questions.
- All stay UNVERIFIED and unpublished until a real reviewer verifies them.

## 5. Developer account readiness (nothing created or assigned)
**How roles work (code read):** `UserRole.role` is plain text `STUDENT | DEVELOPER | ADMIN`. The role is read from the database on every Developer/content request (never from the login token), non-privileged callers get 404, and the only code that writes a role is `backend/scripts/bootstrapDeveloper.ts`. Self-grant of testing sessions is refused. The verifier exception is Admin-only, off by default and off in production.
**Exact steps (each is an approval item):**
1. The person registers a normal account through the app (it does not exist today for `dev@bscse.uiu.ac.bd`; the script never creates users or reads passwords). Use a strong unique password.
2. Run the script dry-run (default): `npx tsx scripts/bootstrapDeveloper.ts --email=<email> --confirm-db=studyguard` and read the decision.
3. With your approval, apply: add `--approved-for-db=studyguard --apply`. It upserts only that user's `UserRole` row and is idempotent.
4. Verify by logging in: the Developer tools appear in Assessments; a student account still gets 404 on `/api/dev/*`.
5. Keep to 1-2 Developers for the pilot; second person needed because an author cannot verify their own question. No Admin exception for the pilot.
**Not required**: a PostgreSQL role. The restricted database role is a separate, optional hardening plan (`RESTRICTED_TESTING_DB_ROLE.md`) and is not part of this pilot.

## 6. Pilot checklists
### Pre-pilot
- [ ] Approvals in section 7 obtained, in order.
- [ ] Backup verified; rehearsal passed; M4a/M4b/M5 applied to the pilot database; post-checks green; migrations registered.
- [ ] Backend env: `COURSE_EXAM_V2_ENABLED=true`; restart; confirm log `v2.worker_started`. Groq key set in the server environment only (never shared); the four limits entered as `GRADING_*` budgets (until provided, defaults apply and written answers may route to the review queue).
- [ ] Developer role assigned; Developer logs in and sees the tools.
- [ ] Topic list saved for each course used; exam still disabled for real students.
- [ ] For course-exam sessions: questions created/imported as UNVERIFIED drafts, then listed in the grant ("Also serve the unverified questions I list", max 20) - the grant labels every such question UNVERIFIED. For official use, instructor-verify and publish instead.
- [ ] Select 5-10 pilot students (see below); record names, emails, course.
- [ ] Brief students: this is a trial, results are not counted, report problems to a named person; tell them about the tab-switch rule (first leave warns, second submits) for the course exam.
- [ ] Take a pre-pilot baseline of official data (counts of AssessmentAttempt, TopicMastery, LearningActivity, LearningPath, CourseExamResult, TopicExamResult) for the isolation comparison.
### Selecting pilot students
Volunteers who already have an account; mix of strong/average; ideally students in a course with finished topics (DSA 3, OOP 2, SPL 1 have started assessments). Exclude any student whose official grades are being assessed that week. Obtain consent.
### Run
- [ ] Developer grants a **testing session** per student/course/topic/level (Easy, Medium or Hard) with a reason and short expiry (e.g. 3-7 days), 1-2 sessions.
- [ ] Student uses their **own account**; the card says "Testing session ... Not counted". Official Medium/Hard stay locked.
- [ ] Easy, then Medium, then Hard sessions; then a course-exam testing session (needs content, section 4).
- [ ] Watch: Developer History per grant; grading and review queue (answers waiting for a human reviewer); audit trail.
- [ ] Revoke any grant that is no longer needed (a started attempt may be finished); confirm an expired/revoked grant cannot start a new one.
### Post-pilot
- [ ] Re-run the baseline counts: official tables unchanged (only testing tables and AuditLog grew).
- [ ] Confirm no student's mastery, unlock state, course eligibility, achievements or learning path changed.
- [ ] Review audit history (grants, starts, submits, revocations) and the grading review queue; resolve all pending reviews.
- [ ] Revoke all remaining grants; disable the flag if the pilot is over.
- [ ] Collect feedback: usability, timing (120 min), question clarity, fairness of AI marks vs reviewer marks, tab-warning understanding, any lost answers, accessibility problems; log defects with attempt ids.
- [ ] Export pilot data before any rollback/cleanup.

## 7. Blockers and exact approvals needed (in recommended order)
| # | Action | What it changes | Needed for |
|---|---|---|---|
| 1 | Back up `studyguard` and restore into a new check database (rehearsal plan sections 3-4) | creates a dump file and one new database; `studyguard` only read | safe migration |
| 2 | Apply M4a, M4b, M5 to that check database, run post-checks and suites | adds 17 tables there only | proves the apply method on real data |
| 3 | Apply M4a, M4b, M5 to `studyguard` (and register them) | adds 17 new tables, 11 triggers, 8 functions; no existing table changes | any pilot with real students |
| 4 | Create the Developer account (student registers) and assign the role with `bootstrapDeveloper.ts` | one `UserRole` row | granting sessions, the Developer tools |
| 5 | Set `COURSE_EXAM_V2_ENABLED=true`, Groq key and limits in the server environment, restart | enables routes and worker | everything v2 |
| 6 | Save course topic lists (from the proposal) | `CourseExamTopic` rows | course exam, course-exam testing sessions |
| 7 | Decide how pilot course-exam questions get into the bank: (a) import the dry-run set as UNVERIFIED, or (b) Developer types a small set (<= 20) through the tools | adds UNVERIFIED rows; no VERIFIED/PUBLISHED | course-exam testing sessions |
| 8 | Instructor review of CA #52, CA #17, mark split, textbook assumptions, outline mapping; verify and publish accepted questions | VERIFIED/PUBLISHED rows | official course exam (not needed for the testing pilot) |
| 9 | The four Groq limits and a supervised run | none | real-Groq verification |
Not blockers for the first pilot stage: items 8 and 9 (Easy/Medium/Hard testing sessions run without them; written answers fall back to the existing keyword/review path), instructor panel, screen-reader pass (checklist ready: `SCREEN_READER_TEST_CHECKLIST.md`).

## 8. Recommended execution order
1. Approve and run #1-#2 (rehearsal). 2. #3 migrations on `studyguard`. 3. #4 Developer account. 4. #5 environment. 5. **Stage A pilot: Easy/Medium/Hard testing sessions only** (no content needed) with 5-10 students. 6. #6-#7, then **Stage B**: course-exam testing sessions with listed UNVERIFIED questions. 7. #8-#9 in parallel with the pilot; official exam only after instructor verification and a real-Groq run.

## 9. Completed items (for reference)
Course exam, testing sessions (course + Easy/Medium/Hard), Developer tools incl. practice run, tab-switch rules, async grading with human review, accessibility/dark-mode/resilience hardening, testing-attempt sweeper fix; full regression 51/51 suites green (see `IMPLEMENTATION_STATUS_V2.md`).

## 10. Limits of this document
Groq key presence was not inspected (reading `.env` was not appropriate); the safety pack baselines need refreshing for `studyguard`; student counts come from SELECT-only queries on the live dev database and may change.

---
# Addendum - status after the migrations, Developer account and TPD work

## What changed since the sections above
- Migrations M4a/M4b/M5 are applied AND registered in `studyguard` (12 migrations). `schema.prisma` includes the 17 v2 models.
- Developer role: `devtest@uiu.ac.bd` (only role holder). The optional-Student-ID migration was NOT needed (account registered with a real identifier); the staff-signup code is dormant.
- TPD (daily token budget) is implemented, race-tested on real PostgreSQL, and combined with RPM/TPM/RPD (`gradingBudgetsTogether`): with the pilot budgets TPM allows 3 calls/min and TPD binds at 90 calls per UTC day (about two complete course-exam gradings per day).
- Activation is fully prepared: `scripts/activateV2Config.cjs` (dry run verified), `tests/v2/activationRehearsal.minovaTest.ts` and `tests/v2/realOriginE2e.minovaTest.ts` (separate server process with the exact Action F settings, real frontend origin, real CORS, real Chromium, no request interception) both pass on `minova_test`.

## Live status (honest)
| Check | Status |
|---|---|
| Developer Panel on `studyguard` (live) | NOT VERIFIED - needs the flag on. Equivalent real-origin run on `minova_test`: PASS (all 8 tabs load, Developer grants an Easy testing session in the UI). |
| Student testing-session on `studyguard` (live) | NOT VERIFIED - same reason. Real-origin run on `minova_test`: PASS (own account, labelled Not counted, official state unchanged, other student sees nothing). |
| Course exam end to end | PASS in automated suites (146 browser + 149 HTTP + 60 in-memory); needs VERIFIED+PUBLISHED content to run for real students. |
| Groq | Mock only. No real request made. |

## Exact content needed
- **Stage A (Easy/Medium/Hard testing sessions): none.** Every topic of all six courses already has at least 10 usable questions per level.
- **Stage B (course-exam testing sessions, unverified allowed): the topic list of ONE course saved (H) + up to 20 draft questions loaded (G) and listed in each grant.** Recommended shape: 12 problem-solving (5 marks) + 8 short-theory (2 marks), spread over the course's topics. The testing exam serves the listed questions, then fills any remainder from published questions (none yet). Each full Stage B attempt has about 20 written answers, roughly 22,000 grading tokens, so the daily budget covers about 4 such attempts per UTC day.
- **Official course exam (not needed for the pilot): at least 48 problem-solving + 32 short-theory VERIFIED and PUBLISHED questions per course** (24 + 16 per sitting at 2x depth; per topic at least 6 + 6 for DSA, 6 + 6 for OOP/SPL/CA/DBMS, 6 + 6 for OS), each with outline confirmed. That is 80 instructor verifications per course; the package covers 96 (DSA) to 120 per course.

## Approvals still required for the pilot (nothing else is blocking)
1. Apply the six `.env` settings and restart (`activateV2Config.cjs --apply --approved-activation`): enables v2 and the grading worker. Rollback: `--restore`.
2. Save the six topic lists (or just the pilot course's) - needed for Stage B only.
3. Load the draft questions as UNVERIFIED - needed for Stage B only.
4. After activation I perform the live checks above on `studyguard` (Developer login, all tabs, a role-less student blocked, a real grant and a student testing session, official state unchanged) and report; the pilot is declared ready only if they pass.
