/**
 * Embedded YouTube playback helpers (port of the Phase 1 parseYouTubeEmbedTarget / loadApi). Only the EXISTING curated playlist and video URLs stored
 * with a learning material are embedded; nothing is searched or invented, and the original link always stays as the fallback.
 */
export interface EmbedTarget { type: 'playlist' | 'video'; id: string }

export function parseYouTubeEmbedTarget(url: string): EmbedTarget | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    if (host !== 'youtube.com' && host !== 'youtu.be' && host !== 'm.youtube.com') return null;
    const list = u.searchParams.get('list');
    if (list) return { type: 'playlist', id: list };
    if (host === 'youtu.be') { const id = u.pathname.slice(1); return id ? { type: 'video', id } : null; }
    const v = u.searchParams.get('v');
    return v ? { type: 'video', id: v } : null;
  } catch { return null; }
}

/** Reason shown next to the "Open on YouTube" fallback, by YouTube IFrame API error code. */
export function youTubeErrorMessage(code: number | undefined): string {
  if (code === 100) return 'This video is unavailable (it may have been removed or made private).';
  if (code === 101 || code === 150) return 'The owner of this video does not allow it to be played outside YouTube.';
  return 'This video/playlist is not available to embed here.';
}

interface YTPlayerLike { destroy(): void }
export interface YTNamespace {
  Player: new (el: string | HTMLElement, opts: Record<string, unknown>) => YTPlayerLike;
  PlayerState: { PLAYING: number };
}
declare global { interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void } }

let apiPromise: Promise<void> | null = null;
export function loadYouTubeApi(timeoutMs = 10000): Promise<void> {
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (apiPromise) return apiPromise;
  apiPromise = new Promise<void>((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    const timer = setTimeout(() => { apiPromise = null; reject(new Error('Timed out loading the YouTube player API')); }, timeoutMs);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timer); prev?.(); resolve(); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { clearTimeout(timer); apiPromise = null; reject(new Error('Failed to load the YouTube player API')); };
    document.head.appendChild(s);
  });
  return apiPromise;
}
