-- Student onboarding: server-side enrollment, onboarding state, the course the student chose, and their SELF-REPORTED weak topics.
-- ADDITIVE ONLY: four new tables and two indexes; no existing table, column or row is altered or deleted. Safe to run on a live database, needs no downtime.
-- Until this migration is applied the application behaves exactly as before (it probes for the tables; see backend/src/services/onboarding.service.ts).
-- Rollback: prisma/proposed/v2/student_onboarding_rollback.sql (drops only these four tables; students' academic records are not stored here).
--
-- Why these tables exist: before this change there was NO server-side record of which courses a student studies (the choice lived only in the browser) and no
-- onboarding state. Nothing in the existing schema can hold a student's own statement "I find topic X difficult" without pretending it is assessed mastery,
-- so it is kept separately and is never mixed into TopicMastery.

CREATE TABLE IF NOT EXISTS "StudentOnboarding" (
  "userId"      TEXT         NOT NULL,
  "status"      TEXT         NOT NULL DEFAULT 'completed',
  "completedAt" TIMESTAMP(3),
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentOnboarding_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "StudentOnboarding_status_chk" CHECK ("status" IN ('in_progress', 'completed')),
  CONSTRAINT "StudentOnboarding_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "StudentCourseEnrollment" (
  "userId"    TEXT         NOT NULL,
  "courseId"  TEXT         NOT NULL,
  "source"    TEXT         NOT NULL DEFAULT 'onboarding',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentCourseEnrollment_pkey" PRIMARY KEY ("userId", "courseId"),
  CONSTRAINT "StudentCourseEnrollment_source_chk" CHECK ("source" IN ('onboarding', 'manual')),
  CONSTRAINT "StudentCourseEnrollment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "StudentCourseEnrollment_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "StudentCoursePreference" (
  "userId"        TEXT         NOT NULL,
  "courseId"      TEXT         NOT NULL,
  "mode"          TEXT         NOT NULL,
  "initialPathId" TEXT,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentCoursePreference_pkey" PRIMARY KEY ("userId", "courseId"),
  CONSTRAINT "StudentCoursePreference_mode_chk" CHECK ("mode" IN ('specific', 'not_sure', 'basics', 'whole_course')),
  CONSTRAINT "StudentCoursePreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "StudentCoursePreference_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "StudentCoursePreference_initialPathId_fkey" FOREIGN KEY ("initialPathId") REFERENCES "LearningPath"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "StudentSelfReportedTopic" (
  "userId"    TEXT         NOT NULL,
  "courseId"  TEXT         NOT NULL,
  "topicId"   TEXT         NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentSelfReportedTopic_pkey" PRIMARY KEY ("userId", "topicId"),
  CONSTRAINT "StudentSelfReportedTopic_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "StudentSelfReportedTopic_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "StudentSelfReportedTopic_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "StudentSelfReportedTopic_userId_courseId_idx" ON "StudentSelfReportedTopic" ("userId", "courseId");
CREATE INDEX IF NOT EXISTS "StudentCourseEnrollment_courseId_idx" ON "StudentCourseEnrollment" ("courseId");
