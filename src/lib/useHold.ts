import { useEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';

const HOLD_MS = 420;

/** Holding one of the elements that match `selector` acts on it instead of opening it. Moving, to scroll or to swipe, calls it off. The handlers go on what contains them. */
export function useHold(selector: string, onHold: (element: HTMLElement, x: number, y: number) => void) {
  const stop = useRef<(() => void) | null>(null), swallowClick = useRef(false), action = useRef(onHold);
  useEffect(() => { action.current = onHold; });
  useEffect(() => () => stop.current?.(), []);

  const onPointerDown = (down: ReactPointerEvent<HTMLElement>) => {
    swallowClick.current = false;
    stop.current?.();
    const element = (down.target as Element).closest<HTMLElement>(selector);
    if (!element || !down.isPrimary || down.button !== 0) return;
    // Once held, the rest of the touch neither scrolls nor changes page.
    const hold = (event: TouchEvent) => { if (event.cancelable) event.preventDefault(); event.stopImmediatePropagation(); };
    const timer = window.setTimeout(() => {
      swallowClick.current = true;
      window.addEventListener('touchmove', hold, { passive: false, capture: true });
      action.current(element, down.clientX, down.clientY);
    }, HOLD_MS);
    const moved = (event: PointerEvent) => { if (!swallowClick.current && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > 8) end(); };
    const end = () => {
      window.clearTimeout(timer); stop.current = null;
      window.removeEventListener('touchmove', hold, true);
      window.removeEventListener('pointermove', moved); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
    };
    window.addEventListener('pointermove', moved); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
    stop.current = end;
  };
  // Letting go does not press what is under the finger.
  const onClickCapture = (event: ReactMouseEvent<HTMLElement>) => {
    if (swallowClick.current) { swallowClick.current = false; event.stopPropagation(); event.preventDefault(); }
  };
  return { onPointerDown, onClickCapture };
}
