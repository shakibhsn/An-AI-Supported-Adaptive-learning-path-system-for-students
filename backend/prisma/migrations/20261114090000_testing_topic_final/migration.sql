-- M6: individual Developer testing grants for ONE topic's Final Test (scope TOPIC_FINAL). Owner-approved 2026-11-08.
-- CONSTRAINT-ONLY: no table, column, index, trigger, function or row is created, changed or deleted. Every existing row stays valid
-- (the allowed values are a superset of the old ones). TOPIC_FINAL requires a topic and no level; unverifiedPolicy must stay NONE
-- (TO_unverified_chk is unchanged, so unverified questions remain impossible outside a COURSE_EXAM override).
-- Rollback: prisma/proposed/v2/m6_rollback.sql (only valid while no TOPIC_FINAL rows exist).
ALTER TABLE "TestingOverride" DROP CONSTRAINT "TO_scope_chk";
ALTER TABLE "TestingOverride" ADD CONSTRAINT "TO_scope_chk" CHECK ("scopeType" IN ('COURSE_EXAM','TOPIC_ASSESSMENT','TOPIC_FINAL'));
ALTER TABLE "TestingOverride" DROP CONSTRAINT "TO_scope_fields_chk";
ALTER TABLE "TestingOverride" ADD CONSTRAINT "TO_scope_fields_chk" CHECK (
  ("scopeType" = 'TOPIC_ASSESSMENT' AND "topicId" IS NOT NULL AND "difficulty" IS NOT NULL AND "difficulty" IN ('EASY','MEDIUM','HARD'))
  OR ("scopeType" = 'COURSE_EXAM' AND "topicId" IS NULL AND "difficulty" IS NULL)
  OR ("scopeType" = 'TOPIC_FINAL' AND "topicId" IS NOT NULL AND "difficulty" IS NULL));
