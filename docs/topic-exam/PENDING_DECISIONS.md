# Pending decisions and approvals (single list; decided items are not repeated)
Decided and recorded: Option B for course attempts; Groq budgets stay configurable; restricted-role design approved (execution on hold); drafts stay UNVERIFIED in `backend/content-drafts/`; all 11 earlier decisions.

## A. Information needed from you (no approval, just data)
| # | Needed | Where it goes | Blocks |
|---|---|---|---|
| A1 | Groq RPM, TPM, RPD, TPD for the grading model and plan tier (Console -> Settings -> Limits). Never the API key | `GRADING_*` config values (IMPLEMENTATION_PLAN_V2 s7) | tuning only; nothing else is blocked |
| A2 | Instructor decisions on the conventions in CONTENT_REVIEW_PACKAGE s5-s6 (CA #52 stall convention, CA #17 accept both answers, mark split, textbook assumptions) | `INSTRUCTOR_REVIEW_SHEET.csv` | verification of OS/CA/DBMS solutions |
| A3 | Outline references (syllabus section per question) for OS, CA, DBMS, OOP, SPL | `outlineRef` on question versions | publication of any question |

### A-update (this round)
- A2/A3 are now concrete: `backend/content-drafts/review-package/SYLLABUS_MAPPING_DECISIONS.md` lists, per course, which topic/subtopic pairs the supplied outline states (STATED), which are only under a topic (TOPIC_ONLY), which `syllabus.json` itself flags as not stated (NOT_STATED), and which belong to topics not eligible for the exam. Every course syllabus is still `PENDING_VERIFICATION`; the instructor must confirm the outline first. No decision was made for them.
- `minova_test` facts you should confirm (MIGRATION_SAFETY_PACK_V2 section 1): it holds only test fixtures (16 `@example.test` users, 2 fixture courses), and its migration history does not match the repo folders, so the proposed apply method does not use `prisma migrate deploy`.
- `D:\Git\rollback.sql` is untouched and still exists (237 bytes, dated 2026-11-06 13:49). I did not attempt to remove it.

## B. Approvals needed (each is separate and explicit; none was acted on)
| # | Approval | What it enables | Ready? |
|---|---|---|---|
| B1 | Run the restricted-role plan on `minova_exam_migration_check_20261106_173139` (choose: with/without the `pg_hba.conf` lines; include test 8b or not) | demonstration of the 13 denial tests | SQL and tests documented; **not executed**. Optional: an in-memory dry run of the same SQL (no server) can be done if you allow it |
| B2 | Rehearse M4a/M4b/M5 on a fresh restore of dev (a new scratch database + a verified backup) | proof on real-shaped data and the exact `migrate deploy` command | proposed SQL passed 90/90 in-memory; needs a backup run and a new scratch DB (both gated) |
| B3 | ~~Apply M4a/M4b/M5 to `minova_test`~~ **DONE** (owner approved item 1; see MINOVA_TEST_APPLY_REPORT_V2.md) | database-backed development and tests | applied and verified |
| B4 | Apply any migration to dev `studyguard` / production | go-live | not before B2 and content readiness |
| B5 | Promote reviewed drafts into `src/` or import to a database; mark VERIFIED/PUBLISHED | content for the exam | after A2 |
| B6 | Developer role for `dev@bscse.uiu.ac.bd`; soft-switch off the per-topic cards on dev | operating the panel; hiding old cards | separate steps |
| B7 | Git staging/commit (the working tree has many long-uncommitted changes; keep `frontend/package-lock.json` out; confirm deletion of the two timed-assessment test files) and deployment | version control | on request |
| B8 | Delete or reuse scratch databases; run backup scripts | housekeeping | on request |
| B9 | Housekeeping: delete the stray `D:\Git\rollback.sql` manually | tidy | yours |

## C. Assumptions I made (change any by telling me)
- New actor ids are plain strings audited in `AuditLog`; only owner/structural ids have foreign keys.
- `AnswerGradingJob` lives in M4b; its link to testing attempts is completed by M5, so M4b never depends on M5.
- A course attempt may serve only VERIFIED + PUBLISHED versions (also enforced by a database trigger); developer self-test attempts in `CourseExamAttempt` follow the same rule; unverified questions are only possible in `Testing*` tables.
- At most one open official attempt per student and course; official attempt numbers unique (partial indexes).
- Duration bounds 10 minutes to 6 hours at the database level (the 120-minute default stays a config value).
- Testing override: 1-5 sessions, reason >= 10 characters, at most 20 listed questions.
