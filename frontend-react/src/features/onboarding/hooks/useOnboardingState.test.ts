import { beforeEach, describe, expect, it } from 'vitest';
import { clearDraft, clearOnboardingSkip, onboardingSkipped, readDraft, skipOnboardingForSession, writeDraft } from '@/features/onboarding/hooks/useOnboardingState';

beforeEach(() => { sessionStorage.clear(); });

describe('onboarding draft (unsaved choices kept in this tab)', () => {
  it('round-trips a valid draft per student', () => {
    writeDraft('u1', { step: 2, courseId: 'c1', mode: 'specific', topicIds: ['t1', 't2'] });
    expect(readDraft('u1')).toEqual({ step: 2, courseId: 'c1', mode: 'specific', topicIds: ['t1', 't2'] });
    expect(readDraft('u2')).toBeNull();                       // another student on the same tab never sees it
  });
  it('ignores a corrupt or hand-edited draft instead of trusting it', () => {
    sessionStorage.setItem('learnsight_onboarding_draft_u1', '{"step":9,"courseId":5,"mode":"diagnostic","topicIds":"x"}');
    expect(readDraft('u1')).toBeNull();
    sessionStorage.setItem('learnsight_onboarding_draft_u1', 'not json');
    expect(readDraft('u1')).toBeNull();
  });
  it('clears a draft', () => {
    writeDraft('u1', { step: 0, courseId: null, mode: 'specific', topicIds: [] });
    clearDraft('u1');
    expect(readDraft('u1')).toBeNull();
  });
});

describe('"Skip for now"', () => {
  it('is remembered for the student who pressed it, not for the next student on the same tab', () => {
    skipOnboardingForSession('u1');
    expect(onboardingSkipped('u1')).toBe(true);
    expect(onboardingSkipped('u2')).toBe(false);
  });
  it('can be cleared once onboarding is saved', () => {
    skipOnboardingForSession('u1'); clearOnboardingSkip('u1');
    expect(onboardingSkipped('u1')).toBe(false);
  });
});
