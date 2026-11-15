/**
 * "The student has just signed in" flag (one browser tab, sessionStorage). The login page sets it; the dashboard reads and clears it once, to decide
 * whether a brand-new student is sent to first-time setup. Storage can be unavailable (private mode): both functions then do nothing.
 */
const KEY = 'learnsight_just_signed_in';

export function markJustSignedIn(): void {
  try { sessionStorage.setItem(KEY, '1'); } catch { /* the onboarding redirect is skipped */ }
}

/** Returns true once after a sign-in, then false. */
export function consumeJustSignedIn(): boolean {
  try { const v = sessionStorage.getItem(KEY) === '1'; sessionStorage.removeItem(KEY); return v; } catch { return false; }
}

/**
 * "The session ended on its own" notice (an expired or invalid token, as opposed to the student pressing Logout). The auth provider sets it when it
 * clears the session; the login page reads and clears it once and shows "Your session has expired". sessionStorage, one tab.
 */
const EXPIRED_KEY = 'learnsight_session_expired';
export function markSessionExpired(): void {
  try { sessionStorage.setItem(EXPIRED_KEY, '1'); } catch { /* the notice is skipped */ }
}
/** Returns true once after a session ended by itself, then false. */
export function consumeSessionExpired(): boolean {
  try { const v = sessionStorage.getItem(EXPIRED_KEY) === '1'; sessionStorage.removeItem(EXPIRED_KEY); return v; } catch { return false; }
}
