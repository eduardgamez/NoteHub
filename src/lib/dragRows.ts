import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';

/** How near the edge the list starts to scroll by itself. */
const EDGE = 80;
const scroller = (list: HTMLElement) => list.closest<HTMLElement>('.gym-sheet-body, .page') ?? list;

/**
 * Drags the rows of a list (`[data-row]`) up and down by a handle. The row follows the finger and the others make room;
 * the list only changes when it is let go. Meanwhile another finger scrolls the page, and so does taking the row to its edge.
 */
export function useDragRows(list: RefObject<HTMLElement | null>, onDrop: (from: number, to: number) => void) {
  const drag = useRef<{ pointer: number; finger?: number; y: number; grab: number; from: number; to: number; shift: number; rows: HTMLElement[]; frame: number } | null>(null);
  const drop = useRef(onDrop);
  useEffect(() => { drop.current = onDrop; });

  function place() {
    const now = drag.current, body = list.current && scroller(list.current);
    if (!now || !body) return;
    const { rows, from } = now, row = rows[from], view = body.getBoundingClientRect(), bottom = (item: HTMLElement) => item.offsetTop + item.offsetHeight;
    const near = now.y < view.top + EDGE ? now.y - view.top - EDGE : now.y > view.bottom - EDGE ? now.y - view.bottom + EDGE : 0;
    if (near) body.scrollTop += Math.max(-14, Math.min(14, near / 4));
    // Its own place on the screen, read each time: the list may have scrolled or changed size.
    const origin = row.getBoundingClientRect().top - now.shift;
    // It never leaves the rows: past the last one the list would grow forever.
    const shift = now.shift = Math.max(rows[0].offsetTop - row.offsetTop, Math.min(bottom(rows.at(-1)!) - bottom(row), now.y - now.grab - origin));
    const top = row.offsetTop + shift, end = bottom(row) + shift;
    // What the row leaves free, with the space between rows.
    const gap = from + 1 < rows.length ? rows[from + 1].offsetTop - row.offsetTop : from ? bottom(row) - bottom(rows[from - 1]) : 0;
    now.to = from;
    rows.forEach((other, index) => {
      if (index === from) { other.style.transform = `translateY(${shift}px)`; return; }
      const middle = other.offsetTop + other.offsetHeight / 2, aside = index > from ? end > middle ? -1 : 0 : top < middle ? 1 : 0;
      now.to -= aside;
      other.style.transform = aside ? `translateY(${aside * gap}px)` : '';
    });
    now.frame = requestAnimationFrame(place);
  }

  function release(keep: boolean) {
    const now = drag.current;
    if (!now) return;
    cancelAnimationFrame(now.frame);
    drag.current = null;
    drop.current(now.from, keep ? now.to : now.from);
    list.current?.removeAttribute('data-sorting');
    for (const row of now.rows) { row.removeAttribute('data-dragged'); row.style.transform = ''; }
  }

  // The browser gives a gesture to the first finger, so the scroll of the second one is done here.
  useEffect(() => {
    const area = list.current!.closest<HTMLElement>('[role="dialog"], .page') ?? list.current!;
    const fingers = new Map<number, number>();
    const start = (event: TouchEvent) => {
      if (!drag.current) { fingers.clear(); return; }
      if (event.cancelable) event.preventDefault();
      for (const touch of event.changedTouches) {
        if (drag.current.finger == null) drag.current.finger = touch.identifier; else fingers.set(touch.identifier, touch.clientY);
      }
    };
    const move = (event: TouchEvent) => {
      if (!drag.current) return;
      if (event.cancelable) event.preventDefault();
      for (const touch of event.changedTouches) {
        const before = fingers.get(touch.identifier);
        if (before == null) continue;
        fingers.set(touch.identifier, touch.clientY);
        scroller(list.current!).scrollTop += before - touch.clientY;
      }
    };
    const end = (event: TouchEvent) => { for (const touch of event.changedTouches) fingers.delete(touch.identifier); };
    area.addEventListener('touchstart', start, { passive: false });
    area.addEventListener('touchmove', move, { passive: false });
    area.addEventListener('touchend', end); area.addEventListener('touchcancel', end);
    return () => {
      if (drag.current) cancelAnimationFrame(drag.current.frame);
      drag.current = null;
      area.removeEventListener('touchstart', start); area.removeEventListener('touchmove', move);
      area.removeEventListener('touchend', end); area.removeEventListener('touchcancel', end);
    };
  }, [list]);

  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      const row = event.currentTarget.closest<HTMLElement>('[data-row]'), body = list.current;
      if (drag.current || event.button !== 0 || !row || !body) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const rows = [...body.querySelectorAll<HTMLElement>('[data-row]')];
      drag.current = { pointer: event.pointerId, y: event.clientY, grab: event.clientY - row.getBoundingClientRect().top, from: rows.indexOf(row), to: rows.indexOf(row), shift: 0, rows, frame: 0 };
      // The keyboard would cover the place where it is going.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      body.setAttribute('data-sorting', ''); row.setAttribute('data-dragged', '');
      place();
    },
    onPointerMove(event: PointerEvent<HTMLElement>) { if (drag.current?.pointer === event.pointerId) drag.current.y = event.clientY; },
    onPointerUp(event: PointerEvent<HTMLElement>) { if (drag.current?.pointer === event.pointerId) release(true); },
    onPointerCancel(event: PointerEvent<HTMLElement>) { if (drag.current?.pointer === event.pointerId) release(false); },
  };
}
