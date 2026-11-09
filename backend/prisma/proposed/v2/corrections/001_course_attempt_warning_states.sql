-- CORRECTION for databases where the ORIGINAL M4b (20261111090000_course_exam) was already applied: NOT APPLIED ANYWHERE.
-- The original CHECK "CEA_warning_chk" allowed ('NONE','SHOWN','CONFIRMED','DISMISSED'). The per-topic exam's established states, which the
-- course exam now reuses (tab-switch rules), are NONE / PENDING / ACCEPTED / DECLINED. The corrected M4b file already contains the right CHECK,
-- so a FRESH apply needs no correction. This file changes ONE constraint on ONE new table (CourseExamAttempt); no data is touched.
-- Pre-check (must return only 'NONE' or no rows):  SELECT DISTINCT "warningState" FROM "CourseExamAttempt";
BEGIN;
ALTER TABLE "CourseExamAttempt" DROP CONSTRAINT IF EXISTS "CEA_warning_chk";
ALTER TABLE "CourseExamAttempt" ADD CONSTRAINT "CEA_warning_chk" CHECK ("warningState" IN ('NONE','PENDING','ACCEPTED','DECLINED'));
COMMIT;
-- Undo (restores the original, wrong set; only valid while no row uses PENDING/ACCEPTED/DECLINED):
-- BEGIN; ALTER TABLE "CourseExamAttempt" DROP CONSTRAINT "CEA_warning_chk";
--   ALTER TABLE "CourseExamAttempt" ADD CONSTRAINT "CEA_warning_chk" CHECK ("warningState" IN ('NONE','SHOWN','CONFIRMED','DISMISSED')); COMMIT;
