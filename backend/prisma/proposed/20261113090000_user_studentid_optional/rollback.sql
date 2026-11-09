-- Rollback of 20261113090000_user_studentid_optional. Refuses to run (and changes nothing) if any account has no Student ID,
-- because the column cannot be made required while NULLs exist; give those accounts an ID first (or remove them) deliberately.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "User" WHERE "studentId" IS NULL) THEN
    RAISE EXCEPTION 'cannot restore NOT NULL: % account(s) have no Student ID', (SELECT count(*) FROM "User" WHERE "studentId" IS NULL);
  END IF;
END $$;
ALTER TABLE "User" ALTER COLUMN "studentId" SET NOT NULL;
COMMIT;
