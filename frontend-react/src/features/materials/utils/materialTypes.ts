import type { Material, MaterialType } from '@/types/api';

export const TYPE_META: Record<string, { label: string; variant: 'brand' | 'danger' | 'success' | 'warning' | 'neutral' }> = {
  VIDEO: { label: 'Video', variant: 'danger' }, PLAYLIST: { label: 'Playlist', variant: 'brand' }, ARTICLE: { label: 'Article', variant: 'brand' },
  PRACTICE: { label: 'Practice', variant: 'success' }, DOCUMENT: { label: 'Docs', variant: 'warning' }, OTHER: { label: 'Resource', variant: 'neutral' },
};
export const GROUPS: { title: string; types: MaterialType[] }[] = [
  { title: 'Videos', types: ['VIDEO', 'PLAYLIST'] }, { title: 'Reading', types: ['ARTICLE', 'DOCUMENT'] }, { title: 'Practice resources', types: ['PRACTICE'] }, { title: 'Other resources', types: ['OTHER'] },
];
export const LANGUAGES: [string, string][] = [['ALL', 'All'], ['BN', 'Bangla'], ['HI', 'Hindi'], ['EN', 'English']];
export const LANGUAGE_NAME: Record<string, string> = { BN: 'Bangla', HI: 'Hindi', EN: 'English' };
export const isVideoType = (m: Material) => m.type === 'VIDEO' || m.type === 'PLAYLIST';
