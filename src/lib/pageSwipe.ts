import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useWorkspace } from '../store/useWorkspace';
import { onSlidingFigures } from '../gym/swipeRow';
import { navigate, tabBehind } from './navigate';
import type { AppView } from '../types';

export type TabView = 'calendar' | 'projects' | 'gym';
/** Drags of their own, such as a row open to be deleted, fields, windows on top, and the pages inside the gym, where swiping back means something else. */
const OWN_DRAG = 'input, textarea, select, .sliding-set, .reminder-popover, .modal-backdrop, .gym-session, .gym-peek, [data-swiped], [data-picture]';
/** Where the arrow of each page opened over the tabs goes. */
const behind = (view: AppView): AppView | undefined => view === 'profile' || view === 'trash' ? 'settings' : view === 'project' ? 'projects' : view === 'settings' || view === 'search' ? tabBehind() : undefined;
const page = (view: AppView) => document.querySelector<HTMLElement>(`.project-workspace[data-view="${view}"]`);

/** Whether something under the finger, such as the days of the week, can still scroll that way. It then keeps the drag. */
function scrollsTowards(target: Element, direction: number) {
  for (let element: Element | null = target; element && !element.matches('.project-workspace'); element = element.parentElement) {
    if (element.scrollWidth <= element.clientWidth + 1 || !/auto|scroll/.test(getComputedStyle(element).overflowX)) continue;
    if (direction > 0 ? element.scrollLeft + element.clientWidth < element.scrollWidth - 2 : element.scrollLeft > 2) return true;
  }
  return false;
}

/**
 * On phones, dragging sideways moves between the main tabs: the next one comes in beside the finger.
 * In a project, settings, memory, the trash and search, opened over them, dragging to the right goes back, uncovering what was behind.
 * Returns the page that is drawn meanwhile with the open one; it is the same one that stays if the finger goes far enough.
 */
export function usePageSwipe(narrow: boolean, tabs: readonly TabView[]) {
  const [beside, setBeside] = useState<AppView | null>(null);
  const order = useRef(tabs);
  useEffect(() => { order.current = tabs; });

  useEffect(() => {
    if (!narrow) return;
    let press: { target: Element; x: number; y: number; time: number } | null = null;
    let drag: { from: AppView; to: AppView; /** Uncovered in its place instead of coming in from the side. */ under: boolean; side: number; x: number; time: number; width: number } | null = null;
    let finish: (() => void) | null = null;

    const place = (x: number) => {
      if (!drag) return;
      const { from, to, side, width, under } = drag;
      page(from)?.style.setProperty('transform', `translateX(${x}px)`);
      page(to)?.style.setProperty('transform', under ? 'none' : `translateX(${x + side * width}px)`);
    };
    const release = (go: boolean, along: number) => {
      if (!drag) return;
      const { from, to, side, width, under } = drag, still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      drag = null;
      // The one left behind is still drawn until it is out of sight.
      if (go) flushSync(() => { setBeside(from); navigate(to); });
      const slide = (view: AppView, start: number, end: number) => page(view)?.animate([{ transform: `translateX(${start}px)` }, { transform: `translateX(${end}px)` }], { duration: still ? 0 : 220, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'forwards' });
      const moves = [slide(from, along, go ? -side * width : 0), under ? undefined : slide(to, along + side * width, go ? 0 : side * width)];
      const end = () => {
        if (finish !== end) return;
        finish = null;
        flushSync(() => setBeside(null));
        moves.forEach((move) => move?.cancel());
        for (const view of [from, to]) for (const property of ['transform', 'z-index', 'box-shadow']) page(view)?.style.removeProperty(property);
      };
      finish = end;
      if (moves[0]) moves[0].onfinish = end; else end();
    };

    const onStart = (event: TouchEvent) => {
      if (drag) { release(false, 0); return; }
      finish?.();
      const target = event.target, view = useWorkspace.getState().activeView, touch = event.touches[0];
      press = event.touches.length === 1 && (order.current.includes(view as TabView) || behind(view)) && target instanceof Element && target.closest('.project-workspace') && !target.closest(OWN_DRAG) && !onSlidingFigures(target) ? { target, x: touch.clientX, y: touch.clientY, time: event.timeStamp } : null;
    };
    const onMove = (event: TouchEvent) => {
      if (drag) {
        const { side, x, width } = drag;
        if (event.cancelable) event.preventDefault();
        const along = event.touches[0].clientX - x;
        place(side > 0 ? Math.max(-width, Math.min(0, along)) : Math.min(width, Math.max(0, along)));
        return;
      }
      if (!press) return;
      const along = event.touches[0].clientX - press.x, across = Math.abs(event.touches[0].clientY - press.y);
      // An event picked up in the calendar has already claimed the touch.
      if (event.touches.length !== 1 || event.defaultPrevented || !event.cancelable || across > 8 && across > Math.abs(along)) { press = null; return; }
      if (Math.abs(along) < 10 || Math.abs(along) < across * 1.5) return;
      const { target, x, time } = press, side = along < 0 ? 1 : -1;
      press = null;
      const from = useWorkspace.getState().activeView, back = behind(from), at = order.current.indexOf(from as TabView), to = back ? side < 0 ? back : undefined : at < 0 ? undefined : order.current[at + side], width = page(from)?.offsetWidth;
      const selection = window.getSelection();
      if (!to || !width || selection && !selection.isCollapsed || scrollsTowards(target, side)) return;
      event.preventDefault();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      flushSync(() => setBeside(to));
      drag = { from, to, under: Boolean(back), side, x, time, width };
      for (const view of [from, to]) page(view)?.style.setProperty('animation', 'none');
      if (back) { page(from)?.style.setProperty('z-index', '30'); page(from)?.style.setProperty('box-shadow', '0 0 24px rgb(0 0 0 / .14)'); }
      place(along);
    };
    const onEnd = (event: TouchEvent) => {
      press = null;
      if (!drag) return;
      const { side, x, time, width } = drag, far = -side * (event.changedTouches[0].clientX - x), quick = far / Math.max(1, event.timeStamp - time) > .5;
      release(far >= 50 && (quick || far > width * .35), -side * Math.min(width, Math.max(0, far)));
    };
    const onCancel = () => { press = null; release(false, 0); };

    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd);
    document.addEventListener('touchcancel', onCancel);
    return () => {
      drag = null; finish?.(); setBeside(null);
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onCancel);
    };
  }, [narrow]);
  return beside;
}
