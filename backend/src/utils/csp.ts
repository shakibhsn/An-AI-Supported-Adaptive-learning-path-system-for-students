/**
 * Content-Security-Policy for the React app shell (index.html), served by this backend in single-origin mode.
 *
 * What the app really loads (checked against the built shell and the source): its own hashed JS/CSS, Inter / JetBrains Mono from Google Fonts,
 * the YouTube IFrame player (script + iframe + thumbnails), book covers / thumbnails over https, and its own /api. Nothing is evaluated from strings
 * (no inline script, no eval), so script-src stays 'self' + YouTube. Styles allow 'unsafe-inline' because the UI library sets inline style attributes.
 * Everything not listed is refused. Operators can add hosts without a code change:
 *   CSP_EXTRA_CONNECT, CSP_EXTRA_IMG, CSP_EXTRA_FRAME (space separated origins), and CSP_REPORT_ONLY=true to observe instead of block, CSP=off to disable.
 * The classic page is NOT given this policy (it needs inline script and the Tailwind CDN).
 */
const list = (v: string | undefined) => (v || '').split(/\s+/).filter((x) => /^https?:\/\/[^\s;,'"]+$/.test(x));

export function reactShellCsp(env: Record<string, string | undefined> = process.env): string | null {
  if ((env.CSP || '').toLowerCase() === 'off') return null;
  const d: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", 'https://www.youtube.com'],
    'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
    'img-src': ["'self'", 'data:', 'blob:', 'https:'],
    'media-src': ["'self'", 'blob:', 'https:'],
    'connect-src': ["'self'", ...list(env.CSP_EXTRA_CONNECT)],
    'frame-src': ['https://www.youtube.com', 'https://www.youtube-nocookie.com', ...list(env.CSP_EXTRA_FRAME)],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  d['img-src'].push(...list(env.CSP_EXTRA_IMG));
  return Object.entries(d).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
}
