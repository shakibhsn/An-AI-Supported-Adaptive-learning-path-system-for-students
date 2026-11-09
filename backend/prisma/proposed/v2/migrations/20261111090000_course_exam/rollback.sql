-- Rollback for M4b course exam (official) + asynchronous grading. Drops ONLY objects this migration created. Run later migrations' rollbacks first. Data in these tables is lost: export first.
BEGIN;
DROP TRIGGER IF EXISTS "gradingevent_append_only_trg" ON "GradingEvent";
DROP TRIGGER IF EXISTS "eqv_used_course_trg" ON "ExamQuestionVersion";
DROP FUNCTION IF EXISTS "eqv_used_course_fn"();
DROP TABLE IF EXISTS "GradingEvent";
DROP TABLE IF EXISTS "AnswerGradingJob";
DROP TABLE IF EXISTS "CourseExamResult";
DROP TABLE IF EXISTS "CourseExamAttemptQuestion";
DROP TABLE IF EXISTS "CourseExamAttempt";
DROP TABLE IF EXISTS "CourseExamTopic";
DROP TABLE IF EXISTS "CourseExamConfig";
DROP FUNCTION IF EXISTS "cer_official_attempt_fn"();
DROP FUNCTION IF EXISTS "ceaq_published_only_fn"();
COMMIT;
