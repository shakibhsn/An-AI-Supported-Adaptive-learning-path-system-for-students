# Supplementary diagnostic and create-only backfill - PROPOSAL (nothing implemented)

Your decision 8: store results only at first; never create or update mastery rows; propose a separate create-only backfill with duplicate protection after validation.

## Why a separate path
The existing `submitDiagnostic` **overwrites** `TopicMastery` for every topic answered, using one question per topic. It must never be used to onboard existing students to new topics. The supplementary diagnostic is therefore a separate route and a separate record type (`DiagnosticAttempt.kind = 'SUPPLEMENTARY'`, from the proposed migration).

## Phase 1 - store only (after the migration is approved)
- **Serving:** `GET /api/courses/:courseId/diagnostic?scope=new` returns diagnostic questions only for topics that are `isActive`, `syllabusTier = CORE`, and for which **this student has no `TopicMastery` row**. It is computed per student at request time, so it keeps working for any future syllabus expansion without a "new topic" flag.
- **Submitting:** a new route (not `submitDiagnostic`). It verifies every answered question belongs to a topic that is still eligible, creates one `DiagnosticAttempt(kind = SUPPLEMENTARY)` plus its `DiagnosticAnswer` rows in a single transaction, and returns a per-topic result for display.
- **It never touches:** `TopicMastery`, `LearningPath`, `LearningPathItem`, assessment attempts, or any existing diagnostic attempt.
- **Duplicate protection:** the existing submit-deduplication middleware replays identical double-submits; the route also rejects an attempt if the student already has a SUPPLEMENTARY answer for the same question (one baseline per question).
- **Switch:** `SUPPLEMENTARY_DIAGNOSTIC_ENABLED`, default **off**.
- **Isolation:** because stored results are not read by the adaptive engine, enabling phase 1 cannot change any path, average or mastery value.

## Phase 2 - create-only backfill (separate, needs your approval after validation)
`scripts/backfillSupplementaryMastery.ts`, **dry run by default**:
1. **Select** (student, topic) pairs that have stored SUPPLEMENTARY answers, where the topic is active/CORE and the student **still has no mastery row**.
2. **Score** with the same formula the normal diagnostic uses (`calculateTopicScores`), from the stored answers.
3. **Write create-only:** `INSERT ... ON CONFLICT ("userId","topicId") DO NOTHING` (the unique index already exists). The database itself guarantees an existing row can never be updated, and a re-run is a no-op (idempotent without a ledger).
4. **No path regeneration** in the script. New rows enter a student's path at their next ordinary regeneration, so nothing changes suddenly.
5. **Audit and rollback:** the run writes a list of created (student, topic) pairs to a git-ignored local file; rollback deletes exactly those rows.
6. **Duplicate protection summary:** unique index + `DO NOTHING` + one transaction per student + dry-run counts compared with the real run.

## Validation required before phase 2 is requested
- Test on `minova_test` with synthetic students: checksum of every pre-existing `TopicMastery` row unchanged; no duplicate rows; re-run creates 0 rows; hidden/non-core topics are skipped; no path rows created.
- **Quality check (open question):** a diagnostic gives one question per topic, so a score is 0 or 100, which is noisy. Options for your decision: (A) store exactly as the normal diagnostic does (consistent, noisy); (B) cap the created value until the first real assessment; (C) do not backfill, and let each topic's first assessment create its row. I recommend (C) or (B); the choice needs your approval and a comparison against first-assessment results from a pilot cohort.
- Existing suites stay green; new tests for the above.

Nothing here has been built. Phase 1 needs the migration approved and a regenerated Prisma client, which I have deliberately not done (it would break the running dev server against the un-migrated database).
