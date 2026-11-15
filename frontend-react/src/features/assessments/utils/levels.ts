import type { Difficulty } from '@/types/api';

export const ORDER: Difficulty[] = ['EASY', 'MEDIUM', 'HARD'];
export const nameOf = (d: string) => d.charAt(0) + d.slice(1).toLowerCase();
// AA-safe level buttons (white text needs the -700 shades)
export const LEVEL_BTN: Record<Difficulty, string> = { EASY: 'bg-emerald-700 hover:bg-emerald-800', MEDIUM: 'bg-amber-700 hover:bg-amber-800', HARD: 'bg-red-700 hover:bg-red-800' };
