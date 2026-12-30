import { isNativeIOS, nativeBridge } from './bridge';

// A sheet can open over a workout, and the page stays still until both are closed.
let holders = 0;
const lock = (locked: boolean) => { void nativeBridge.keyboardLock({ locked }).catch(() => {}); };

/**
 * iOS moves the whole page up to show a field, header included. This keeps it still and scrolls only `page`.
 * `frame` gets the keyboard height as --keyboard-room, to make room for it.
 */
export function keepAboveKeyboard(page: HTMLElement, frame = page): () => void {
  if (!isNativeIOS()) return () => {};
  let keyboard = 0, closing = 0;
  const reveal = () => {
    const field = document.activeElement;
    if (!keyboard || !(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || !page.contains(field)) return;
    const { top, bottom } = field.getBoundingClientRect(), visible = page.getBoundingClientRect();
    const hidden = bottom + 24 - (document.documentElement.clientHeight - keyboard), above = top - 90 - visible.top;
    if (hidden > 0) page.scrollBy({ top: hidden, behavior: 'smooth' });
    else if (above < 0) page.scrollBy({ top: above, behavior: 'smooth' });
  };
  const changed = (event: Event) => {
    keyboard = (event as CustomEvent<{ height: number }>).detail.height;
    window.clearTimeout(closing);
    const makeRoom = () => frame.style.setProperty('--keyboard-room', `${keyboard}px`);
    // The tap that closes the keyboard lands a moment later: moving the page before it would press something else.
    if (!keyboard) { closing = window.setTimeout(makeRoom, 400); return; }
    makeRoom();
    requestAnimationFrame(reveal);
  };
  holders += 1; lock(true);
  window.addEventListener('notehub-keyboard', changed);
  page.addEventListener('focusin', reveal);
  return () => { holders -= 1; if (!holders) lock(false); window.clearTimeout(closing); window.removeEventListener('notehub-keyboard', changed); page.removeEventListener('focusin', reveal); frame.style.removeProperty('--keyboard-room'); };
}
