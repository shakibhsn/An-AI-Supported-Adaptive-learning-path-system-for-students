-- M4b course exam (official) + asynchronous grading (EXPAND-ONLY: creates new objects only; alters/drops nothing that exists today). PROPOSED, not applied.
-- Generated from schema.v2.prisma by prisma migrate diff (offline) + hand-written hardening below.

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
ALTER TABLE "AnswerGradingJob" ADD CONSTRAINT "AnswerGradingJob_questionVersionId_fkey" FOREIGN KEY ("questionVersionId") REFERENCES "ExamQuestionVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GradingEvent" ADD CONSTRAINT "GradingEvent_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "AnswerGradingJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- M4b hardening (hand-written; objects ONLY on the new M4b tables and the new M4a version table's trigger set). Not applied anywhere.
-- ---------------------------------------------------------------------------------------------
ALTER TABLE "CourseExamConfig" ADD CONSTRAINT "CEC_duration_chk" CHECK ("durationSeconds" BETWEEN 600 AND 21600);
ALTER TABLE "CourseExamConfig" ADD CONSTRAINT "CEC_pass_chk" CHECK ("passPercentage" > 0 AND "passPercentage" <= 100);
ALTER TABLE "CourseExamConfig" ADD CONSTRAINT "CEC_attempts_chk" CHECK ("maxAttempts" >= 1 AND "maxAttempts" <= 20);
ALTER TABLE "CourseExamConfig" ADD CONSTRAINT "CEC_cooldown_chk" CHECK ("cooldownHours" >= 0);
ALTER TABLE "CourseExamConfig" ADD CONSTRAINT "CEC_pool_chk" CHECK ("minPoolDepth" >= 1);
ALTER TABLE "CourseExamConfig" ADD CONSTRAINT "CEC_review_chk" CHECK ("reviewMode" IN ('PASS_OR_EXHAUSTED','ALWAYS','NEVER'));

ALTER TABLE "CourseExamAttempt" ADD CONSTRAINT "CEA_status_chk" CHECK ("status" IN ('in_progress','submitted','grading','review_pending','completed','expired'));
ALTER TABLE "CourseExamAttempt" ADD CONSTRAINT "CEA_number_chk" CHECK ("attemptNumber" >= 1);
ALTER TABLE "CourseExamAttempt" ADD CONSTRAINT "CEA_pct_chk" CHECK ("percentage" IS NULL OR ("percentage" >= 0 AND "percentage" <= 100));
ALTER TABLE "CourseExamAttempt" ADD CONSTRAINT "CEA_deadline_chk" CHECK ("deadlineAt" > "startedAt");
ALTER TABLE "CourseExamAttempt" ADD CONSTRAINT "CEA_warning_chk" CHECK ("warningState" IN ('NONE','PENDING','ACCEPTED','DECLINED'));
-- at most ONE in-progress official attempt per student and course; official attempt numbers are unique
CREATE UNIQUE INDEX "CEA_one_open_official_uq" ON "CourseExamAttempt" ("userId","courseId") WHERE "status" = 'in_progress' AND "isDevTest" = false;
CREATE UNIQUE INDEX "CEA_official_number_uq" ON "CourseExamAttempt" ("userId","courseId","attemptNumber") WHERE "isDevTest" = false;

ALTER TABLE "CourseExamAttemptQuestion" ADD CONSTRAINT "CEAQ_marks_chk" CHECK ("marks" > 0 AND ("awardedMarks" IS NULL OR ("awardedMarks" >= 0 AND "awardedMarks" <= "marks")));

ALTER TABLE "CourseExamResult" ADD CONSTRAINT "CER_pct_chk" CHECK ("bestPercentage" >= 0 AND "bestPercentage" <= 100);
ALTER TABLE "CourseExamResult" ADD CONSTRAINT "CER_passed_chk" CHECK ("passed" = false OR "passedAt" IS NOT NULL);
-- the result may only point at an OFFICIAL (non developer-test) attempt of the same student and course
CREATE FUNCTION "cer_official_attempt_fn"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE a RECORD;
BEGIN
  SELECT "userId","courseId","isDevTest" INTO a FROM "CourseExamAttempt" WHERE "id" = NEW."bestAttemptId";
  IF NOT FOUND OR a."isDevTest" OR a."userId" <> NEW."userId" OR a."courseId" <> NEW."courseId" THEN
    RAISE EXCEPTION 'CourseExamResult must reference an official attempt of the same student and course' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER "cer_official_attempt_trg" BEFORE INSERT OR UPDATE ON "CourseExamResult" FOR EACH ROW EXECUTE FUNCTION "cer_official_attempt_fn"();

-- official attempts may only serve VERIFIED + PUBLISHED versions (the selection function also enforces this; this is the last line of defence)
-- Developer self-test attempts (isDevTest) follow the same rule: unverified questions are only ever served through the Testing* tables.
CREATE FUNCTION "ceaq_published_only_fn"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE v RECORD;
BEGIN
  SELECT "verificationStatus","publicationStatus" INTO v FROM "ExamQuestionVersion" WHERE "id" = NEW."questionVersionId";
  IF NOT FOUND OR v."verificationStatus" <> 'VERIFIED' OR v."publicationStatus" <> 'PUBLISHED' THEN
    RAISE EXCEPTION 'Course exam attempts may only serve VERIFIED and PUBLISHED question versions' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER "ceaq_published_only_trg" BEFORE INSERT ON "CourseExamAttemptQuestion" FOR EACH ROW EXECUTE FUNCTION "ceaq_published_only_fn"();

-- a version served in any course attempt becomes content-frozen even if it was not VERIFIED (defence in depth)
CREATE FUNCTION "eqv_used_course_fn"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM "CourseExamAttemptQuestion" WHERE "questionVersionId" = OLD."id") AND (
       NEW."stem" IS DISTINCT FROM OLD."stem" OR NEW."options" IS DISTINCT FROM OLD."options" OR NEW."marks" IS DISTINCT FROM OLD."marks"
    OR NEW."rubric" IS DISTINCT FROM OLD."rubric" OR NEW."difficulty" IS DISTINCT FROM OLD."difficulty") THEN
    RAISE EXCEPTION 'Question version % is referenced by an exam attempt and cannot change', OLD."id" USING ERRCODE = '23000';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER "eqv_used_course_trg" BEFORE UPDATE ON "ExamQuestionVersion" FOR EACH ROW EXECUTE FUNCTION "eqv_used_course_fn"();

ALTER TABLE "AnswerGradingJob" ADD CONSTRAINT "AGJ_one_attempt_chk" CHECK (("courseAttemptId" IS NOT NULL) <> ("testingAttemptId" IS NOT NULL));
ALTER TABLE "AnswerGradingJob" ADD CONSTRAINT "AGJ_status_chk" CHECK ("status" IN ('QUEUED','RUNNING','DONE','NEEDS_REVIEW','CANCELLED'));
ALTER TABLE "AnswerGradingJob" ADD CONSTRAINT "AGJ_attempts_chk" CHECK ("attempts" >= 0 AND "maxAttempts" >= 1 AND "attempts" <= "maxAttempts" + 1);
ALTER TABLE "AnswerGradingJob" ADD CONSTRAINT "AGJ_marks_chk" CHECK ("maxMarks" > 0 AND ("awardedMarks" IS NULL OR ("awardedMarks" >= 0 AND "awardedMarks" <= "maxMarks")));
ALTER TABLE "AnswerGradingJob" ADD CONSTRAINT "AGJ_source_chk" CHECK ("source" IS NULL OR "source" IN ('DETERMINISTIC','LLM','HYBRID','MANUAL'));
ALTER TABLE "AnswerGradingJob" ADD CONSTRAINT "AGJ_confidence_chk" CHECK ("confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 1));
ALTER TABLE "AnswerGradingJob" ADD CONSTRAINT "AGJ_done_chk" CHECK ("status" NOT IN ('DONE') OR "awardedMarks" IS NOT NULL);
-- worker claim query is "status = QUEUED AND nextRunAt <= now() ORDER BY priority DESC, nextRunAt FOR UPDATE SKIP LOCKED"
CREATE INDEX "AGJ_claim_idx" ON "AnswerGradingJob" ("priority" DESC, "nextRunAt") WHERE "status" = 'QUEUED';
CREATE TRIGGER "gradingevent_append_only_trg" BEFORE UPDATE OR DELETE ON "GradingEvent" FOR EACH ROW EXECUTE FUNCTION "append_only_fn"();
