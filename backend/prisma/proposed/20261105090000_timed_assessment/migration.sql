-- CreateTable
CREATE TABLE "AssessmentTiming" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "timeLimitSeconds" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "deadlineAt" TIMESTAMP(3) NOT NULL,
    "deadlineSource" TEXT NOT NULL DEFAULT 'NEW',
    "savedAnswers" JSONB NOT NULL DEFAULT '{}',
    "answersSavedAt" TIMESTAMP(3),
    "hiddenSince" TIMESTAMP(3),
    "visibilityEvents" JSONB NOT NULL DEFAULT '[]',
    "gradingStartedAt" TIMESTAMP(3),
    "tabSwitchCount" INTEGER NOT NULL DEFAULT 0,
    "warningState" TEXT NOT NULL DEFAULT 'NONE',
    "warningShownAt" TIMESTAMP(3),
    "warningAnsweredAt" TIMESTAMP(3),
    "submitReason" TEXT,
    "autoSubmitted" BOOLEAN NOT NULL DEFAULT false,
    "isProvisional" BOOLEAN NOT NULL DEFAULT false,
    "resultSummary" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssessmentTiming_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentTiming_attemptId_key" ON "AssessmentTiming"("attemptId");

-- CreateIndex
CREATE INDEX "AssessmentTiming_deadlineAt_idx" ON "AssessmentTiming"("deadlineAt");

-- CreateIndex
CREATE INDEX "AssessmentTiming_hiddenSince_idx" ON "AssessmentTiming"("hiddenSince");

-- AddForeignKey
ALTER TABLE "AssessmentTiming" ADD CONSTRAINT "AssessmentTiming_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "AssessmentAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

