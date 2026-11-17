/**
 * Server-side session revocation. Each user has a version number (table "UserTokenVersion", migration 20261114120000_token_revocation); a login token
 * carries the version it was issued under (claim "tv", missing = 0). Logout raises the version, so every token issued before that stops working.
 *
 * Safe before the migration: if the table does not exist the whole feature is OFF and nothing changes (the probe result is cached; a missing table is
 * re-checked every 30 s so applying the migration needs no restart). Raw SQL only, so the Prisma client and the other models are untouched.
 */
import { prisma } from '../prisma';
import { logEvent } from '../utils/logger';

let ready = false;
let checkedAt = 0;
let probing: Promise<boolean> | null = null;
const RECHECK_MS = 30_000;
const cache = new Map<string, { v: number; at: number }>();
const CACHE_MS = 5_000;     // a version bump through THIS process is visible at once (the cache entry is replaced); this only bounds how stale a read can be

export async function revocationReady(): Promise<boolean> {
  if (ready) return true;
  if (probing) return probing;                       // simultaneous first requests share ONE probe
  const t = Date.now();
  if (checkedAt !== 0 && t - checkedAt < RECHECK_MS) return false;
  checkedAt = t;
  probing = (async () => {
    try {
      const rows = await prisma.$queryRaw<{ ok: boolean }[]>`SELECT to_regclass('public."UserTokenVersion"') IS NOT NULL AS ok`;
      ready = rows[0]?.ok === true;
    } catch { ready = false; }
    return ready;
  })().finally(() => { probing = null; });
  return probing;
}

/** The user's current token version (0 when the feature is off or the user has no row). */
export async function currentTokenVersion(userId: string): Promise<number> {
  if (!(await revocationReady())) return 0;
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.v;
  const rows = await prisma.$queryRaw<{ version: number }[]>`SELECT "version" FROM "UserTokenVersion" WHERE "userId" = ${userId}`;
  const v = rows[0]?.version ?? 0;
  cache.set(userId, { v, at: Date.now() });
  return v;
}

/** Revokes every token issued so far for this user. Returns the new version, or null when the feature is not available (table missing). */
export async function revokeAllTokens(userId: string): Promise<number | null> {
  if (!(await revocationReady())) return null;
  const rows = await prisma.$queryRaw<{ version: number }[]>`
    INSERT INTO "UserTokenVersion" ("userId", "version", "updatedAt") VALUES (${userId}, 1, now())
    ON CONFLICT ("userId") DO UPDATE SET "version" = "UserTokenVersion"."version" + 1, "updatedAt" = now()
    RETURNING "version"`;
  const v = rows[0]?.version ?? 1;
  cache.set(userId, { v, at: Date.now() });
  logEvent('info', 'auth.tokens_revoked', { version: v });
  return v;
}

/** True when a token issued under `claimed` is no longer valid. */
export async function isTokenRevoked(userId: string, claimed: number | undefined): Promise<boolean> {
  const cur = await currentTokenVersion(userId);
  return (typeof claimed === 'number' ? claimed : 0) < cur;
}

/** Test hook: forget the probe and the cache. */
export function resetTokenRevocationCacheForTests(): void { ready = false; checkedAt = 0; probing = null; cache.clear(); }
