/**
 * Minimal SQL client abstraction for the v2 (Option B) services.
 *
 * The v2 tables do not exist in the Prisma schema yet (their migrations are NOT applied), so these services talk to PostgreSQL with
 * plain parameterised SQL through this interface. In production the adapter wraps Prisma's raw queries; in tests it wraps an in-memory
 * PostgreSQL. Nothing in this folder is imported by the running application until the migrations are approved and applied.
 */
import { randomUUID } from 'crypto';

export interface SqlClient {
  /** Parameterised query ($1, $2 ...). Returns rows as plain objects. */
  query<T = Record<string, any>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs fn inside one transaction (commit on success, rollback on throw). */
  transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T>;
}

/** Minimal shape of PrismaClient / Prisma transaction client that the adapter needs. */
export interface PrismaLike {
  $queryRawUnsafe(query: string, ...values: unknown[]): Promise<unknown>;
  $transaction<T>(fn: (tx: any) => Promise<T>, options?: { timeout?: number; maxWait?: number }): Promise<T>;
}

/** `alreadyInTransaction` is for a Prisma interactive-transaction client (tests use it to run a flow and roll everything back). */
export function prismaSql(prisma: PrismaLike, alreadyInTransaction = false): SqlClient {
  const wrap = (c: PrismaLike, inTx: boolean): SqlClient => ({
    query: async <T>(sql: string, params: unknown[] = []) => (await c.$queryRawUnsafe(sql, ...params)) as T[],
    transaction: async <T>(fn: (tx: SqlClient) => Promise<T>) => (inTx ? fn(wrap(c, true)) : c.$transaction((tx) => fn(wrap(tx, true)), { timeout: 20000, maxWait: 5000 })),
  });
  return wrap(prisma, alreadyInTransaction);
}

export const newId = (): string => randomUUID().replace(/-/g, '');

/** ISO string that PostgreSQL casts with `$n::timestamp` (the zone suffix is ignored by the timestamp type, so values are UTC wall time, like Prisma stores them). */
export const iso = (d: Date): string => d.toISOString();

/** Column expression that returns a timestamp as an ISO-8601 UTC string, independent of driver/time-zone behaviour. */
export const tsOut = (col: string, alias?: string): string => `to_char(${col}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "${alias ?? col.replace(/[^A-Za-z0-9_]/g, '')}"`;

export type Clock = () => Date;
export const systemClock: Clock = () => new Date();

export class ServiceError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}
export function fail(code: string, message: string, status = 400): never { throw new ServiceError(code, message, status); }
