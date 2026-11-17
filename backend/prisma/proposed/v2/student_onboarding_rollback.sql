-- Rollback of 20261117100000_student_onboarding. Drops ONLY the four onboarding tables (enrollment, onboarding state, course preference, self-reported topics).
-- No academic data lives in them: mastery, attempts, results and learning paths are untouched (a learning path created by onboarding stays as an ordinary
-- LearningPath row). After this the application stops using onboarding (it probes for the tables) and the sign-in flow returns to the previous behaviour.
DROP TABLE IF EXISTS "StudentSelfReportedTopic";
DROP TABLE IF EXISTS "StudentCoursePreference";
DROP TABLE IF EXISTS "StudentCourseEnrollment";
DROP TABLE IF EXISTS "StudentOnboarding";
