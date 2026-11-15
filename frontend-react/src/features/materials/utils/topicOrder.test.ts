import { describe, expect, it } from 'vitest';
import { orderTopicsByPath } from './topicOrder';

const T = (id: string) => ({ topicId: id, topicName: id.toUpperCase() });
const ids = (xs: { topicId: string }[]) => xs.map((x) => x.topicId).join(',');

describe('orderTopicsByPath', () => {
  const alpha = [T('ll'), T('queue'), T('stack')];            // the backend sorts by name
  it('follows the active learning path', () => {
    expect(ids(orderTopicsByPath(alpha, { items: [{ topicId: 'queue' }, { topicId: 'stack' }, { topicId: 'll' }] }))).toBe('queue,stack,ll');
  });
  it('puts topics that are not in the path last, in the backend order', () => {
    expect(ids(orderTopicsByPath([T('a'), T('b'), T('c'), T('d')], { items: [{ topicId: 'c' }] }))).toBe('c,a,b,d');
  });
  it('keeps the backend order when there is no path', () => {
    expect(orderTopicsByPath(alpha, null)).toBe(alpha);
    expect(orderTopicsByPath(alpha, { items: [] })).toBe(alpha);
    expect(orderTopicsByPath(alpha, undefined)).toBe(alpha);
  });
  it('ignores path entries for topics that are not shown, and does not change its input', () => {
    const copy = [...alpha];
    expect(ids(orderTopicsByPath(alpha, { items: [{ topicId: 'gone' }, { topicId: 'stack' }] }))).toBe('stack,ll,queue');
    expect(alpha).toEqual(copy);
  });
  it('works for any course (nothing is named): an empty topic list stays empty', () => {
    expect(orderTopicsByPath([], { items: [{ topicId: 'x' }] })).toEqual([]);
  });
});
