import { useEffect, useRef, type RefObject } from 'react';
import { dragPage, type Stage } from './pageMotion';

/** What has a sideways drag of its own. */
const OWN_DRAG = 'input, textarea, select, .sliding-set';

/**
 * Swiping to the right over an open panel goes back, like its arrow. The panel follows the finger over what it was opened from.
 * `reopen` shows it again when the finger lets go too soon.
 */
export function useSwipeBack(page: RefObject<HTMLElement | null>, panel: string, open: boolean, back: () => void, reopen: () => void, stage?: Stage) {
  const actions = useRef({ back, reopen });
  useEffect(() => { if (open) actions.current = { back, reopen }; });
  useEffect(() => {
    const element = page.current;
    if (!open || !element) return;
    let press: { target: Element; x: number; y: number } | null = null;

    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0], target = event.target;
      press = event.touches.length === 1 && target instanceof Element && target.closest(panel) && !target.closest(OWN_DRAG) ? { target, x: touch.clientX, y: touch.clientY } : null;
    };
    const onMove = (event: TouchEvent) => {
      if (!press) return;
      const { target, x, y } = press, along = event.touches[0].clientX - x, across = Math.abs(event.touches[0].clientY - y);
      if (event.touches.length !== 1 || !event.cancelable || along < -8 || across > 8 && across > along) { press = null; return; }
      if (along < 10 || along < across * 1.5) return;
      press = null;
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) return;
      event.preventDefault();
      follow(target, x, event.timeStamp);
    };
    element.addEventListener('touchstart', onStart, { passive: true });
    element.addEventListener('touchmove', onMove, { passive: false });
    return () => { element.removeEventListener('touchstart', onStart); element.removeEventListener('touchmove', onMove); };

    function follow(target: Element, from: number, began: number) {
      const { back: goBack, reopen: goIn } = actions.current;
      const scroll = element!.scrollTop;
      const drag = dragPage(goBack, () => { goIn(); element!.scrollTop = scroll; }, stage);
      const move = (event: Event) => {
        const touches = (event as TouchEvent).touches;
        if (touches.length !== 1) { end(false); return; }
        if (event.cancelable) event.preventDefault();
        drag.move(Math.max(0, touches[0].clientX - from));
      };
      const lift = (event: Event) => {
        const along = (event as TouchEvent).changedTouches[0].clientX - from, quick = along / Math.max(1, event.timeStamp - began) > .5;
        end(along >= 60 && (quick || along > window.innerWidth * .35));
      };
      const cancel = () => end(false);
      const end = (leave: boolean) => {
        target.removeEventListener('touchmove', move); target.removeEventListener('touchend', lift); target.removeEventListener('touchcancel', cancel);
        drag.end(leave);
      };
      // Going back takes the touched element off the page, and from then on only the element itself hears the finger.
      target.addEventListener('touchmove', move, { passive: false }); target.addEventListener('touchend', lift); target.addEventListener('touchcancel', cancel);
    }
  }, [open, page, panel, stage]);
}
