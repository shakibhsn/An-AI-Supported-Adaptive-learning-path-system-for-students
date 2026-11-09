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
