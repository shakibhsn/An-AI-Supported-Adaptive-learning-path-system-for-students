/**
 * Helpers for AI replies that were cut off by the token limit, and for
 * choosing a Bangla-sized token budget. Pure functions (unit tested).
 */

const BENGALI = /[ঀ-৿]/g;

/** True if the student wrote Bengali script or explicitly asked for Bangla/Bengali. */
export function wantsBangla(message: string): boolean {
  if (/\b(bangla|bengali)\b/i.test(message)) return true;
  const letters = message.replace(/[\s\d\p{P}\p{S}]/gu, '');
  if (letters.length === 0) return false;
  const bn = (message.match(BENGALI) || []).length;
  return bn / letters.length >= 0.3;
}

const SENTENCE_END = /[.!?।](?:["')\]”’*_]*)(?=\s|$)/g; // . ! ? and the Bengali danda, plus closing quotes/brackets

/**
 * Cuts a truncated reply back to its last COMPLETE logical section:
 *  1. never leaves an unclosed code fence,
 *  2. prefers the last paragraph/list-block boundary if it keeps >= 40% of the text,
 *  3. otherwise the last sentence end,
 *  4. otherwise returns the text unchanged (nothing safe to cut at).
 * Returns the kept text and whether anything was removed.
 */
export function trimToCompleteSection(text: string): { text: string; trimmed: boolean } {
  let body = text.trimEnd();

  const fences = body.match(/```/g)?.length ?? 0;
  if (fences % 2 === 1) body = body.slice(0, body.lastIndexOf('```')).trimEnd();

  const paragraphCut = body.lastIndexOf('\n\n');
  if (paragraphCut > body.length * 0.4) {
    const kept = body.slice(0, paragraphCut).trimEnd();
    if (kept.length > 0) return { text: kept, trimmed: kept.length < text.trimEnd().length };
  }

  let lastEnd = -1;
  for (const m of body.matchAll(SENTENCE_END)) lastEnd = (m.index ?? 0) + m[0].length;
  if (lastEnd > 0 && lastEnd >= body.length * 0.2) {
    const kept = body.slice(0, lastEnd).trimEnd();
    return { text: kept, trimmed: kept.length < text.trimEnd().length };
  }
  return { text: body, trimmed: body.length < text.trimEnd().length };
}
