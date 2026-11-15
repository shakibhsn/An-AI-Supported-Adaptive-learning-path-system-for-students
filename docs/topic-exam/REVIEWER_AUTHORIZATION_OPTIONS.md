# Reviewer authorization options

2026-11-11. **This is an options paper. Nothing in it has been done:** no account was created, no role was assigned, no permission was changed, and the verifier exception is still off.

## 1. Why there is a decision to make

A Final Test question reaches students only when a person **other than its author** has verified it. The server enforces this (`SELF_REVIEW`), and that rule is correct and must stay.

| Fact (checked read-only in `studyguard`) | Consequence |
|---|---|
| There is exactly **one** DEVELOPER account and **no** ADMIN account | Whoever imports the drafts becomes their author, so that account can never verify them |
| The verifier exception is **off** (`VERIFIER_EXCEPTION_ENABLED` not set; it is forced off in production anyway) and it needs an **ADMIN** approver who is not the author | The exception cannot be used either: no ADMIN account exists |
| `User.studentId` is **NOT NULL** in `studyguard` (the optional-Student-ID migration is proposed, not applied) and `STAFF_SIGNUP_EMAILS` is unset | A staff member without a Student ID cannot register today |
| Roles are written only by `scripts/bootstrapDeveloper.ts`: an EXISTING account, upsert of its role row, audited as `ROLE_ASSIGN`; writing to `studyguard` needs `--approved-for-db=studyguard` | Sign-up never grants a role, so a reviewer cannot appear by accident |

**Result:** with today's accounts, **0 of 1,140 questions can become VERIFIED**, so no topic can be published and the Final Test cannot be piloted with real questions. The owner decided on 2026-11-08 that a second Developer account is not required *at this stage*. That decision is unchanged; this paper only sets out what each way forward would involve.

## 2. Options

### Option 1 (recommended when the Final Test pilot is wanted): a second real person becomes a reviewer

A real subject-matter person (an instructor or TA, **not** the account that imports) registers through the normal sign-up. The owner then grants that existing account the DEVELOPER role.

- **Steps:**
  1. The person registers. They need a Student ID because the column is NOT NULL; otherwise the optional-Student-ID migration (a separate approval: database migration) or `STAFF_SIGNUP_EMAILS` (an environment change) is needed first.
  2. Dry run, then the real grant:
     `npx tsx scripts/bootstrapDeveloper.ts --email=<their email> --confirm-db=studyguard --approved-for-db=studyguard --apply`
  3. The existing Developer imports the drafts (they become the author). The new reviewer verifies, sets the outline status, and verifies the solution, question by question.
- **Approvals needed:** creating or using a second account (rule 3), changing a role (rule 4), the import (rule 1), and verifying and publishing (rule 2).
- **Audit trail:** `ROLE_ASSIGN`, `QUESTION_CREATE` (author = importer), and verification records naming the reviewer.
- **Risk:** low. Separation of duties holds exactly as designed.
- **Rollback:** set the role back (`UserRole` row) with the same script, or remove the row. Any verification already made stays in the history (it is a record of what happened); unpublish or archive affected questions if needed.

### Option 2: the reviewer imports, the current Developer verifies

The same as Option 1 with the roles swapped: the new person imports (author) and the existing Developer verifies. It needs the same approvals. It suits the case where the owner is the subject-matter reviewer.

### Option 3 (not recommended): the verifier exception

An ADMIN who is not the author approves a verification as an audited exception (`VERIFY_EXCEPTION`), with a reason of at least 20 characters, the full checklist, and a cap of 25 per day.

- **Needs:** an ADMIN account (a role change), `VERIFIER_EXCEPTION_ENABLED=true` (an environment change), and it never works in production.
- **Why not:** it is built for rare corrections, not for verifying a whole bank. At 25 per day the 570-question minimum (57 topics x 10) would take at least 23 days. It also turns the exception into the normal path, which the project's controls forbid ("never use the verifier exception to get topics published faster").

### Option 4: offline review now, in-app entry later

The reviewer works through `backend/content-drafts/final-test/drafts/REVIEW_DECISION_SHEET.csv` (one row per question, empty human columns) using the checklist in `QUESTION_REVIEW_WORKFLOW.md` section 5. The decisions are entered in the app once Option 1 or 2 exists. **This needs no approval, changes nothing, and can start today.** It does not by itself make any question eligible.

## 3. Not acceptable (any of these would defeat the control)

- Creating a fake or placeholder reviewer account, or a second account for the same person.
- Letting the author approve their own questions, or switching `SELF_REVIEW` off.
- Writing verification rows directly in the database, or marking AI-generated content as human-approved.
- Changing role permissions, or introducing an undocumented exception.

## 4. Recommendation

Start **Option 4** now. When the owner wants the Final Test in a pilot, approve **Option 1** (or 2) for one named real person, together with the import of one Group A topic as the first controlled batch (`QUESTION_IMPORT_DRY_RUN_REPORT.md`, "The controlled import").
