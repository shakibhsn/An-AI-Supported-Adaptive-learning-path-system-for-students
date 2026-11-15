-- Rollback of 20261114120000_token_revocation. Safe at any time: the table only holds per-user version counters (no academic data).
-- After this the application stops checking token versions (it probes for the table) and logout goes back to discarding the token on the device only.
DROP TABLE IF EXISTS "UserTokenVersion";
