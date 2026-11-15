-- Server-side session revocation ("log out everywhere"): one tiny ADDITIVE table. Nothing existing is altered or deleted.
-- A login token carries the user's version number (claim "tv", missing = 0). Logout raises the version, so every older token of that user stops working.
-- A user with no row has version 0, so every token issued before this migration stays valid until that user logs out.
-- The application checks that this table exists before using it: until this migration is applied, behaviour is exactly as before (logout only discards the
-- token on the device). Applying it needs no downtime and no data change.
-- Rollback: prisma/proposed/v2/token_revocation_rollback.sql (drops the table; tokens then simply stop being checked).
CREATE TABLE IF NOT EXISTS "UserTokenVersion" (
  "userId"    TEXT         NOT NULL,
  "version"   INTEGER      NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserTokenVersion_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "UserTokenVersion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
