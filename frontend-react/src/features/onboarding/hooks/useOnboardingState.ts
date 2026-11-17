import { useApiData, type ApiData } from '@/hooks/useApiData';
import { onboardingApi } from '@/services/api/onboardingApi';
import type { OnboardingState } from '@/types/api';

/** The signed-in student's saved onboarding state (read from the server, so it survives refresh, logout and another device). */
export function useOnboardingState(): ApiData<OnboardingState> {
  return useApiData(() => onboardingApi.getState(), []);
}

/** "Skip for now" lasts for this browser tab only (sessionStorage) AND for the student who pressed it: the next student who signs in on the same tab is still sent to onboarding,
 *  and the same student is asked again next time, never trapped. Storage may be unavailable. */
const skipKey = (uid?: string) => `learnsight_onboarding_skipped_${uid ?? 'anon'}`;
export function skipOnboardingForSession(uid?: string): void { try { sessionStorage.setItem(skipKey(uid), '1'); } catch { /* the redirect simply happens again */ } }
export function onboardingSkipped(uid?: string): boolean { try { return sessionStorage.getItem(skipKey(uid)) === '1'; } catch { return false; } }
export function clearOnboardingSkip(uid?: string): void { try { sessionStorage.removeItem(skipKey(uid)); } catch { /* nothing to clear */ } }

/** The wizard keeps the student's unsaved choices in this tab, so a refresh in the middle does not lose them. */
export interface OnboardingDraft { step: 0 | 1 | 2; courseId: string | null; mode: 'specific' | 'not_sure' | 'basics' | 'whole_course'; topicIds: string[] }
const draftKey = (uid?: string) => `learnsight_onboarding_draft_${uid ?? 'anon'}`;
export function readDraft(uid?: string): OnboardingDraft | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(draftKey(uid)) || 'null');
    if (v && typeof v === 'object' && [0, 1, 2].includes(v.step) && (v.courseId === null || typeof v.courseId === 'string') && Array.isArray(v.topicIds) && ['specific', 'not_sure', 'basics', 'whole_course'].includes(v.mode)) return v as OnboardingDraft;
  } catch { /* no draft */ }
  return null;
}
export function writeDraft(uid: string | undefined, d: OnboardingDraft): void { try { sessionStorage.setItem(draftKey(uid), JSON.stringify(d)); } catch { /* not persisted */ } }
export function clearDraft(uid?: string): void { try { sessionStorage.removeItem(draftKey(uid)); } catch { /* nothing to clear */ } }
