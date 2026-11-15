import  { type AssessAnswer } from '@/features/assessments/components/AssessmentQuiz';

export type Answer = AssessAnswer;
// Draft answers of an attempt in progress (this tab only): the untimed assessment saves nothing on the server until it is submitted, so a refresh
// used to lose them. Cleared when the attempt is submitted and at logout.
export const DRAFT = (attemptId: string) => `learnsight_assess_${attemptId}`;
export const loadDraft = (id: string): Record<string, Answer> => { try { return JSON.parse(sessionStorage.getItem(DRAFT(id)) || '{}'); } catch { return {}; } };
export const saveDraft = (id: string, a: Record<string, Answer>) => { try { sessionStorage.setItem(DRAFT(id), JSON.stringify(a)); } catch { /* not kept */ } };
export const dropDraft = (id: string) => { try { sessionStorage.removeItem(DRAFT(id)); } catch { /* ignore */ } };
