import { describe, expect, it } from 'vitest';
import { safeHttpUrl } from './safeUrl';

describe('safeHttpUrl', () => {
  it('keeps ordinary http and https addresses', () => {
    expect(safeHttpUrl('https://www.youtube.com/watch?v=abc')).toBe('https://www.youtube.com/watch?v=abc');
    expect(safeHttpUrl('http://example.edu/notes')).toBe('http://example.edu/notes');
    expect(safeHttpUrl('  https://openlibrary.org/works/OL1W  ')).toBe('https://openlibrary.org/works/OL1W');
  });
  it('refuses every script-capable or non-web scheme', () => {
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)', 'file:///etc/passwd', 'blob:https://x/1', 'ftp://x/y']) expect(safeHttpUrl(bad), bad).toBeNull();
  });
  it('refuses relative, empty, non-string and oversized values', () => {
    for (const bad of ['', '   ', '/classic', '//evil.test/x', 'notaurl', null, undefined, 42, {}, 'https://x/' + 'a'.repeat(2100)]) expect(safeHttpUrl(bad as unknown)).toBeNull();
  });
});
