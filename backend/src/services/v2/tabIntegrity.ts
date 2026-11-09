/**
 * Tab-switch integrity for exam attempts. Uses the SAME pure rules as the per-topic exam (assessmentTiming.service: onTabHidden, onWarningChoice,
 * savesBlockedByWarning), so behaviour is identical: the first time the student leaves the tab a confirmation dialog is shown on return; leaving
 * a second time submits at once; answering "submit" in the dialog submits. The decision depends only on stored state (no timers), events are
 * de-duplicated by id, and a refresh cannot reset it.
 * The table is a parameter so the official attempt and the testing attempt share the logic without this module naming either as a policy.
 */
import { Clock, SqlClient, fail, iso, systemClock } from './sql';
import { normalizeWarningState, onTabHidden, onWarningChoice, savesBlockedByWarning, WarningState } from '../assessmentTiming.service';

export interface AttemptKindSpec { table: string; ownerColumn: string }
export interface TabView { tabSwitchCount: number; warningState: WarningState; confirmationRequired: boolean }
export interface TabOutcome { submitted: boolean; tab: TabView; duplicate?: boolean }
export type SubmitFn = (tx: SqlClient, attemptRow: any, reason: string) => Promise<void>;

const cols = (k: AttemptKindSpec) => `id, "${k.ownerColumn}" AS "userId", status, "tabSwitchCount", "warningState", "warningShownAt", "eventIds", "savedAnswers", "servedQuestions"`;
export const tabView = (a: { tabSwitchCount: number; warningState: unknown; warningShownAt?: unknown }): TabView => {
  const ws = normalizeWarningState(a.warningState);
  return { tabSwitchCount: a.tabSwitchCount, warningState: ws, confirmationRequired: ws === 'PENDING' && !!a.warningShownAt };
};
export const savesBlocked = (a: { warningState: unknown; warningShownAt?: unknown }): boolean => savesBlockedByWarning(normalizeWarningState(a.warningState), a.warningShownAt ? new Date(String(a.warningShownAt)) : null);

export async function recordVisibility(db: SqlClient, k: AttemptKindSpec, userId: string, attemptId: string, state: unknown, eventId: unknown, submit: SubmitFn, clock: Clock = systemClock): Promise<TabOutcome> {
  if (state !== 'hidden' && state !== 'visible') fail('INVALID_BODY', "state must be 'hidden' or 'visible'.");
  if (typeof eventId !== 'string' || eventId.length < 8 || eventId.length > 80) fail('INVALID_BODY', 'eventId must be a unique id of 8-80 characters.');
  return db.transaction(async (tx) => {
    const a = (await tx.query<any>(`SELECT ${cols(k)} FROM "${k.table}" WHERE id=$1 FOR UPDATE`, [attemptId]))[0];
    if (!a || a.userId !== userId) fail('NOT_FOUND', 'Attempt not found.', 404);
    if (a.status !== 'in_progress') fail('ATTEMPT_CLOSED', 'This exam has already ended.', 409);
    const ids: string[] = Array.isArray(a.eventIds) ? a.eventIds : [];
    if (ids.includes(eventId)) return { submitted: false, tab: tabView(a), duplicate: true };
    const nextIds = JSON.stringify([...ids.slice(-199), eventId]);
    if (state === 'visible') {
      const pending = normalizeWarningState(a.warningState) === 'PENDING' && !a.warningShownAt;
      const u = (await tx.query<any>(`UPDATE "${k.table}" SET "eventIds"=$2::jsonb, "warningShownAt"=CASE WHEN $3 THEN $4::timestamp ELSE "warningShownAt" END WHERE id=$1 RETURNING "tabSwitchCount","warningState","warningShownAt"`, [attemptId, nextIds, pending, iso(clock())]))[0];
      return { submitted: false, tab: tabView(u) };
    }
    const next = onTabHidden({ count: a.tabSwitchCount, warningState: normalizeWarningState(a.warningState) });
    const u = (await tx.query<any>(`UPDATE "${k.table}" SET "eventIds"=$2::jsonb, "tabSwitchCount"=$3, "warningState"=$4 WHERE id=$1 RETURNING "tabSwitchCount","warningState","warningShownAt"`, [attemptId, nextIds, next.count, next.warningState]))[0];
    if (next.action === 'SUBMIT') { await submit(tx, a, 'tab_switch'); return { submitted: true, tab: tabView(u) }; }
    return { submitted: false, tab: tabView(u) };
  });
}

export async function answerWarning(db: SqlClient, k: AttemptKindSpec, userId: string, attemptId: string, choice: unknown, submit: SubmitFn, clock: Clock = systemClock): Promise<TabOutcome> {
  return db.transaction(async (tx) => {
    const a = (await tx.query<any>(`SELECT ${cols(k)} FROM "${k.table}" WHERE id=$1 FOR UPDATE`, [attemptId]))[0];
    if (!a || a.userId !== userId) fail('NOT_FOUND', 'Attempt not found.', 404);
    if (a.status !== 'in_progress') fail('ATTEMPT_CLOSED', 'This exam has already ended.', 409);
    const out = onWarningChoice({ count: a.tabSwitchCount, warningState: normalizeWarningState(a.warningState) }, choice);
    if (!out.ok) fail(out.reason, out.reason === 'INVALID_CHOICE' ? "choice must be 'CONTINUE' or 'SUBMIT'." : 'There is no pending confirmation to answer.', out.reason === 'INVALID_CHOICE' ? 400 : 409);
    const u = (await tx.query<any>(`UPDATE "${k.table}" SET "warningState"=$2, "warningAnsweredAt"=$3::timestamp WHERE id=$1 RETURNING "tabSwitchCount","warningState","warningShownAt"`, [attemptId, out.warningState, iso(clock())]))[0];
    if (out.action === 'SUBMIT_DECLINED') { await submit(tx, a, 'tab_switch_declined'); return { submitted: true, tab: tabView(u) }; }
    return { submitted: false, tab: tabView(u) };
  });
}
