# Instructor review - what exists, what is blocked

## What exists in the product today
- **Roles:** `STUDENT`, `DEVELOPER`, `ADMIN` only (`backend/src/services/userRole.service.ts`). There is **no Instructor role and no Instructor Panel**. None was created (not requested).
- **Review capability that does exist (Developer Panel, course exam section):** question bank with versions, verification queue (checklist, approve / changes requested, author cannot review own question), outline confirmation, publish/unpublish, audit trail, grading review queue for student answers.
- **Today an instructor can only review through a DEVELOPER/ADMIN account**, or offline via `backend/content-drafts/` review package CSVs.

## What a future instructor review would need (not built)
1. An `INSTRUCTOR` value in `Role` and in `UserRole` (data change, small), limited to: read bank, verify, confirm outline, review grading queue; no publish/config/grant powers.
2. Route guard variant of `requireContentRole` (reads role from DB, same 404 pattern).
3. UI: reuse the Developer tools panes filtered by capability (no separate dashboard).
4. Tests: authorization matrix (instructor cannot publish/grant/configure), self-review prevention.
Needs your decision before building. `UserRole.role` is a plain text column (checked in schema.prisma), so adding `INSTRUCTOR` needs no schema migration.

## Content-review blockers (all 174 solutions remain UNVERIFIED; nothing imported or published)
| Blocker | Where | Needed from instructor |
|---|---|---|
| CA #52 stall convention | CONTENT_REVIEW_PACKAGE.md s5 | confirm write-then-read-in-one-cycle / forwarding assumption |
| CA #17 K-map | CONTENT_REVIEW_PACKAGE.md s5 | confirm both minimal SOPs are accepted |
| Mark split of multi-part answers | PENDING_DECISIONS A2 | confirm |
| Textbook assumptions (inode sizes, MIPS pipeline, wait-die, etc.) | CONTENT_REVIEW_PACKAGE.md s5-s6 | confirm or correct |
| Syllabus/outline mapping per question | SYLLABUS_MAPPING_DECISIONS.md | decisions |
| Real instructor verification of every solution | verification queue | review of 174 items; none may be marked VERIFIED without it |

Engineering work does not wait on these; the course exam simply cannot start for students until enough VERIFIED + PUBLISHED questions exist (fails closed, `POOL_INSUFFICIENT`).
