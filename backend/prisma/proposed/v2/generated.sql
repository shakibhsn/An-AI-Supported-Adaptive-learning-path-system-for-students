-- CreateTable
CREATE TABLE "ExamQuestion" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "subtopic" TEXT,
    "questionType" TEXT NOT NULL,
    "lifecycle" TEXT NOT NULL DEFAULT 'ACTIVE',
    "legacyPracticeQuestionId" TEXT,
    "currentPublishedVersionId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),
    "archivedById" TEXT,

    CONSTRAINT "ExamQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExamQuestionVersion" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "stem" TEXT NOT NULL,
    "options" JSONB,
    "difficulty" TEXT NOT NULL,
    "marks" DOUBLE PRECISION NOT NULL,
    "expectedMinutes" DOUBLE PRECISION NOT NULL,
    "rubric" JSONB NOT NULL,
    "expectedConcepts" JSONB,
    "workedSolution" JSONB,
    "solutionStatus" TEXT NOT NULL DEFAULT 'NONE',
    "outlineStatus" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "outlineRef" TEXT,
    "verificationStatus" TEXT NOT NULL DEFAULT 'UNVERIFIED',
    "publicationStatus" TEXT NOT NULL DEFAULT 'DRAFT',
    "verifiedUnderExceptionId" TEXT,
    "stemHash" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "publishedById" TEXT,
    "publishedAt" TIMESTAMP(3),
    "solutionVerifiedById" TEXT,
    "solutionVerifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExamQuestionVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExamQuestionVerification" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "checklist" JSONB NOT NULL,
    "note" TEXT,
    "exceptionId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExamQuestionVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationException" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "approvedById" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'USED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationException_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT NOT NULL,
    "actorRole" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "requestId" TEXT,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourseExamConfig" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "durationSeconds" INTEGER NOT NULL DEFAULT 7200,
    "passPercentage" DOUBLE PRECISION NOT NULL DEFAULT 80,
    "structure" JSONB NOT NULL,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "cooldownHours" INTEGER NOT NULL DEFAULT 24,
    "reviewMode" TEXT NOT NULL DEFAULT 'PASS_OR_EXHAUSTED',
    "minPoolDepth" DOUBLE PRECISION NOT NULL DEFAULT 2,
    "achievementTitle" TEXT,
    "passMessage" TEXT,
    "supportMessage" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseExamConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourseExamTopic" (
    "courseId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CourseExamTopic_pkey" PRIMARY KEY ("courseId","topicId")
);

-- CreateTable
CREATE TABLE "CourseExamAttempt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL DEFAULT 1,
    "isDevTest" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadlineAt" TIMESTAMP(3) NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "submitReason" TEXT,
    "autoSubmitted" BOOLEAN NOT NULL DEFAULT false,
    "configSnapshot" JSONB NOT NULL,
    "servedQuestions" JSONB NOT NULL,
    "savedAnswers" JSONB NOT NULL DEFAULT '{}',
    "rev" INTEGER NOT NULL DEFAULT 0,
    "tabSwitchCount" INTEGER NOT NULL DEFAULT 0,
    "warningState" TEXT NOT NULL DEFAULT 'NONE',
    "warningShownAt" TIMESTAMP(3),
    "warningAnsweredAt" TIMESTAMP(3),
    "eventIds" JSONB NOT NULL DEFAULT '[]',
    "gradingStartedAt" TIMESTAMP(3),
    "gradedAt" TIMESTAMP(3),
    "finalizedAt" TIMESTAMP(3),
    "score" DOUBLE PRECISION,
    "maxScore" DOUBLE PRECISION,
    "percentage" DOUBLE PRECISION,
    "passed" BOOLEAN,
    "results" JSONB,
    "resultSummary" JSONB,
    "shortage" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseExamAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourseExamAttemptQuestion" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "questionVersionId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "marks" DOUBLE PRECISION NOT NULL,
    "awardedMarks" DOUBLE PRECISION,
    "graded" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "CourseExamAttemptQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourseExamResult" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "bestPercentage" DOUBLE PRECISION NOT NULL,
    "bestAttemptId" TEXT NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "passedAt" TIMESTAMP(3),
    "attemptsUsed" INTEGER NOT NULL,
    "achievementTitle" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseExamResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnswerGradingJob" (
    "id" TEXT NOT NULL,
    "courseAttemptId" TEXT,
    "testingAttemptId" TEXT,
    "questionVersionId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "reason" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 4,
    "nextRunAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "lockedBy" TEXT,
    "lockedAt" TIMESTAMP(3),
    "answerText" TEXT NOT NULL,
    "deterministic" JSONB,
    "llm" JSONB,
    "criterionMarks" JSONB,
    "awardedMarks" DOUBLE PRECISION,
    "maxMarks" DOUBLE PRECISION NOT NULL,
    "source" TEXT,
    "confidence" DOUBLE PRECISION,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "AnswerGradingJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GradingEvent" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "event" TEXT NOT NULL,
    "actorId" TEXT,
    "detail" JSONB,

    CONSTRAINT "GradingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestingOverride" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "grantedById" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "scopeType" TEXT NOT NULL,
    "topicId" TEXT,
    "difficulty" TEXT,
    "reason" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "maxSessions" INTEGER NOT NULL DEFAULT 1,
    "sessionsUsed" INTEGER NOT NULL DEFAULT 0,
    "unverifiedPolicy" TEXT NOT NULL DEFAULT 'NONE',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,
    "revokeReason" TEXT,
    "firstUsedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TestingOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestingOverrideQuestion" (
    "overrideId" TEXT NOT NULL,
    "questionVersionId" TEXT NOT NULL,
    "addedById" TEXT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TestingOverrideQuestion_pkey" PRIMARY KEY ("overrideId","questionVersionId")
);

-- CreateTable
CREATE TABLE "TestingExamAttempt" (
    "id" TEXT NOT NULL,
    "overrideId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadlineAt" TIMESTAMP(3) NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "submitReason" TEXT,
    "autoSubmitted" BOOLEAN NOT NULL DEFAULT false,
    "configSnapshot" JSONB NOT NULL,
    "servedQuestions" JSONB NOT NULL,
    "savedAnswers" JSONB NOT NULL DEFAULT '{}',
    "rev" INTEGER NOT NULL DEFAULT 0,
    "tabSwitchCount" INTEGER NOT NULL DEFAULT 0,
    "warningState" TEXT NOT NULL DEFAULT 'NONE',
    "warningShownAt" TIMESTAMP(3),
    "warningAnsweredAt" TIMESTAMP(3),
    "eventIds" JSONB NOT NULL DEFAULT '[]',
    "gradingStartedAt" TIMESTAMP(3),
    "gradedAt" TIMESTAMP(3),
    "finalizedAt" TIMESTAMP(3),
    "score" DOUBLE PRECISION,
    "maxScore" DOUBLE PRECISION,
    "percentage" DOUBLE PRECISION,
    "passed" BOOLEAN,
    "results" JSONB,
    "resultSummary" JSONB,
    "shortage" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TestingExamAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestingExamAttemptQuestion" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "questionVersionId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "marks" DOUBLE PRECISION NOT NULL,
    "awardedMarks" DOUBLE PRECISION,
    "graded" BOOLEAN NOT NULL DEFAULT false,
    "verificationAtServe" TEXT NOT NULL,

    CONSTRAINT "TestingExamAttemptQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestingAssessmentAttempt" (
    "id" TEXT NOT NULL,
    "overrideId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL,
    "questionIds" JSONB NOT NULL,
    "servedQuestions" JSONB,
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "score" DOUBLE PRECISION,
    "maxScore" DOUBLE PRECISION,
    "percentage" DOUBLE PRECISION,
    "answers" JSONB,
    "subtopicBreakdown" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TestingAssessmentAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExamQuestion_legacyPracticeQuestionId_key" ON "ExamQuestion"("legacyPracticeQuestionId");

-- CreateIndex
CREATE UNIQUE INDEX "ExamQuestion_currentPublishedVersionId_key" ON "ExamQuestion"("currentPublishedVersionId");

-- CreateIndex
CREATE INDEX "ExamQuestion_courseId_topicId_questionType_lifecycle_idx" ON "ExamQuestion"("courseId", "topicId", "questionType", "lifecycle");

-- CreateIndex
CREATE INDEX "ExamQuestionVersion_verificationStatus_publicationStatus_idx" ON "ExamQuestionVersion"("verificationStatus", "publicationStatus");

-- CreateIndex
CREATE INDEX "ExamQuestionVersion_stemHash_idx" ON "ExamQuestionVersion"("stemHash");

-- CreateIndex
CREATE UNIQUE INDEX "ExamQuestionVersion_questionId_versionNo_key" ON "ExamQuestionVersion"("questionId", "versionNo");

-- CreateIndex
CREATE INDEX "ExamQuestionVerification_versionId_idx" ON "ExamQuestionVerification"("versionId");

-- CreateIndex
CREATE INDEX "VerificationException_versionId_idx" ON "VerificationException"("versionId");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_at_idx" ON "AuditLog"("entityType", "entityId", "at");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_at_idx" ON "AuditLog"("actorId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "CourseExamConfig_courseId_key" ON "CourseExamConfig"("courseId");

-- CreateIndex
CREATE INDEX "CourseExamAttempt_userId_courseId_idx" ON "CourseExamAttempt"("userId", "courseId");

-- CreateIndex
CREATE INDEX "CourseExamAttempt_status_deadlineAt_idx" ON "CourseExamAttempt"("status", "deadlineAt");

-- CreateIndex
CREATE INDEX "CourseExamAttemptQuestion_questionVersionId_idx" ON "CourseExamAttemptQuestion"("questionVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "CourseExamAttemptQuestion_attemptId_position_key" ON "CourseExamAttemptQuestion"("attemptId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "CourseExamAttemptQuestion_attemptId_questionVersionId_key" ON "CourseExamAttemptQuestion"("attemptId", "questionVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "CourseExamResult_userId_courseId_key" ON "CourseExamResult"("userId", "courseId");

-- CreateIndex
CREATE INDEX "AnswerGradingJob_status_nextRunAt_idx" ON "AnswerGradingJob"("status", "nextRunAt");

-- CreateIndex
CREATE UNIQUE INDEX "AnswerGradingJob_courseAttemptId_questionVersionId_key" ON "AnswerGradingJob"("courseAttemptId", "questionVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "AnswerGradingJob_testingAttemptId_questionVersionId_key" ON "AnswerGradingJob"("testingAttemptId", "questionVersionId");

-- CreateIndex
CREATE INDEX "GradingEvent_jobId_at_idx" ON "GradingEvent"("jobId", "at");

-- CreateIndex
CREATE INDEX "TestingOverride_studentId_status_expiresAt_idx" ON "TestingOverride"("studentId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "TestingExamAttempt_studentId_courseId_idx" ON "TestingExamAttempt"("studentId", "courseId");

-- CreateIndex
CREATE INDEX "TestingExamAttempt_status_deadlineAt_idx" ON "TestingExamAttempt"("status", "deadlineAt");

-- CreateIndex
CREATE INDEX "TestingExamAttemptQuestion_questionVersionId_idx" ON "TestingExamAttemptQuestion"("questionVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "TestingExamAttemptQuestion_attemptId_position_key" ON "TestingExamAttemptQuestion"("attemptId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "TestingExamAttemptQuestion_attemptId_questionVersionId_key" ON "TestingExamAttemptQuestion"("attemptId", "questionVersionId");

-- CreateIndex
CREATE INDEX "TestingAssessmentAttempt_userId_courseId_topicId_idx" ON "TestingAssessmentAttempt"("userId", "courseId", "topicId");

-- AddForeignKey
ALTER TABLE "ExamQuestion" ADD CONSTRAINT "ExamQuestion_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamQuestion" ADD CONSTRAINT "ExamQuestion_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamQuestion" ADD CONSTRAINT "ExamQuestion_currentPublishedVersionId_fkey" FOREIGN KEY ("currentPublishedVersionId") REFERENCES "ExamQuestionVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamQuestionVersion" ADD CONSTRAINT "ExamQuestionVersion_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "ExamQuestion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamQuestionVersion" ADD CONSTRAINT "EQV_exception_fkey" FOREIGN KEY ("verifiedUnderExceptionId") REFERENCES "VerificationException"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamQuestionVerification" ADD CONSTRAINT "ExamQuestionVerification_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ExamQuestionVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationException" ADD CONSTRAINT "VerificationException_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ExamQuestionVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseExamConfig" ADD CONSTRAINT "CourseExamConfig_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseExamTopic" ADD CONSTRAINT "CourseExamTopic_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseExamTopic" ADD CONSTRAINT "CourseExamTopic_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseExamAttempt" ADD CONSTRAINT "CourseExamAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseExamAttempt" ADD CONSTRAINT "CourseExamAttempt_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseExamAttemptQuestion" ADD CONSTRAINT "CourseExamAttemptQuestion_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "CourseExamAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseExamAttemptQuestion" ADD CONSTRAINT "CourseExamAttemptQuestion_questionVersionId_fkey" FOREIGN KEY ("questionVersionId") REFERENCES "ExamQuestionVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseExamResult" ADD CONSTRAINT "CourseExamResult_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseExamResult" ADD CONSTRAINT "CourseExamResult_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseExamResult" ADD CONSTRAINT "CourseExamResult_bestAttemptId_fkey" FOREIGN KEY ("bestAttemptId") REFERENCES "CourseExamAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnswerGradingJob" ADD CONSTRAINT "AnswerGradingJob_courseAttemptId_fkey" FOREIGN KEY ("courseAttemptId") REFERENCES "CourseExamAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnswerGradingJob" ADD CONSTRAINT "AnswerGradingJob_testingAttemptId_fkey" FOREIGN KEY ("testingAttemptId") REFERENCES "TestingExamAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnswerGradingJob" ADD CONSTRAINT "AnswerGradingJob_questionVersionId_fkey" FOREIGN KEY ("questionVersionId") REFERENCES "ExamQuestionVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GradingEvent" ADD CONSTRAINT "GradingEvent_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "AnswerGradingJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestingOverride" ADD CONSTRAINT "TestingOverride_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestingOverrideQuestion" ADD CONSTRAINT "TestingOverrideQuestion_overrideId_fkey" FOREIGN KEY ("overrideId") REFERENCES "TestingOverride"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestingOverrideQuestion" ADD CONSTRAINT "TestingOverrideQuestion_questionVersionId_fkey" FOREIGN KEY ("questionVersionId") REFERENCES "ExamQuestionVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestingExamAttempt" ADD CONSTRAINT "TestingExamAttempt_overrideId_fkey" FOREIGN KEY ("overrideId") REFERENCES "TestingOverride"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestingExamAttempt" ADD CONSTRAINT "TestingExamAttempt_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestingExamAttemptQuestion" ADD CONSTRAINT "TestingExamAttemptQuestion_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "TestingExamAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestingExamAttemptQuestion" ADD CONSTRAINT "TestingExamAttemptQuestion_questionVersionId_fkey" FOREIGN KEY ("questionVersionId") REFERENCES "ExamQuestionVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestingAssessmentAttempt" ADD CONSTRAINT "TestingAssessmentAttempt_overrideId_fkey" FOREIGN KEY ("overrideId") REFERENCES "TestingOverride"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

