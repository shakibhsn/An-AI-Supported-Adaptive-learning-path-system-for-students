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
