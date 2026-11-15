import { levelName } from '@/features/admin/shared/devUi';

export const LEVELS: [string, string][] = [['EASY', 'Easy'], ['MEDIUM', 'Medium'], ['HARD', 'Hard']];
export const DURATIONS: [string, string][] = [['1', '1 hour'], ['3', '3 hours'], ['6', '6 hours'], ['24', '1 day'], ['72', '3 days'], ['168', '7 days'], ['336', '14 days'], ['720', '30 days (maximum)']];
export const STATE_TONE: Record<string, string> = { NOT_STARTED: 'slate', TESTING: 'amber', GRADING: 'amber', COMPLETED: 'green', EXPIRED: 'slate', REVOKED: 'red' };
export const STATE_LABEL: Record<string, string> = { NOT_STARTED: 'Not started', TESTING: 'Testing now', GRADING: 'Grading', COMPLETED: 'Completed', EXPIRED: 'Expired', REVOKED: 'Revoked' };
export const lbl = (o: { scopeType: string; topicName?: string | null; difficulty?: string | null }) => (o.scopeType === 'COURSE_EXAM' ? 'Course Final Exam' : o.scopeType === 'TOPIC_FINAL' ? `Final Test - ${o.topicName || 'topic'}` : `${levelName(o.difficulty)} - ${o.topicName || 'topic'}`);
export const idLine = (st: { studentId?: string | null }) => (st.studentId ? `Student ID ${st.studentId}` : 'No Student ID on record');
