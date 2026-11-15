// Small display helpers. They reproduce the Phase 1 behaviour exactly (greetingFor, firstNameOf, initialsOf, fmtMinutes).

/** The backend's mastery bands (mastery.service MASTERY_THRESHOLDS: 80 / 60 / 40), for a value the server did not label itself (an average). */
export function masteryStatusOf(score: number): 'Mastered' | 'Developing' | 'Needs Improvement' | 'Weak/Critical' {
  return score >= 80 ? 'Mastered' : score >= 60 ? 'Developing' : score >= 40 ? 'Needs Improvement' : 'Weak/Critical';
}

export function greetingFor(date: Date): string {
  const h = date.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export function firstNameOf(fullName: string | null | undefined): string {
  return (fullName || '').trim().split(/\s+/)[0] || 'there';
}

export function initialsOf(fullName: string | null | undefined): string {
  const parts = (fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '—';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function fmtMinutes(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** mm:ss clock of the embedded player's Active Learning Time. */
export function fmtClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** "Topics Completed" label, from the server's own numbers (the same rule as Phase 1: x / N Topics). */
export function topicsLabel(completed: number | null | undefined, total: number | null | undefined): string {
  return `${completed || 0} / ${total || 0} Topics`;
}

export function topicsPercent(completed: number | null | undefined, total: number | null | undefined): number {
  const t = total || 0;
  return t > 0 ? Math.min(100, Math.round(((completed || 0) / t) * 100)) : 0;
}
