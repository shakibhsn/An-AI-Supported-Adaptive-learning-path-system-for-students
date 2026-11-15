
export const ACTIVITY_LABEL: Record<string, string> = { MATERIAL_VIEW: 'Video / Playlist', PRACTICE: 'Practice', QUIZ: 'Assessment', READING: 'Reading', AI_INTERACTION: 'AI Interaction' };

export function dayLabelFor(dateStr: string, now = new Date()): string {
  const d = new Date(dateStr);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const diff = Math.round((startOf(now).getTime() - startOf(d).getTime()) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
}
