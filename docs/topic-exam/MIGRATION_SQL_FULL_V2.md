# Complete SQL of the three proposed migrations and their rollbacks (generated; NOT applied)
Source folder: `backend/prisma/proposed/v2/migrations/`. SHA-256 values are in `MIGRATION_SAFETY_PACK_V2.md` section 2.

## 20261110090000_question_bank/migration.sql
```sql
-- M4a question bank, versions, verification, audit (EXPAND-ONLY: creates new objects only; alters/drops nothing that exists today). PROPOSED, not applied.
-- Generated from schema.v2.prisma by prisma migrate diff (offline) + hand-written hardening below.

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

-- AddForeignKey
ALTER TABLE "ExamQuestion" ADD CONSTRAINT "ExamQuestion_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamQuestion" ADD CONSTRAINT "ExamQuestion_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamQuestion" ADD CONSTRAINT "ExamQuestion_currentPublishedVersionId_fkey" FOREIGN KEY ("currentPublishedVersionId") REFERENCES "ExamQuestionVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamQuestionVersion" ADD CONSTRAINT "ExamQuestionVersion_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "ExamQuestion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamQuestionVerification" ADD CONSTRAINT "ExamQuestionVerification_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ExamQuestionVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationException" ADD CONSTRAINT "VerificationException_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ExamQuestionVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- M4a hardening (hand-written; creates objects ONLY on the new M4a tables). Not applied anywhere.
-- ---------------------------------------------------------------------------------------------
ALTER TABLE "ExamQuestion" ADD CONSTRAINT "ExamQuestion_lifecycle_chk" CHECK ("lifecycle" IN ('ACTIVE','DISABLED','ARCHIVED'));
ALTER TABLE "ExamQuestion" ADD CONSTRAINT "ExamQuestion_type_chk" CHECK ("questionType" IN ('PROBLEM_SOLVING','SHORT_ANSWER','MCQ'));

ALTER TABLE "ExamQuestionVersion" ADD CONSTRAINT "EQV_marks_chk" CHECK ("marks" > 0);
ALTER TABLE "ExamQuestionVersion" ADD CONSTRAINT "EQV_minutes_chk" CHECK ("expectedMinutes" > 0);
ALTER TABLE "ExamQuestionVersion" ADD CONSTRAINT "EQV_versionNo_chk" CHECK ("versionNo" >= 1);
ALTER TABLE "ExamQuestionVersion" ADD CONSTRAINT "EQV_verification_chk" CHECK ("verificationStatus" IN ('UNVERIFIED','VERIFIED'));
ALTER TABLE "ExamQuestionVersion" ADD CONSTRAINT "EQV_publication_chk" CHECK ("publicationStatus" IN ('DRAFT','PUBLISHED'));
ALTER TABLE "ExamQuestionVersion" ADD CONSTRAINT "EQV_solution_chk" CHECK ("solutionStatus" IN ('NONE','UNVERIFIED','VERIFIED'));
ALTER TABLE "ExamQuestionVersion" ADD CONSTRAINT "EQV_outline_chk" CHECK ("outlineStatus" IN ('IN_OUTLINE','OUT_OF_OUTLINE','UNKNOWN'));
ALTER TABLE "ExamQuestionVersion" ADD CONSTRAINT "EQV_difficulty_chk" CHECK ("difficulty" IN ('EASY','MEDIUM','HARD'));
-- publication guard: a version can be PUBLISHED only if VERIFIED and in the outline
ALTER TABLE "ExamQuestionVersion" ADD CONSTRAINT "EQV_publish_guard_chk" CHECK ("publicationStatus" <> 'PUBLISHED' OR ("verificationStatus" = 'VERIFIED' AND "outlineStatus" = 'IN_OUTLINE'));
-- a VERIFIED version records who/when; reviewer must differ from author unless a recorded exception exists
ALTER TABLE "ExamQuestionVersion" ADD CONSTRAINT "EQV_verified_by_chk" CHECK ("verificationStatus" <> 'VERIFIED' OR ("verifiedById" IS NOT NULL AND "verifiedAt" IS NOT NULL));
ALTER TABLE "ExamQuestionVersion" ADD CONSTRAINT "EQV_author_reviewer_chk" CHECK ("verificationStatus" <> 'VERIFIED' OR "verifiedById" IS DISTINCT FROM "authorId" OR "verifiedUnderExceptionId" IS NOT NULL);
ALTER TABLE "ExamQuestionVersion" ADD CONSTRAINT "EQV_published_by_chk" CHECK ("publicationStatus" <> 'PUBLISHED' OR ("publishedById" IS NOT NULL AND "publishedAt" IS NOT NULL));
ALTER TABLE "ExamQuestionVersion" ADD CONSTRAINT "EQV_exception_fkey" FOREIGN KEY ("verifiedUnderExceptionId") REFERENCES "VerificationException"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ExamQuestionVerification" ADD CONSTRAINT "EQVer_outcome_chk" CHECK ("outcome" IN ('APPROVED','CHANGES_REQUESTED'));
ALTER TABLE "VerificationException" ADD CONSTRAINT "VerEx_reason_chk" CHECK (char_length(btrim("reason")) >= 20);
ALTER TABLE "VerificationException" ADD CONSTRAINT "VerEx_status_chk" CHECK ("status" IN ('USED','WITHDRAWN'));
ALTER TABLE "VerificationException" ADD CONSTRAINT "VerEx_distinct_chk" CHECK ("approvedById" <> "authorId");

-- content of a VERIFIED version is immutable; versions are never deleted
CREATE FUNCTION "eqv_immutable_fn"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ExamQuestionVersion rows are never deleted (id %)', OLD."id" USING ERRCODE = '23000';
  END IF;
  IF OLD."verificationStatus" = 'VERIFIED' AND (
       NEW."questionId" IS DISTINCT FROM OLD."questionId" OR NEW."versionNo" IS DISTINCT FROM OLD."versionNo"
    OR NEW."stem" IS DISTINCT FROM OLD."stem" OR NEW."options" IS DISTINCT FROM OLD."options"
    OR NEW."difficulty" IS DISTINCT FROM OLD."difficulty" OR NEW."marks" IS DISTINCT FROM OLD."marks"
    OR NEW."expectedMinutes" IS DISTINCT FROM OLD."expectedMinutes" OR NEW."rubric" IS DISTINCT FROM OLD."rubric"
    OR NEW."expectedConcepts" IS DISTINCT FROM OLD."expectedConcepts" OR NEW."stemHash" IS DISTINCT FROM OLD."stemHash"
    OR NEW."authorId" IS DISTINCT FROM OLD."authorId") THEN
    RAISE EXCEPTION 'A VERIFIED question version is immutable; create a new version instead (id %)', OLD."id" USING ERRCODE = '23000';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER "eqv_immutable_trg" BEFORE UPDATE OR DELETE ON "ExamQuestionVersion" FOR EACH ROW EXECUTE FUNCTION "eqv_immutable_fn"();

-- append-only audit trail (and the same function is reused for GradingEvent in M4b)
CREATE FUNCTION "append_only_fn"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP USING ERRCODE = '23000';
END $fn$;
CREATE TRIGGER "auditlog_append_only_trg" BEFORE UPDATE OR DELETE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION "append_only_fn"();
CREATE TRIGGER "auditlog_no_truncate_trg" BEFORE TRUNCATE ON "AuditLog" FOR EACH STATEMENT EXECUTE FUNCTION "append_only_fn"();
CREATE TRIGGER "verification_append_only_trg" BEFORE UPDATE OR DELETE ON "ExamQuestionVerification" FOR EACH ROW EXECUTE FUNCTION "append_only_fn"();
```

## 20261110090000_question_bank/rollback.sql
```sql
-- Rollback for M4a question bank, versions, verification, audit. Drops ONLY objects this migration created. Run later migrations' rollbacks first. Data in these tables is lost: export first.
BEGIN;
DROP TRIGGER IF EXISTS "verification_append_only_trg" ON "ExamQuestionVerification";
DROP TRIGGER IF EXISTS "auditlog_no_truncate_trg" ON "AuditLog";
DROP TRIGGER IF EXISTS "auditlog_append_only_trg" ON "AuditLog";
DROP TRIGGER IF EXISTS "eqv_immutable_trg" ON "ExamQuestionVersion";
ALTER TABLE "ExamQuestionVersion" DROP CONSTRAINT IF EXISTS "EQV_exception_fkey";
DROP TABLE IF EXISTS "AuditLog";
DROP TABLE IF EXISTS "ExamQuestionVerification";
DROP TABLE IF EXISTS "VerificationException";
ALTER TABLE "ExamQuestion" DROP CONSTRAINT IF EXISTS "ExamQuestion_currentPublishedVersionId_fkey";
DROP TABLE IF EXISTS "ExamQuestionVersion";
DROP TABLE IF EXISTS "ExamQuestion";
DROP FUNCTION IF EXISTS "eqv_immutable_fn"();
DROP FUNCTION IF EXISTS "append_only_fn"();
COMMIT;
```

## 20261111090000_course_exam/migration.sql
```sql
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
```

## 20261111090000_course_exam/rollback.sql
```sql
-- Rollback for M4b course exam (official) + asynchronous grading. Drops ONLY objects this migration created. Run later migrations' rollbacks first. Data in these tables is lost: export first.
BEGIN;
DROP TRIGGER IF EXISTS "gradingevent_append_only_trg" ON "GradingEvent";
DROP TRIGGER IF EXISTS "eqv_used_course_trg" ON "ExamQuestionVersion";
DROP FUNCTION IF EXISTS "eqv_used_course_fn"();
DROP TABLE IF EXISTS "GradingEvent";
DROP TABLE IF EXISTS "AnswerGradingJob";
DROP TABLE IF EXISTS "CourseExamResult";
DROP TABLE IF EXISTS "CourseExamAttemptQuestion";
DROP TABLE IF EXISTS "CourseExamAttempt";
DROP TABLE IF EXISTS "CourseExamTopic";
DROP TABLE IF EXISTS "CourseExamConfig";
DROP FUNCTION IF EXISTS "cer_official_attempt_fn"();
DROP FUNCTION IF EXISTS "ceaq_published_only_fn"();
COMMIT;
```

## 20261112090000_testing/migration.sql
```sql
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
```

## 20261112090000_testing/rollback.sql
```sql
-- Rollback for M5 real-student testing (separate tables). Drops ONLY objects this migration created. Run later migrations' rollbacks first. Data in these tables is lost: export first.
BEGIN;
ALTER TABLE "AnswerGradingJob" DROP CONSTRAINT IF EXISTS "AnswerGradingJob_testingAttemptId_fkey";
DROP TRIGGER IF EXISTS "eqv_used_testing_trg" ON "ExamQuestionVersion";
DROP FUNCTION IF EXISTS "eqv_used_testing_fn"();
DROP TABLE IF EXISTS "TestingAssessmentAttempt";
DROP TABLE IF EXISTS "TestingExamAttemptQuestion";
DROP TABLE IF EXISTS "TestingExamAttempt";
DROP TABLE IF EXISTS "TestingOverrideQuestion";
DROP TABLE IF EXISTS "TestingOverride";
DROP FUNCTION IF EXISTS "teaq_unverified_fn"();
DROP FUNCTION IF EXISTS "toq_limit_fn"();
COMMIT;
```

