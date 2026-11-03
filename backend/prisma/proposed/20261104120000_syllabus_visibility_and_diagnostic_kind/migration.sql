-- AlterTable
ALTER TABLE "Topic" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "sortOrder" INTEGER,
ADD COLUMN     "syllabusTier" TEXT NOT NULL DEFAULT 'CORE',
ADD COLUMN     "unit" TEXT;

-- AlterTable
ALTER TABLE "DiagnosticAttempt" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'FULL';

-- CreateIndex
CREATE INDEX "Topic_courseId_isActive_sortOrder_idx" ON "Topic"("courseId", "isActive", "sortOrder");
