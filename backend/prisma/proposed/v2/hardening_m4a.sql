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
