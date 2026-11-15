import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from '@/app/App';
import { installStudyGuard } from '@/services/studyguard/activityTracker';
import '@/styles/index.css';
import { preloadAnimatedNumber } from '@/components/shared/AnimatedNumber';

installStudyGuard();       // StudyGuard: pause the study clock while the tab is hidden, flush on page unload

// fetch the (decorative) count-up chunk once the browser is idle, so it is ready by the time the dashboard numbers arrive
const idle = (cb: () => void) => ('requestIdleCallback' in window ? (window as Window & { requestIdleCallback: (f: () => void) => number }).requestIdleCallback(cb) : setTimeout(cb, 1500));
idle(preloadAnimatedNumber);

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
