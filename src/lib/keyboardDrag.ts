import { keyboardTop } from '../native/keyboard';
import { NARROW } from './responsive';

/** The panels that come up from the bottom and are dragged back down. */
const PANELS = '.workout-sheet, .gym-sheet, .reminder-popover, .ai-panel';
const OWN_DRAG = '.sliding-set, .gym-grip, .reminder-task-drag, select';

/** Where the keyboard was as the finger came down: touching outside the text already closes it, before the drag begins. */
let pressedWith: number | null = null;

/** With the keyboard open, a finger closer to it than to the top of the panel moves the keyboard, and the panel stays. */
export function nearKeyboard(panel: Element, y: number): boolean {
  const keyboard = pressedWith ?? keyboardTop();
  return keyboard !== null && y - panel.getBoundingClientRect().top > keyboard - y;
}

/** Dragging down near the keyboard puts only the keyboard away. The panels leave those drags alone by asking `nearKeyboard`. */
export function watchKeyboardDrag(): () => void {
  let press: { x: number; y: number; time: number; moved: boolean } | null = null;
  const onStart = (event: TouchEvent) => {
    press = null;
    const target = event.target, touch = event.touches[0];
    if (event.touches.length !== 1 || !(target instanceof Element) || target.closest(OWN_DRAG) || !window.matchMedia(NARROW).matches) return;
    const panel = target.closest(PANELS), text = target.closest('textarea');
    // A long text scrolls first.
    if (!panel || text && text.scrollTop > 0 || !nearKeyboard(panel, touch.clientY)) return;
    press = { x: touch.clientX, y: touch.clientY, time: event.timeStamp, moved: false };
  };
  const onMove = (event: TouchEvent) => {
    if (!press) return;
    const down = event.touches[0].clientY - press.y, across = Math.abs(event.touches[0].clientX - press.x);
    // A finger held still first is placing the cursor or selecting.
    if (event.touches.length !== 1 || down < -8 || across > 8 && across > down || !press.moved && event.timeStamp - press.time > 400) { press = null; return; }
    if (down > 8) press.moved = true;
    if (down < 24 || down < across * 1.5) return;
    press = null;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };
  const onEnd = () => { press = null; };
  const onPointerDown = () => { pressedWith = keyboardTop(); };
  window.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('touchstart', onStart, { capture: true, passive: true });
  document.addEventListener('touchmove', onMove, { capture: true, passive: true });
  document.addEventListener('touchend', onEnd, true);
  document.addEventListener('touchcancel', onEnd, true);
  return () => {
    pressedWith = null; window.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('touchstart', onStart, true); document.removeEventListener('touchmove', onMove, true);
    document.removeEventListener('touchend', onEnd, true); document.removeEventListener('touchcancel', onEnd, true);
  };
}
