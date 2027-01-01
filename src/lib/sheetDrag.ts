import { nearKeyboard } from './keyboardDrag';

const OWN_DRAG = '.sliding-set, .gym-grip, .reminder-task-drag';
const LISTS = '.page, .gym-sheet-body, .reminder-popover';

/**
 * Drags a panel that came up from the bottom back down to leave it. Its `head` always takes the drag. From the rest it has to start with
 * the list already at its top and nobody writing, and it takes a real drag: a flick there is someone scrolling back up.
 * `leave` may decline, and then the panel returns to its place.
 * Without a `head` the panel is a small window: its top is the head, its fields only keep the drag while they are written in.
 */
export function watchSheetDrag(panel: HTMLElement, head: string | null, leave: () => void): () => void {
  type Press = { x: number; y: number; time: number; head: boolean };
  let press: Press | null = null, drag: Press | null = null, settling = 0;

  const settle = () => {
    panel.style.transition = 'transform .2s cubic-bezier(.2, .8, .2, 1)';
    panel.style.transform = '';
    settling = window.setTimeout(() => { panel.style.transition = ''; }, 220);
  };
  const onStart = (event: TouchEvent) => {
    if (drag) settle();
    drag = press = null;
    const target = event.target, touch = event.touches[0];
    if (event.touches.length !== 1 || !(target instanceof Element) || !panel.contains(target) || target.closest(OWN_DRAG)) return;
    // A window opened over this one takes its own drag.
    const above = target.closest('.modal-backdrop');
    if (above && panel.contains(above) || nearKeyboard(panel, touch.clientY)) return;
    const list = target.closest(LISTS), field = target.closest('input, textarea, select');
    const onHead = head ? Boolean(target.closest(head)) : touch.clientY - panel.getBoundingClientRect().top < (list && list.scrollTop > 0 ? 24 : 64);
    if (field && (head || !onHead && field === document.activeElement)) return;
    const writing = head !== null && document.activeElement instanceof HTMLElement && document.activeElement.matches('input, textarea') && panel.contains(document.activeElement);
    if (!onHead && (writing || !list || list.scrollTop > 0)) return;
    press = { x: touch.clientX, y: touch.clientY, time: event.timeStamp, head: onHead };
  };
  const onMove = (event: TouchEvent) => {
    if (drag && event.touches.length !== 1) { drag = null; settle(); return; }
    if (press && !drag) {
      const down = event.touches[0].clientY - press.y, across = Math.abs(event.touches[0].clientX - press.x);
      if (event.touches.length !== 1 || event.defaultPrevented || !event.cancelable || down < -8 || across > 8 && across > down) { press = null; return; }
      if (down < 10 || down < across * 1.5) return;
      drag = press; press = null;
      window.clearTimeout(settling);
      panel.style.transition = ''; panel.style.animation = 'none';
    }
    if (!drag) return;
    if (event.cancelable) event.preventDefault();
    panel.style.transform = `translateY(${Math.max(0, event.touches[0].clientY - drag.y)}px)`;
  };
  const onEnd = (event: TouchEvent) => {
    press = null;
    if (!drag) return;
    const down = event.changedTouches[0].clientY - drag.y, quick = drag.head && down / Math.max(1, event.timeStamp - drag.time) > .5;
    drag = null;
    if (down >= 60 && (quick || down > panel.clientHeight * .25)) leave();
    // Leaving takes the panel off the page, and it goes on down from where the finger left it.
    window.setTimeout(() => { if (panel.isConnected) settle(); });
  };
  const onCancel = () => { press = null; if (drag) settle(); drag = null; };

  panel.addEventListener('touchstart', onStart, { passive: true });
  panel.addEventListener('touchmove', onMove, { passive: false });
  panel.addEventListener('touchend', onEnd);
  panel.addEventListener('touchcancel', onCancel);
  return () => {
    window.clearTimeout(settling);
    panel.removeEventListener('touchstart', onStart); panel.removeEventListener('touchmove', onMove);
    panel.removeEventListener('touchend', onEnd); panel.removeEventListener('touchcancel', onCancel);
  };
}
