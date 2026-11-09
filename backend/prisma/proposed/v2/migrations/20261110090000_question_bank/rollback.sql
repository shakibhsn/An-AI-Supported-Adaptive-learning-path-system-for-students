-- Rollback for M4a question bank, versions, verification, audit. Drops ONLY objects this migration created. Run later migrations' rollbacks first. Data in these tables is lost: export first.
BEGIN;
DROP TRIGGER IF EXISTS "verification_append_only_trg" ON "ExamQuestionVerification";
DROP TRIGGER IF EXISTS "auditlog_no_truncate_trg" ON "AuditLog";
DROP TRIGGER IF EXISTS "auditlog_append_only_trg" ON "AuditLog";
DROP TRIGGER IF EXISTS "eqv_immutable_trg" ON "ExamQuestionVersion";
ALTER TABLE "ExamQuestionVersion" DROP CONSTRAINT IF EXISTS "EQV_exception_fkey";
DROP TABLE IF EXISTS "AuditLog";
DROP TABLE IF EXISTS "ExamQuestionVerification";
DROP TABLE IF EXISTS "VerificationException";
ALTER TABLE "ExamQuestion" DROP CONSTRAINT IF EXISTS "ExamQuestion_currentPublishedVersionId_fkey";
DROP TABLE IF EXISTS "ExamQuestionVersion";
DROP TABLE IF EXISTS "ExamQuestion";
DROP FUNCTION IF EXISTS "eqv_immutable_fn"();
DROP FUNCTION IF EXISTS "append_only_fn"();
COMMIT;
