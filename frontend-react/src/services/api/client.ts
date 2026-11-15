/**
 * The ONE place that talks to the existing LearnSight backend. Same contract as Phase 1's apiFetch: JWT in the Authorization header, the token under the
 * same localStorage key, errors surfaced as the backend's own message. Keys and secrets never live in the browser.
 */
export const TOKEN_KEY = 'adaptive_learning_path_token';
export const API_BASE: string = (import.meta.env.VITE_API_BASE as string | undefined) || '/api';

export const UNAUTHORIZED_EVENT = 'learnsight:unauthorized';

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

export function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function setToken(token: string): void {
  try { localStorage.setItem(TOKEN_KEY, token); } catch { /* private mode: the session simply will not persist */ }
}
export function clearToken(): void {
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
}

/** `sessionAware: false` is for endpoints whose own 401 means something else (a wrong current password), so they must not end the session. */
export interface ApiOptions { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: unknown; auth?: boolean; signal?: AbortSignal; keepalive?: boolean; sessionAware?: boolean }
type Options = ApiOptions;
/** Options of apiFetchRaw (it never throws on an HTTP error status). */
export interface RawOptions { method?: 'GET' | 'POST' | 'PUT'; body?: unknown; keepalive?: boolean; signal?: AbortSignal }

/**
 * Reads a response body. A body whose READ fails (the request was cancelled mid-body by a reload / navigation, or the connection dropped) is reported as
 * `interrupted`, so it is never mistaken for an empty payload: components would otherwise receive `{}` where they expect their data and crash on it.
 * An empty or non-JSON body still reads as `{}`, exactly as before.
 */
async function readBody(res: Response): Promise<{ data: unknown; interrupted: boolean }> {
  let text: string;
  try { text = await res.text(); } catch { return { data: {}, interrupted: true }; }
  if (!text) return { data: {}, interrupted: false };
  try { return { data: JSON.parse(text), interrupted: false }; } catch { return { data: {}, interrupted: false }; }
}

/** How long a request may take before it is given up: 45 s, 90 s for the AI endpoints (a model can be slow). A keepalive request (sent while the page unloads) has no timer. */
const timeoutFor = (path: string) => (path.startsWith('/ai/') ? 90_000 : 45_000);
/** Combines the caller's own AbortSignal with a timeout. `timedOut()` tells a timeout apart from a caller's cancellation (which keeps behaving exactly as before). */
function withTimeout(caller: AbortSignal | undefined, ms: number) {
  const ctl = new AbortController(); let fired = false;
  const timer = setTimeout(() => { fired = true; ctl.abort(); }, ms);
  const onAbort = () => ctl.abort();
  if (caller) { if (caller.aborted) ctl.abort(); else caller.addEventListener('abort', onAbort, { once: true }); }
  return { signal: ctl.signal, timedOut: () => fired, done: () => { clearTimeout(timer); caller?.removeEventListener('abort', onAbort); } };
}
const TIMEOUT_MESSAGE = 'The request took too long. Please check your connection and try again.';

export async function apiFetch<T = unknown>(path: string, options: Options = {}): Promise<T> {
  const { method = 'GET', body, auth = true, signal, keepalive, sessionAware = true } = options;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (/ngrok/i.test(window.location.hostname)) headers['ngrok-skip-browser-warning'] = '1';   // lets calls through ngrok's free-plan interstitial
  if (auth) {
    const token = getToken();
    if (!token) throw new ApiError('Not logged in.', 401);
    headers.Authorization = `Bearer ${token}`;
  }
  const t = keepalive ? null : withTimeout(signal, timeoutFor(path));
  let res: Response; let read: { data: unknown; interrupted: boolean };
  try {
    res = await fetch(`${API_BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: t ? t.signal : signal, keepalive });
    read = await readBody(res);
  } catch (e) { if (t?.timedOut()) throw new ApiError(TIMEOUT_MESSAGE, 0); throw e; } finally { t?.done(); }
  if (t?.timedOut() && read.interrupted) throw new ApiError(TIMEOUT_MESSAGE, 0);
  const data = read.data as { error?: string };
  if (res.ok && read.interrupted) throw new ApiError('The response was interrupted. Please try again.', 0);
  if (!res.ok) {
    if (res.status === 401 && auth && sessionAware) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));    // an expired session returns to the login page
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

/** Like apiFetch but never throws on an HTTP error status: returns the status and the parsed body, so a caller can use a body that comes with an error status (the Adaptive Learning card does). */
// A network failure (offline, connection reset) still throws (a TypeError from fetch), so a caller can tell "no answer" from "an error answer" and retry.
export async function apiFetchRaw<T = unknown>(path: string, options: RawOptions = {}): Promise<{ ok: boolean; status: number; data: T }> {
  const token = getToken();
  if (!token) throw new ApiError('Not logged in.', 401);
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  if (/ngrok/i.test(window.location.hostname)) headers['ngrok-skip-browser-warning'] = '1';
  const t = options.keepalive ? null : withTimeout(options.signal, timeoutFor(path));
  let res: Response; let read: { data: unknown; interrupted: boolean };
  try {
    res = await fetch(`${API_BASE}${path}`, { method: options.method ?? 'GET', headers, body: options.body === undefined ? undefined : JSON.stringify(options.body), keepalive: !!options.keepalive, signal: t?.signal });
    read = await readBody(res);
  } catch (e) { if (t?.timedOut()) throw new ApiError(TIMEOUT_MESSAGE, 0); throw e; } finally { t?.done(); }
  if (t?.timedOut() && read.interrupted) throw new ApiError(TIMEOUT_MESSAGE, 0);
  if (res.ok && read.interrupted) throw new ApiError('The response was interrupted. Please try again.', 0);
  const data = read.data as T;
  if (res.status === 401) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  return { ok: res.ok, status: res.status, data };
}
