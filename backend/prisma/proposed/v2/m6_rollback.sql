-- ROLLBACK of M6 (20261114090000_testing_topic_final). Restores the two original CHECK definitions exactly.
-- Precondition: no TestingOverride row has scopeType 'TOPIC_FINAL' (the re-added constraint would reject the statement otherwise).
-- If such rows exist, they are TESTING grants only (never official data); revoke them, then decide with the owner before removing them.
-- After running: DELETE FROM "_prisma_migrations" WHERE migration_name = '20261114090000_testing_topic_final';  (separate, explicit step)
ALTER TABLE "TestingOverride" DROP CONSTRAINT "TO_scope_chk";
ALTER TABLE "TestingOverride" ADD CONSTRAINT "TO_scope_chk" CHECK ("scopeType" IN ('COURSE_EXAM','TOPIC_ASSESSMENT'));
ALTER TABLE "TestingOverride" DROP CONSTRAINT "TO_scope_fields_chk";
ALTER TABLE "TestingOverride" ADD CONSTRAINT "TO_scope_fields_chk" CHECK (
  ("scopeType" = 'TOPIC_ASSESSMENT' AND "topicId" IS NOT NULL AND "difficulty" IS NOT NULL AND "difficulty" IN ('EASY','MEDIUM','HARD'))
  OR ("scopeType" = 'COURSE_EXAM' AND "topicId" IS NULL AND "difficulty" IS NULL));
