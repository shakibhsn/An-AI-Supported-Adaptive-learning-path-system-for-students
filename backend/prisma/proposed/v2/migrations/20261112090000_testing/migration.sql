-- M5 real-student testing (separate tables) (EXPAND-ONLY: creates new objects only; alters/drops nothing that exists today). PROPOSED, not applied.
-- Generated from schema.v2.prisma by prisma migrate diff (offline) + hand-written hardening below.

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
ALTER TABLE "AnswerGradingJob" ADD CONSTRAINT "AnswerGradingJob_testingAttemptId_fkey" FOREIGN KEY ("testingAttemptId") REFERENCES "TestingExamAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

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

-- ---------------------------------------------------------------------------------------------
-- M5 hardening (hand-written; objects ONLY on the new M5 tables, plus one FK on the new AnswerGradingJob table). Not applied anywhere.
-- ---------------------------------------------------------------------------------------------
ALTER TABLE "TestingOverride" ADD CONSTRAINT "TO_scope_chk" CHECK ("scopeType" IN ('COURSE_EXAM','TOPIC_ASSESSMENT'));
ALTER TABLE "TestingOverride" ADD CONSTRAINT "TO_scope_fields_chk" CHECK (
  ("scopeType" = 'TOPIC_ASSESSMENT' AND "topicId" IS NOT NULL AND "difficulty" IS NOT NULL AND "difficulty" IN ('EASY','MEDIUM','HARD'))
  OR ("scopeType" = 'COURSE_EXAM' AND "topicId" IS NULL AND "difficulty" IS NULL));
ALTER TABLE "TestingOverride" ADD CONSTRAINT "TO_unverified_chk" CHECK ("unverifiedPolicy" IN ('NONE','LISTED_ONLY') AND ("unverifiedPolicy" = 'NONE' OR "scopeType" = 'COURSE_EXAM'));
ALTER TABLE "TestingOverride" ADD CONSTRAINT "TO_reason_chk" CHECK (char_length(btrim("reason")) >= 10);
ALTER TABLE "TestingOverride" ADD CONSTRAINT "TO_sessions_chk" CHECK ("maxSessions" BETWEEN 1 AND 5 AND "sessionsUsed" >= 0 AND "sessionsUsed" <= "maxSessions");
ALTER TABLE "TestingOverride" ADD CONSTRAINT "TO_status_chk" CHECK ("status" IN ('ACTIVE','REVOKED','EXPIRED','EXHAUSTED'));
ALTER TABLE "TestingOverride" ADD CONSTRAINT "TO_expiry_chk" CHECK ("expiresAt" > "createdAt");
ALTER TABLE "TestingOverride" ADD CONSTRAINT "TO_revoked_chk" CHECK ("status" <> 'REVOKED' OR ("revokedAt" IS NOT NULL AND "revokedById" IS NOT NULL AND "revokeReason" IS NOT NULL));

-- at most 20 explicitly listed questions per override; UNVERIFIED versions only on a LISTED_ONLY COURSE_EXAM override
CREATE FUNCTION "toq_limit_fn"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE o RECORD; v RECORD;
BEGIN
  SELECT "unverifiedPolicy","scopeType" INTO o FROM "TestingOverride" WHERE "id" = NEW."overrideId";
  SELECT "verificationStatus" INTO v FROM "ExamQuestionVersion" WHERE "id" = NEW."questionVersionId";
  IF (SELECT count(*) FROM "TestingOverrideQuestion" WHERE "overrideId" = NEW."overrideId") >= 20 THEN
    RAISE EXCEPTION 'A testing override may list at most 20 questions' USING ERRCODE = '23514';
  END IF;
  IF v."verificationStatus" <> 'VERIFIED' AND (o."unverifiedPolicy" <> 'LISTED_ONLY' OR o."scopeType" <> 'COURSE_EXAM') THEN
    RAISE EXCEPTION 'Unverified questions require a COURSE_EXAM override with unverifiedPolicy LISTED_ONLY' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER "toq_limit_trg" BEFORE INSERT ON "TestingOverrideQuestion" FOR EACH ROW EXECUTE FUNCTION "toq_limit_fn"();

ALTER TABLE "TestingExamAttempt" ADD CONSTRAINT "TEA_status_chk" CHECK ("status" IN ('in_progress','submitted','grading','review_pending','completed','expired'));
ALTER TABLE "TestingExamAttempt" ADD CONSTRAINT "TEA_deadline_chk" CHECK ("deadlineAt" > "startedAt");
ALTER TABLE "TestingExamAttemptQuestion" ADD CONSTRAINT "TEAQ_verification_chk" CHECK ("verificationAtServe" IN ('VERIFIED','UNVERIFIED'));
ALTER TABLE "TestingExamAttemptQuestion" ADD CONSTRAINT "TEAQ_marks_chk" CHECK ("marks" > 0 AND ("awardedMarks" IS NULL OR ("awardedMarks" >= 0 AND "awardedMarks" <= "marks")));
ALTER TABLE "TestingAssessmentAttempt" ADD CONSTRAINT "TAA_status_chk" CHECK ("status" IN ('in_progress','completed','expired'));

-- an UNVERIFIED question can be served in a testing attempt only if it is explicitly listed on that attempt's own override
CREATE FUNCTION "teaq_unverified_fn"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE v RECORD; ov TEXT;
BEGIN
  SELECT "verificationStatus" INTO v FROM "ExamQuestionVersion" WHERE "id" = NEW."questionVersionId";
  IF v."verificationStatus" = 'VERIFIED' THEN
    NEW."verificationAtServe" := 'VERIFIED';
    RETURN NEW;
  END IF;
  NEW."verificationAtServe" := 'UNVERIFIED';
  SELECT "overrideId" INTO ov FROM "TestingExamAttempt" WHERE "id" = NEW."attemptId";
  IF NOT EXISTS (SELECT 1 FROM "TestingOverrideQuestion" WHERE "overrideId" = ov AND "questionVersionId" = NEW."questionVersionId") THEN
    RAISE EXCEPTION 'Unverified question % is not listed on this testing override', NEW."questionVersionId" USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER "teaq_unverified_trg" BEFORE INSERT ON "TestingExamAttemptQuestion" FOR EACH ROW EXECUTE FUNCTION "teaq_unverified_fn"();

CREATE FUNCTION "eqv_used_testing_fn"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM "TestingExamAttemptQuestion" WHERE "questionVersionId" = OLD."id") AND (
       NEW."stem" IS DISTINCT FROM OLD."stem" OR NEW."options" IS DISTINCT FROM OLD."options" OR NEW."marks" IS DISTINCT FROM OLD."marks"
    OR NEW."rubric" IS DISTINCT FROM OLD."rubric" OR NEW."difficulty" IS DISTINCT FROM OLD."difficulty") THEN
    RAISE EXCEPTION 'Question version % is referenced by a testing attempt and cannot change', OLD."id" USING ERRCODE = '23000';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER "eqv_used_testing_trg" BEFORE UPDATE ON "ExamQuestionVersion" FOR EACH ROW EXECUTE FUNCTION "eqv_used_testing_fn"();
-- NOTE: the FK AnswerGradingJob.testingAttemptId -> TestingExamAttempt is emitted by the generated part of this migration.
