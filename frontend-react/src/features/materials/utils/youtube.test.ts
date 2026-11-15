import { describe, expect, it } from 'vitest';
import { parseYouTubeEmbedTarget, youTubeErrorMessage } from '@/features/materials/utils/youtube';

describe('YouTube embed targets (same rules as Phase 1)', () => {
  it('playlists win over video ids and need a list parameter', () => {
    expect(parseYouTubeEmbedTarget('https://www.youtube.com/playlist?list=PL123')).toEqual({ type: 'playlist', id: 'PL123' });
    expect(parseYouTubeEmbedTarget('https://www.youtube.com/watch?v=abc&list=PL9')).toEqual({ type: 'playlist', id: 'PL9' });
  });
  it('videos from watch and short links', () => {
    expect(parseYouTubeEmbedTarget('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({ type: 'video', id: 'dQw4w9WgXcQ' });
    expect(parseYouTubeEmbedTarget('https://youtu.be/dQw4w9WgXcQ')).toEqual({ type: 'video', id: 'dQw4w9WgXcQ' });
    expect(parseYouTubeEmbedTarget('https://m.youtube.com/watch?v=xyz')).toEqual({ type: 'video', id: 'xyz' });
  });
  it('anything else is not embeddable (the original link stays the only way)', () => {
    expect(parseYouTubeEmbedTarget('https://www.youtube.com/@channel')).toBeNull();
    expect(parseYouTubeEmbedTarget('https://youtu.be/')).toBeNull();
    expect(parseYouTubeEmbedTarget('https://example.edu/video?v=abc')).toBeNull();
    expect(parseYouTubeEmbedTarget('not a url')).toBeNull();
  });
  it('explains player errors', () => {
    expect(youTubeErrorMessage(100)).toMatch(/removed or made private/);
    expect(youTubeErrorMessage(101)).toMatch(/does not allow/);
    expect(youTubeErrorMessage(150)).toMatch(/does not allow/);
    expect(youTubeErrorMessage(5)).toMatch(/not available to embed/);
    expect(youTubeErrorMessage(undefined)).toMatch(/not available to embed/);
  });
});
