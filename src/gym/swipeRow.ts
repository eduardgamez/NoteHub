import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

const WIDTH = 88;
const DRAG_START = 8;
/** The left edge belongs to the system's own swipe. */
const EDGE = 24;

/** Pictures of a routine that do not fit and slide by themselves: a finger on them moves nothing else. */
export const onSlidingFigures = (target: Element) => { const line = target.closest('.gym-routine-figures'); return Boolean(line && line.scrollWidth > line.clientWidth + 1); };

/** Rows that follow the finger to the left and leave a button in the gap (`.swipe-action`). One is open at a time, and only the button acts. */
export function useSwipeRows() {
  const open = useRef<HTMLElement | null>(null);
  const press = useRef<{ row: HTMLElement; id: number; x: number; y: number; from: number; dragging: boolean } | null>(null);
  const swallowClick = useRef(false);

  const shift = (row: HTMLElement, by: number) => row.style.setProperty('--swipe', `${by}px`);
  const rest = (row: HTMLElement, stay: boolean) => {
    row.removeAttribute('data-swiping');
    if (stay) { shift(row, WIDTH); open.current = row; return; }
    shift(row, 0);
    if (open.current === row) open.current = null;
    window.setTimeout(() => { if (open.current !== row && press.current?.row !== row) { row.removeAttribute('data-swiped'); row.style.removeProperty('--swipe'); } }, 240);
  };

  useEffect(() => {
    const outside = (event: Event) => { if (open.current && !open.current.contains(event.target as Node)) rest(open.current, false); };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, []);

  function end(event: PointerEvent<HTMLElement>, decide: boolean) {
    const start = press.current;
    if (!start || start.id !== event.pointerId) return;
    press.current = null;
    if (start.dragging) {
      const by = start.from + start.x - event.clientX;
      rest(start.row, decide ? by > (start.from ? WIDTH * .6 : WIDTH * .4) : start.from > 0);
    } else if (start.from && decide && !(event.target as HTMLElement).closest('.swipe-action')) rest(start.row, false);
    else return;
    // A swipe, or the tap that closes the row, must not also press what is under the finger.
    swallowClick.current = true;
    window.setTimeout(() => { swallowClick.current = false; }, 60);
  }

  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      const row = event.currentTarget;
      if (event.pointerType === 'mouse' || !event.isPrimary || event.clientX < EDGE || (event.target as HTMLElement).closest('.gym-menu, .gym-menu-shade')) return;
      if (open.current !== row && onSlidingFigures(event.target as Element)) return;
      press.current = { row, id: event.pointerId, x: event.clientX, y: event.clientY, from: open.current === row ? WIDTH : 0, dragging: false };
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const start = press.current;
      if (!start || start.id !== event.pointerId) return;
      const dx = start.x - event.clientX, dy = Math.abs(event.clientY - start.y);
      if (!start.dragging) {
        if (dy > DRAG_START && dy > Math.abs(dx) || !start.from && dx < -DRAG_START) { press.current = null; return; }
        if (Math.abs(dx) < DRAG_START || Math.abs(dx) < dy) return;
        start.dragging = true;
        start.x = event.clientX;
        start.row.setPointerCapture?.(event.pointerId);
        start.row.setAttribute('data-swiped', ''); start.row.setAttribute('data-swiping', '');
      }
      const by = start.from + start.x - event.clientX;
      shift(start.row, by < 0 ? 0 : by > WIDTH ? WIDTH + (by - WIDTH) / 4 : by);
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => end(event, true),
    onPointerCancel: (event: PointerEvent<HTMLElement>) => end(event, false),
    onClickCapture(event: MouseEvent<HTMLElement>) { if (swallowClick.current) { event.preventDefault(); event.stopPropagation(); } },
  };
}
