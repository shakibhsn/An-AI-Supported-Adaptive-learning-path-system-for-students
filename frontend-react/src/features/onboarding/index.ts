/** Public API of the onboarding feature: other features import from here, never from files inside the folder. */
export { useOnboardingState, onboardingSkipped, skipOnboardingForSession } from './hooks/useOnboardingState';
export { default as PathList } from './components/PathList';
export { default as InitialPathCard } from './components/InitialPathCard';
