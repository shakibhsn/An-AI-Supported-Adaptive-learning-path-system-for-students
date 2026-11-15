import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * Screen-reader support for a single-page app: when the screen changes, the browser does not announce a new page, so this reads the new screen's heading
 * out in a polite live region (not visible) and puts it in the document title ("Progress — LearnSight", also what the browser history and a bookmark show).
 * Only the screen changes (the path), not a tab or a filter inside a screen.
 */
export default function RouteAnnouncer() {
  const { pathname } = useLocation();
  const [message, setMessage] = useState('');
  useEffect(() => {
    const t = setTimeout(() => {                                         // lazy screens render their heading a moment after the route changes
      const h = document.querySelector('main h1')?.textContent?.trim();
      if (!h) return;
      document.title = `${h} — LearnSight`; setMessage(h);
    }, 500);
    return () => clearTimeout(t);
  }, [pathname]);
  return <div className="sr-only" aria-live="polite" aria-atomic="true" data-testid="route-announcer">{message}</div>;
}
