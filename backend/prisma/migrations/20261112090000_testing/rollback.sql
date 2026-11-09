-- Rollback for M5 real-student testing (separate tables). Drops ONLY objects this migration created. Run later migrations' rollbacks first. Data in these tables is lost: export first.
BEGIN;
ALTER TABLE "AnswerGradingJob" DROP CONSTRAINT IF EXISTS "AnswerGradingJob_testingAttemptId_fkey";
DROP TRIGGER IF EXISTS "eqv_used_testing_trg" ON "ExamQuestionVersion";
DROP FUNCTION IF EXISTS "eqv_used_testing_fn"();
DROP TABLE IF EXISTS "TestingAssessmentAttempt";
DROP TABLE IF EXISTS "TestingExamAttemptQuestion";
DROP TABLE IF EXISTS "TestingExamAttempt";
DROP TABLE IF EXISTS "TestingOverrideQuestion";
DROP TABLE IF EXISTS "TestingOverride";
DROP FUNCTION IF EXISTS "teaq_unverified_fn"();
DROP FUNCTION IF EXISTS "toq_limit_fn"();
COMMIT;
