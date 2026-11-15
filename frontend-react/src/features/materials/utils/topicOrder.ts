/**
 * The order of the topic cards on the Materials screen (the Classic rule): the backend returns the topics sorted by name; when the student has an active
 * adaptive learning path, the topics follow THAT order (weakest / next-up first), and any topic that is not in the path comes after, in the order the
 * backend gave. With no path (a student who has not taken the diagnostic) the backend order is kept. Topics are matched by id, never by name, and the
 * input is not changed. Course-neutral: the order comes from the student's own path, nothing is named here.
 */
export function orderTopicsByPath<T extends { topicId: string }>(topics: T[], path: { items?: { topicId: string }[] } | null | undefined): T[] {
  const order = (path?.items ?? []).map((i) => i.topicId);
  if (order.length === 0) return topics;
  const rank = (id: string) => { const i = order.indexOf(id); return i === -1 ? Number.MAX_SAFE_INTEGER : i; };
  return topics.map((t, i) => ({ t, i })).sort((a, b) => rank(a.t.topicId) - rank(b.t.topicId) || a.i - b.i).map((x) => x.t);   // stable
}
