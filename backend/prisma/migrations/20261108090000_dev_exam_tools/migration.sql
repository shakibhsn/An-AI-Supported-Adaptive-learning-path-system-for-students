-- Phase 5a: developer testing tools. ONE new table; no existing table or column changes.
-- CreateTable
CREATE TABLE "DevExamOverride" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "unlockedForTesting" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DevExamOverride_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DevExamOverride_userId_topicId_key" ON "DevExamOverride"("userId", "topicId");

-- AddForeignKey
ALTER TABLE "DevExamOverride" ADD CONSTRAINT "DevExamOverride_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevExamOverride" ADD CONSTRAINT "DevExamOverride_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
