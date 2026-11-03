-- ROLLBACK for 20261104120000_syllabus_visibility_and_diagnostic_kind
-- Removes exactly what migration.sql added. Pre-existing columns and rows are not touched.
-- NOTE: this DISCARDS any tier / visibility / sort-order / diagnostic-kind values written after the migration.
-- After running it, also run:  DELETE FROM "_prisma_migrations" WHERE migration_name = '20261104120000_syllabus_visibility_and_diagnostic_kind';
-- (or: npx prisma migrate resolve --rolled-back 20261104120000_syllabus_visibility_and_diagnostic_kind)

-- DropIndex
DROP INDEX IF EXISTS "Topic_courseId_isActive_sortOrder_idx";

-- AlterTable
ALTER TABLE "DiagnosticAttempt" DROP COLUMN IF EXISTS "kind";

-- AlterTable
ALTER TABLE "Topic" DROP COLUMN IF EXISTS "unit",
DROP COLUMN IF EXISTS "syllabusTier",
DROP COLUMN IF EXISTS "sortOrder",
DROP COLUMN IF EXISTS "isActive";
