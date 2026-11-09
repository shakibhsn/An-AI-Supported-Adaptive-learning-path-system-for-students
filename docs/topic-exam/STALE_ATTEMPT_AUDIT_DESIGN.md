# Stale-attempt "Start Fresh": audit side table (Option B) - design for review

Status: **DESIGN ONLY.** No table, code or data change has been made. Start Fresh remains a separate, unapproved task.
The 41 stale attempts are not modified or deleted by anything in this document.

## 1. Evidence (read-only inspection of dev)
41 in-progress Easy attempts from 13 students; 38 are older than 30 days (3 under 30 days, 4 between 30 and 40, 34 over 40). None holds a saved
answer (untimed attempts store answers only at submit). Nothing in the database references them. One of the students has also completed that level.

## 2. Proposed table (additive; new table only)

```prisma
model AssessmentAttemptAudit {
  id               String   @id @default(cuid())
  attemptId        String                         // the ORIGINAL attempt this event is about
  userId           String                         // the student it belongs to (copied from the attempt, for queries)
  action           String                         // what happened; see section 4
  reason           String?                        // e.g. "STALE_OVER_30_DAYS"
  previousStatus   String                         // status before the change, e.g. "in_progress"
  attemptStartedAt DateTime                       // snapshot of the attempt's startedAt
  newAttemptId     String?                        // the fresh attempt created in its place (no FK: it may not exist yet at write time)
  actorUserId      String?                        // who triggered it (the student themself)
  createdAt        DateTime @default(now())

  attempt AssessmentAttempt @relation(fields: [attemptId], references: [id], onDelete: Restrict)

  @@unique([attemptId, action])                   // an event can be recorded once per attempt
  @@index([userId, createdAt])
}
```
`AssessmentAttempt` gets a virtual back-relation `audits AssessmentAttemptAudit[]` (a Prisma field only; **no column** on `AssessmentAttempt`).

## 3. Relationship to the original attempt
A foreign key `attemptId -> AssessmentAttempt.id` with `ON DELETE RESTRICT`: an audited attempt cannot be deleted by accident, and an audit row cannot
exist without its attempt. The audit row carries snapshots (previous status, original start time) so the history stays understandable even if the
attempt row is later changed.

## 4. Events recorded
| action | when |
|---|---|
| `START_FRESH_ABANDONED` | the student chose "Start fresh"; the old in-progress attempt was marked `abandoned` and a new attempt was created |

Nothing else is recorded: not views, not resumes, not offers (that would be noise). The list can grow later by adding values; no schema change is needed.

## 5. Preventing duplicates
1. `UNIQUE (attemptId, action)`: the database itself refuses a second row for the same event.
2. The status change is a conditional update `WHERE id = ? AND status = 'in_progress' AND startedAt < cutoff`. Only one request can change a row; a second request (double click, two tabs) changes zero rows.
3. The conditional update, the audit insert and the creation of the new attempt run in **one transaction**: either all three happen or none do.
4. If the unique constraint is hit, the request is treated as already done and returns the existing new attempt (idempotent).

## 6. Retention and cleanup
- Rows are tiny (about one per abandoned attempt) and are **kept indefinitely**; there is no automatic cleanup job.
- `ON DELETE RESTRICT` blocks deleting audited attempts.
- If a retention policy is ever wanted (for example archiving after several years), it would be a separate, owner-approved script that exports before deleting; it is not part of this design.

## 7. Existing attempt history stays unchanged
- The migration creates an **empty** table; it does not touch `AssessmentAttempt` rows.
- When the feature exists, an attempt changes only when its own student clicks "Start fresh": `status` goes from `in_progress` to `abandoned`. `questionIds`, `servedQuestions`, `startedAt`, `userId`, topic and level are left exactly as they were. Nothing is deleted.
- A code audit shows every query that reads attempt status uses `completed` (unlocks, profile, analytics, review) or `in_progress` (resume), so an `abandoned` row is ignored by both and cannot affect unlocking, mastery or analytics.
- Attempts newer than 30 days cannot be abandoned (409). The age limit is configurable.

## 8. Student behaviour (for the later task)
The hub shows "You have an unfinished attempt from {date}" with **Resume** (unchanged) and **Start fresh** (only for attempts older than the limit). No bulk operation exists; the 41 attempts change only if their students choose to.

## 9. Rollback
Drop the table (`DROP TABLE "AssessmentAttemptAudit"`) removes only the audit history. Attempts already marked `abandoned` can be restored to `in_progress` from the audit rows (which record the previous status) before dropping.
