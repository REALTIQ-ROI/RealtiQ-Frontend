import { useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';

const ScrollToTop = () => {
  const { pathname, search, hash, key, state } = useLocation();

  useLayoutEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => { window.history.scrollRestoration = previous; };
  }, []);

  useLayoutEffect(() => {
    let sectionId = hash.slice(1);
    try { sectionId = decodeURIComponent(sectionId); } catch { /* Treat malformed escapes as a literal ID. */ }

    if (!sectionId) {
      // Returning from Compare explicitly requests the prior results position.
      const requestedPosition = state && typeof state === 'object' ? state.restoreScrollY : undefined;
      const top = typeof requestedPosition === 'number' && Number.isFinite(requestedPosition)
        ? Math.max(0, requestedPosition) : 0;
      window.scrollTo({ top, left: 0, behavior: 'instant' });
      if (top === 0) {
        document.querySelectorAll<HTMLElement>('[data-page-scroll]').forEach((container) => {
          container.scrollTop = 0;
        });
      }
      return;
    }

    const scrollToSection = () => {
      const target = document.getElementById(sectionId) ?? document.getElementsByName(sectionId)[0];
      if (!target) return false;
      target.scrollIntoView({ block: 'start', behavior: 'instant' });
      return true;
    };
    if (scrollToSection()) return;

    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    // Protected routes and fetched page content can mount after navigation.
    const observer = new MutationObserver(() => {
      if (scrollToSection()) stopWaiting();
    });
    const stopWaiting = () => {
      observer.disconnect();
      window.clearTimeout(timeout);
      window.removeEventListener('wheel', stopWaiting);
      window.removeEventListener('touchstart', stopWaiting);
      window.removeEventListener('keydown', stopWaiting);
    };
    const timeout = window.setTimeout(stopWaiting, 30_000);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['id', 'name'] });
    window.addEventListener('wheel', stopWaiting, { passive: true });
    window.addEventListener('touchstart', stopWaiting, { passive: true });
    window.addEventListener('keydown', stopWaiting);
    return stopWaiting;
  }, [pathname, search, hash, key, state]);

  return null;
};

export default ScrollToTop;
