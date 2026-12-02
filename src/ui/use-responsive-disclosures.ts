import { useEffect, type RefObject } from 'react';

/** Native disclosures retain every word without JS and start compact on mobile.
 * Match media after hydration, so server and first browser markup stay identical. */
export function useResponsiveDisclosures(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const media = window.matchMedia('(min-width:761px)');
    const update = () => root.current?.querySelectorAll<HTMLDetailsElement>('[data-compact-disclosure]').forEach(detail => { detail.open = media.matches; });
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [root]);
}
