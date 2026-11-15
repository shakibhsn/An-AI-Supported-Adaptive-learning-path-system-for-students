import { BrowserRouter } from 'react-router-dom';
import AppProviders from '@/app/providers';
import AppRoutes from '@/app/router';
import ErrorBoundary from '@/components/feedback/ErrorBoundary';

/** Composition root: router, app-wide providers, a last-resort Error Boundary, and the route table (`app/router.tsx`). */
export default function App() {
  return (
    <BrowserRouter>
      <ErrorBoundary scope="app">
        <AppProviders><AppRoutes /></AppProviders>
      </ErrorBoundary>
    </BrowserRouter>
  );
}
