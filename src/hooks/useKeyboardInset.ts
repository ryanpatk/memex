import { useEffect } from 'react';

/**
 * How much of the window an on-screen keyboard covers, as `--mc-kb` on
 * <html>, so a bottom sheet can sit on top of it (shell.css). iOS lays the
 * keyboard over the page without telling CSS; Android shrinks the page
 * itself (`interactive-widget` in index.html), which leaves this at 0.
 */
export const useKeyboardInset = () => {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const measure = () => {
      // Pinched in, the visual viewport is smaller for another reason
      const covered = view.scale > 1.01 ? 0 : Math.max(0, window.innerHeight - view.height - view.offsetTop);
      document.documentElement.style.setProperty('--mc-kb', `${covered > 80 ? Math.round(covered) : 0}px`);
    };
    view.addEventListener('resize', measure);
    view.addEventListener('scroll', measure);
    return () => {
      view.removeEventListener('resize', measure);
      view.removeEventListener('scroll', measure);
      document.documentElement.style.removeProperty('--mc-kb');
    };
  }, []);
};
