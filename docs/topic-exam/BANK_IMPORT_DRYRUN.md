# Bank import DRY RUN (nothing imported; no database touched)
Generated 2026-11-06 by `scripts/planBankImport.cjs`. It shows what loading the existing Problem-Solving and Short-Answer bank into `ExamQuestion`/`ExamQuestionVersion` would create. Every imported version would be **UNVERIFIED, DRAFT, outline UNKNOWN**: importing grants no trust. MCQ and coding questions are not part of Course Exam v1.

Rubric rule: one criterion per existing `expectedConcepts` entry; the question's marks are split in 0.5-mark units (extra units to the first criteria); if there are more concepts than 0.5-mark units, the trailing concepts are merged into the last criterion. Criterion text is the instructor-visible concept; no keywords are invented (the model plus human review judges meaning; keyword scoring is only a provisional fallback until instructors add keywords).

| Course | Problem-solving | Short-answer | Rubric OK | No usable concepts | Duplicates | Unexpected marks | Concept lists merged | Topic not in syllabus.json | With draft solution |
|---|---|---|---|---|---|---|---|---|---|
| DSA | 48 | 48 | 96 | 0 | 0 | 0 | 16 | 0 | 48 |
| OOP | 60 | 60 | 120 | 0 | 0 | 0 | 60 | 0 | 60 |
| SPL | 60 | 60 | 120 | 0 | 0 | 0 | 60 | 0 | 60 |
| OS | 54 | 54 | 108 | 0 | 0 | 0 | 1 | 0 | 0 |
| CA | 60 | 60 | 120 | 0 | 0 | 0 | 1 | 0 | 0 |
| DBMS | 60 | 60 | 120 | 0 | 0 | 0 | 0 | 0 | 0 |

Totals: 684 questions, 684 would import cleanly, 0 problems.

## Problems found
None.

## What a real import would also need (not done)
- A `Topic.id` per question (the bank stores topic *names*; mapping by name within the course, 100% match required, otherwise stop).
- `legacyPracticeQuestionId` from `PracticeQuestion` rows for traceability (the live database ids; needs a read of the real database).
- Your approval to import; migrations M4a applied first. The `workedSolution` drafts stay outside `src/` and are NOT attached by this plan.
