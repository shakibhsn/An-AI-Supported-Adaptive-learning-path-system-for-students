-- Rollback for 20261107090000_topic_exam: removes ONLY the new tables (children first). No existing table is touched.
DROP TABLE IF EXISTS "ContentReview";
DROP TABLE IF EXISTS "TopicExamResult";
DROP TABLE IF EXISTS "ExamAttempt";
DROP TABLE IF EXISTS "ExamConfig";
DROP TABLE IF EXISTS "TopicExamSettings";
DROP TABLE IF EXISTS "UserRole";
