/**
 * Single source of "now" for every exam-timing decision (deadlines, grace, hidden-tab rule, sweeper).
 * Always the SERVER clock in production. Tests may install a fake clock to move time without sleeping.
 */
let override: (() => number) | null = null;

export function nowMs(): number {
  return override ? override() : Date.now();
}

export function now(): Date {
  return new Date(nowMs());
}

/** Test hook only. Pass null to restore the real clock. */
export function setClockForTests(fn: (() => number) | null): void {
  override = fn;
}
