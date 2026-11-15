/**
 * Learning activity tracking (Sections 2-6).
 *
 * The frontend owns the actual clock: it starts a span, pauses/resumes it
 * around document.visibilitychange, and reports the real elapsed ACTIVE
 * seconds back here - this module never guesses a duration on its own. See
 * frontend/index.html's ActivityTracker for the client half.
 *
 * source: "in_app" spans have a trustworthy durationSeconds. "external"
 * spans (a YouTube/article link opened in a new tab) are logged as a single
 * discrete open event with durationSeconds fixed at 0 - Section 5 is
 * explicit that we must never claim to know how long a student watched
 * something outside the app.
 */

import { prisma } from '../prisma';

export type ActivityType = 'MATERIAL_VIEW' | 'READING' | 'PRACTICE' | 'QUIZ' | 'AI_INTERACTION';
export type ActivitySource = 'in_app' | 'external';

export interface StartActivityInput {
  userId: string;
  courseId: string;
  topicId?: string | null;
  materialId?: string | null;
  activityType: ActivityType;
  source?: ActivitySource;
}

export async function startActivity(input: StartActivityInput) {
  return prisma.learningActivity.create({
    data: {
      userId: input.userId,
      courseId: input.courseId,
      topicId: input.topicId || undefined,
      materialId: input.materialId || undefined,
      activityType: input.activityType,
      source: input.source ?? 'in_app',
    },
  });
}

/** Hard ceiling for one span (a stuck client clock can never claim more), and the slack allowed on top of the server-measured elapsed time. */
export const MAX_SPAN_SECONDS = 6 * 3600;
export const ELAPSED_TOLERANCE_SECONDS = Number(process.env.STUDYGUARD_TOLERANCE_SECONDS) >= 0 && process.env.STUDYGUARD_TOLERANCE_SECONDS !== undefined && process.env.STUDYGUARD_TOLERANCE_SECONDS !== '' ? Number(process.env.STUDYGUARD_TOLERANCE_SECONDS) : 5;

/**
 * The client's duration is a CLAIM, never the authority: a span cannot have been active for longer than the real time since the SERVER recorded its
 * start (plus a few seconds of network slack). Anything above is clamped to that, so a forged or runaway duration cannot inflate study time.
 * Returns the accepted value and whether it had to be clamped.
 */
export function acceptedDuration(claimedSeconds: number, startedAt: Date, nowMs: number): { seconds: number; clamped: boolean } {
  const claimed = Number.isFinite(claimedSeconds) ? Math.max(0, Math.floor(claimedSeconds)) : 0;
  const elapsed = Math.max(0, Math.floor((nowMs - startedAt.getTime()) / 1000));
  const ceiling = Math.min(MAX_SPAN_SECONDS, elapsed + ELAPSED_TOLERANCE_SECONDS);
  return claimed > ceiling ? { seconds: ceiling, clamped: true } : { seconds: claimed, clamped: false };
}

export type SpanWrite = { row: Awaited<ReturnType<typeof prisma.learningActivity.update>>; ignored: boolean; clamped: boolean };

/**
 * Periodic in-progress update - overwrites durationSeconds with the client's current running total (clamped to the server-measured elapsed time).
 * Never touches endedAt, and never touches a span that has already ended: a late or duplicate heartbeat cannot reopen or rewrite it.
 */
export async function heartbeatActivity(id: string, userId: string, durationSeconds: number, nowMs = Date.now()): Promise<SpanWrite | null> {
  const row = await prisma.learningActivity.findFirst({ where: { id, userId } });
  if (!row) return null;
  if (row.endedAt) return { row, ignored: true, clamped: false };
  const { seconds, clamped } = acceptedDuration(durationSeconds, row.startedAt, nowMs);
  if (seconds === row.durationSeconds) return { row, ignored: false, clamped };     // a duplicate heartbeat changes nothing
  // Conditional write: the span must still be open at the moment of the update (an end that raced this heartbeat wins).
  const done = await prisma.learningActivity.updateMany({ where: { id, userId, endedAt: null }, data: { durationSeconds: seconds } });
  if (done.count !== 1) return { row: (await prisma.learningActivity.findUnique({ where: { id } })) ?? row, ignored: true, clamped: false };
  return { row: { ...row, durationSeconds: seconds }, ignored: false, clamped };
}

/**
 * Final write when the activity ends (completed, navigated away, or page unload). Idempotent: ending a span that has already ended returns it
 * unchanged (the first end is the real one), so a retried or duplicated end request never changes the recorded time.
 */
export async function endActivity(id: string, userId: string, durationSeconds: number, nowMs = Date.now()): Promise<SpanWrite | null> {
  const row = await prisma.learningActivity.findFirst({ where: { id, userId } });
  if (!row) return null;
  if (row.endedAt) return { row, ignored: true, clamped: false };
  const { seconds, clamped } = acceptedDuration(durationSeconds, row.startedAt, nowMs);
  const endedAt = new Date(nowMs);
  const done = await prisma.learningActivity.updateMany({ where: { id, userId, endedAt: null }, data: { durationSeconds: seconds, endedAt } });
  if (done.count !== 1) return { row: (await prisma.learningActivity.findUnique({ where: { id } })) ?? row, ignored: true, clamped: false };   // lost a race with another end
  return { row: { ...row, durationSeconds: seconds, endedAt }, ignored: false, clamped };
}

/** One-shot discrete event with no meaningful duration (external resource opened, an AI interaction occurred). */
export async function logInstant(input: StartActivityInput) {
  const now = new Date();
  return prisma.learningActivity.create({
    data: {
      userId: input.userId,
      courseId: input.courseId,
      topicId: input.topicId || undefined,
      materialId: input.materialId || undefined,
      activityType: input.activityType,
      source: input.source ?? 'external',
      startedAt: now,
      endedAt: now,
      durationSeconds: 0,
    },
  });
}

export interface ActivitySummaryRow {
  activityType: ActivityType;
  totalSeconds: number;
  count: number;
}

export interface ActivitySummary {
  byType: ActivitySummaryRow[];
  totalSeconds: number;
  inAppSeconds: number;
  externalOpens: number;
}

function since(range: 'today' | 'week' | 'all'): Date | undefined {
  if (range === 'all') return undefined;
  const d = new Date();
  if (range === 'today') {
    d.setHours(0, 0, 0, 0);
    return d;
  }
  // week: last 7 days rolling, matches the "This Week" example in the spec.
  d.setDate(d.getDate() - 7);
  return d;
}

export async function getActivitySummary(
  userId: string,
  opts: { courseId?: string; topicId?: string; range?: 'today' | 'week' | 'all' } = {},
): Promise<ActivitySummary> {
  const createdAtGte = since(opts.range ?? 'all');
  const rows = await prisma.learningActivity.findMany({
    where: {
      userId,
      ...(opts.courseId ? { courseId: opts.courseId } : {}),
      ...(opts.topicId ? { topicId: opts.topicId } : {}),
      ...(createdAtGte ? { createdAt: { gte: createdAtGte } } : {}),
    },
    select: { activityType: true, durationSeconds: true, source: true },
  });

  const byType = new Map<string, { totalSeconds: number; count: number }>();
  let totalSeconds = 0;
  let inAppSeconds = 0;
  let externalOpens = 0;

  for (const r of rows) {
    const entry = byType.get(r.activityType) ?? { totalSeconds: 0, count: 0 };
    entry.totalSeconds += r.durationSeconds;
    entry.count += 1;
    byType.set(r.activityType, entry);
    totalSeconds += r.durationSeconds;
    if (r.source === 'in_app') inAppSeconds += r.durationSeconds;
    if (r.source === 'external') externalOpens += 1;
  }

  return {
    byType: [...byType.entries()].map(([activityType, v]) => ({ activityType: activityType as ActivityType, ...v })),
    totalSeconds,
    inAppSeconds,
    externalOpens,
  };
}
