/**
 * Course accent colours (the Classic COURSE_THEME), as configuration. A course's colour is chosen from this palette; the UI never names a course.
 *
 *  - `PREFERRED` keeps the courses that exist today in the colours students already know from Classic (DSA orange, OOP amber, SPL green, OS blue,
 *    CA rose, DBMS indigo). It is data: editing or emptying it changes colours only, never behaviour.
 *  - Any other course (a future one) gets a stable colour from the same palette, derived from its code, so it looks consistent on every screen
 *    and needs no frontend change.
 * Every class is written out in full so Tailwind can see it (a class assembled at runtime would not be generated).
 */
export interface CourseTheme {
  key: string;
  /** small accent text (course code on a card) */
  text: string;
  /** stronger accent text (the "x / y Topics" figure) */
  textStrong: string;
  /** progress bar fill */
  bar: string;
  /** tinted panel behind the progress block */
  tint: string;
  /** left border accent of a header card */
  borderL: string;
  /** top border accent of a result card */
  borderT: string;
  /** the active course tab */
  pill: string;
  /** a soft button in the course colour */
  soft: string;
}

const T = (key: string, p: Omit<CourseTheme, 'key'>): CourseTheme => ({ key, ...p });
const PALETTE: CourseTheme[] = [
  T('brand', { text: 'text-brand-600', textStrong: 'text-brand-700', bar: 'bg-brand-400', tint: 'bg-brand-50/50 border-brand-100', borderL: 'border-l-brand-500', borderT: 'border-t-red-500', pill: 'bg-brand-600', soft: 'bg-brand-50 hover:bg-brand-100 text-brand-800 border-brand-200' }),
  T('amber', { text: 'text-amber-700', textStrong: 'text-amber-700', bar: 'bg-amber-500', tint: 'bg-amber-50/50 border-amber-100', borderL: 'border-l-amber-500', borderT: 'border-t-amber-500', pill: 'bg-amber-600', soft: 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200' }),
  T('emerald', { text: 'text-emerald-700', textStrong: 'text-emerald-700', bar: 'bg-emerald-500', tint: 'bg-emerald-50/50 border-emerald-100', borderL: 'border-l-emerald-500', borderT: 'border-t-emerald-500', pill: 'bg-emerald-600', soft: 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200' }),
  T('sky', { text: 'text-sky-700', textStrong: 'text-sky-700', bar: 'bg-sky-500', tint: 'bg-sky-50/50 border-sky-100', borderL: 'border-l-sky-500', borderT: 'border-t-sky-500', pill: 'bg-sky-600', soft: 'bg-sky-50 hover:bg-sky-100 text-sky-800 border-sky-200' }),
  T('rose', { text: 'text-rose-700', textStrong: 'text-rose-700', bar: 'bg-rose-500', tint: 'bg-rose-50/50 border-rose-100', borderL: 'border-l-rose-500', borderT: 'border-t-rose-500', pill: 'bg-rose-600', soft: 'bg-rose-50 hover:bg-rose-100 text-rose-800 border-rose-200' }),
  T('indigo', { text: 'text-indigo-700', textStrong: 'text-indigo-700', bar: 'bg-indigo-500', tint: 'bg-indigo-50/50 border-indigo-100', borderL: 'border-l-indigo-500', borderT: 'border-t-indigo-500', pill: 'bg-indigo-600', soft: 'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border-indigo-200' }),
];
const PREFERRED: Record<string, string> = { DSA: 'brand', OOP: 'amber', SPL: 'emerald', OS: 'sky', CA: 'rose', DBMS: 'indigo' };

export function courseTheme(code?: string): CourseTheme {
  const c = (code || '').toUpperCase();
  const preferred = PALETTE.find((t) => t.key === PREFERRED[c]);
  if (preferred) return preferred;
  if (!c) return PALETTE[0];
  let h = 0; for (let i = 0; i < c.length; i++) h = (h * 31 + c.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
