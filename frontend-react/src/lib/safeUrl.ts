/**
 * Links and image addresses that come from data (a learning material, an Open Library book) are untrusted. A `javascript:` or `data:` address in an
 * `href` would run script in this app's origin when clicked, so only absolute http(s) addresses are ever linked. Anything else returns null and the
 * caller shows the title as plain text. Relative addresses are refused too: a stored link is always an outside resource.
 */
export function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (!s || s.length > 2048) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch { return null; }
}
