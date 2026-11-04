-- Rollback for 20261105090000_timed_assessment. Drops ONLY the new side table (cascades its own index/FK).
-- No existing table or row is touched. Timing/autosave data for in-flight attempts is lost; the attempts themselves remain.
DROP TABLE IF EXISTS "AssessmentTiming";
