/**
 * Roles are read from the DATABASE on every protected request - never from the JWT, a header, a URL parameter or localStorage.
 * No row (or no UserRole table yet) = STUDENT. Nothing in the API writes a role: only scripts/bootstrapDeveloper.ts does.
 */
import { prisma } from '../prisma';

export type Role = 'STUDENT' | 'DEVELOPER' | 'ADMIN';

export function normaliseRole(v: unknown): Role {
  return v === 'DEVELOPER' || v === 'ADMIN' ? v : 'STUDENT';
}

export async function getRole(userId: string): Promise<Role> {
  try {
    const row = await prisma.userRole.findUnique({ where: { userId }, select: { role: true } });
    return normaliseRole(row?.role);
  } catch {
    return 'STUDENT'; // table missing (not migrated) or any error: fail closed
  }
}

export const isPrivileged = (r: Role) => r === 'DEVELOPER' || r === 'ADMIN';

/** True only when the tools are enabled here AND this account is a DEVELOPER/ADMIN in the database. Students: always false. */
export async function devToolsAllowedFor(userId: string): Promise<boolean> {
  return devToolsEnabled() && isPrivileged(await getRole(userId));
}

/** Tools switch AND an explicit development/test environment. Unset or production = off. */
export function devToolsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.DEV_TOOLS_ENABLED === 'true' && (env.NODE_ENV === 'development' || env.NODE_ENV === 'test');
}
