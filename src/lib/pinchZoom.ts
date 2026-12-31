import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

const MIN = .5, MAX = 5;
const clamp = (value: number) => Math.max(MIN, Math.min(MAX, value));
function saved(key: string) {
  try { const value = Number(localStorage.getItem(key)); return value ? clamp(value) : 1; } catch { return 1; }
}

/** Two fingers, or a trackpad pinch, change the height of an hour. The time between the fingers stays under them. `scroller` holds the hours and `grid`, inside it, is what grows. */
export function useHourZoom(root: RefObject<HTMLElement | null>, view: 'day' | 'week', scroller = '.agenda-hours, .week-calendar', grid = '.agenda-grid, .time-column') {
  const [zooms, setZooms] = useState(() => ({ day: saved('notehub-zoom-day'), week: saved('notehub-zoom-week') }));
  const zoom = zooms[view];
  const latest = useRef(zoom);
  const anchor = useRef<{ box: HTMLElement; share: number; y: number } | null>(null);

  const settle = () => {
    const held = anchor.current, inner = held?.box.querySelector(grid)?.getBoundingClientRect();
    if (held && inner) held.box.scrollTop += inner.top + held.share * inner.height - held.y;
  };
  useLayoutEffect(() => { latest.current = zoom; settle(); });
  useEffect(() => {
    const timer = window.setTimeout(() => { try { localStorage.setItem(`notehub-zoom-${view}`, String(zoom)); } catch { /* Only a preference. */ } }, 300);
    return () => window.clearTimeout(timer);
  }, [zoom, view]);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let from: { distance: number; zoom: number } | null = null;
    const measure = ({ touches: [a, b] }: TouchEvent) => ({ distance: Math.max(20, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)), y: (a.clientY + b.clientY) / 2 });
    const hold = (target: EventTarget | null, y: number) => {
      const box = (target as Element | null)?.closest<HTMLElement>(scroller), inner = box?.querySelector(grid)?.getBoundingClientRect();
      anchor.current = box && inner?.height ? { box, share: (y - inner.top) / inner.height, y } : null;
      return Boolean(anchor.current);
    };
    const change = (value: number) => setZooms((current) => ({ ...current, [view]: clamp(value) }));
    const start = (event: TouchEvent) => {
      if (event.touches.length !== 2) { from = null; anchor.current = null; return; }
      const { distance, y } = measure(event);
      from = hold(event.target, y) ? { distance, zoom: latest.current } : null;
    };
    const move = (event: TouchEvent) => {
      if (!from || !anchor.current || event.touches.length !== 2) return;
      if (event.cancelable) event.preventDefault();
      const { distance, y } = measure(event);
      anchor.current.y = y;
      settle();
      change(from.zoom * distance / from.distance);
    };
    const end = () => { from = null; anchor.current = null; };
    let wheelEnd = 0;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey || !hold(event.target, event.clientY)) return;
      event.preventDefault();
      change(latest.current * Math.exp(-Math.max(-50, Math.min(50, event.deltaY)) / 100));
      window.clearTimeout(wheelEnd); wheelEnd = window.setTimeout(end, 150);
    };
    element.addEventListener('touchstart', start, { passive: true });
    element.addEventListener('touchmove', move, { passive: false });
    element.addEventListener('touchend', end); element.addEventListener('touchcancel', end);
    element.addEventListener('wheel', wheel, { passive: false });
    return () => {
      window.clearTimeout(wheelEnd); end();
      element.removeEventListener('touchstart', start); element.removeEventListener('touchmove', move);
      element.removeEventListener('touchend', end); element.removeEventListener('touchcancel', end); element.removeEventListener('wheel', wheel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- settle only reads refs and the selectors never change.
  }, [root, view]);
  return zoom;
}
