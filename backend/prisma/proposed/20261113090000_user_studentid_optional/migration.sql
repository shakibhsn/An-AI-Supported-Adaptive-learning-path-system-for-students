-- Optional Student ID for approved staff accounts (PROPOSED - not applied anywhere).
-- Existing rows are untouched; the UNIQUE index stays (PostgreSQL allows several NULLs in a unique index, so two staff accounts without an ID do not collide,
-- and two accounts can still never share a real Student ID). The application only creates a NULL Student ID for emails on the server-side staff sign-up list.
ALTER TABLE "User" ALTER COLUMN "studentId" DROP NOT NULL;
