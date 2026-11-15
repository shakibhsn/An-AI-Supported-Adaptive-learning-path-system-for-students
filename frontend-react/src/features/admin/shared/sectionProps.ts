import type { CourseExamState } from '@/features/admin/types';
import type { TopicRow } from '@/types/api';

export interface SectionProps { code: string; topics: TopicRow[]; state: CourseExamState | null; go: (section: string) => void }
export const topicName = (topics: TopicRow[], id: string) => topics.find((t) => t.id === id)?.name || 'Topic';
