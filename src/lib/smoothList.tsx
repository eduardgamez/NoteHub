import { useLayoutEffect, useRef, type RefObject } from 'react';

const EASING = 'cubic-bezier(.2, .8, .2, 1)';

/** When something in `list` is added, removed or moved, the rest slides to its new place and what is new fades in. */
export function useSmoothList(list: RefObject<HTMLElement | null>) {
  const places = useRef<Map<Element, number> | null>(null);
  useLayoutEffect(() => {
    const before = places.current, now = new Map<Element, number>();
    const still = typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const item of list.current?.children ?? []) {
      if (!(item instanceof HTMLElement) || typeof item.animate !== 'function') continue;
      const top = item.offsetTop, old = before?.get(item);
      now.set(item, top);
      // The first time everything is already in its place.
      if (!before || still || old === top) continue;
      item.animate(old == null ? [{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }] : [{ transform: `translateY(${old - top}px)` }, { transform: 'none' }], { duration: 260, easing: EASING });
    }
    places.current = now;
  });
}
