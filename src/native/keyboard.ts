import { isNativeIOS, nativeBridge } from './bridge';

let holders = 0;
const lock = (locked: boolean) => { void nativeBridge.keyboardLock({ locked }).catch(() => {}); };

/** Stops iOS moving the page. A sheet can open over a workout or a document: the page stays still until all of them let go. */
export function holdPage(): () => void {
  let held = true;
  holders += 1; lock(true);
  return () => { if (!held) return; held = false; holders -= 1; if (!holders) lock(false); };
}

/**
 * iOS moves the whole page up to show a field, header included. This keeps it still and scrolls only `page`.
 * `frame` gets the keyboard height as --keyboard-room, to make room for it.
 */
export function keepAboveKeyboard(page: HTMLElement, frame = page): () => void {
  if (!isNativeIOS()) return () => {};
  let keyboard = 0, closing = 0, tapped = -Infinity, waiting = false;
  const reveal = () => {
    const field = document.activeElement;
    if (!keyboard || !(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || !page.contains(field) || field.closest('[data-above-keyboard]')) return;
    const { top, bottom } = field.getBoundingClientRect(), visible = page.getBoundingClientRect();
    // A field with something of its own above the keyboard asks for that room with scroll-margin-bottom.
    const room = 24 + (parseFloat(getComputedStyle(field).scrollMarginBottom) || 0);
    const hidden = bottom + room - (document.documentElement.clientHeight - keyboard), above = top - 90 - visible.top;
    if (hidden > 0) page.scrollBy({ top: hidden, behavior: 'smooth' });
    else if (above < 0) page.scrollBy({ top: above, behavior: 'smooth' });
  };
  const makeRoom = () => { waiting = false; frame.style.setProperty('--keyboard-room', `${keyboard}px`); };
  const tap = () => { tapped = performance.now(); if (waiting) { window.clearTimeout(closing); closing = window.setTimeout(makeRoom); } };
  // A frame that changes size little by little only has all its room to scroll at the end.
  const settled = (event: TransitionEvent) => { if (event.target === frame && event.propertyName === 'padding-bottom') reveal(); };
  const changed = (event: Event) => {
    keyboard = (event as CustomEvent<{ height: number }>).detail.height;
    window.clearTimeout(closing);
    // The tap that closes the keyboard may land a moment later: moving the page before it would press something else.
    if (!keyboard) { waiting = true; closing = window.setTimeout(makeRoom, performance.now() - tapped < 400 ? 0 : 400); return; }
    makeRoom();
    requestAnimationFrame(reveal);
  };
  const release = holdPage();
  window.addEventListener('notehub-keyboard', changed);
  window.addEventListener('click', tap, true);
  frame.addEventListener('transitionend', settled);
  page.addEventListener('focusin', reveal);
  return () => { release(); window.clearTimeout(closing); window.removeEventListener('notehub-keyboard', changed); window.removeEventListener('click', tap, true); frame.removeEventListener('transitionend', settled); page.removeEventListener('focusin', reveal); frame.style.removeProperty('--keyboard-room'); };
}

/** The same on the web, where the keyboard covers the page and the browser moves it up to show the field. */
export function keepAboveWebKeyboard(frame: HTMLElement): () => void {
  const visible = window.visualViewport;
  if (!visible || isNativeIOS()) return () => {};
  const update = () => {
    const covered = frame.contains(document.activeElement) && visible.scale < 1.05 ? document.documentElement.clientHeight - visible.height - visible.offsetTop : 0;
    // Less than this is a browser bar, not a keyboard.
    frame.style.setProperty('--keyboard-room', `${covered > 80 ? Math.round(covered) : 0}px`);
    if (covered > 80 && visible.offsetTop > 0) window.scrollTo(0, 0);
  };
  visible.addEventListener('resize', update);
  visible.addEventListener('scroll', update);
  return () => { visible.removeEventListener('resize', update); visible.removeEventListener('scroll', update); frame.style.removeProperty('--keyboard-room'); };
}

/** Gives an element at the bottom of the page the height the keyboard covers on the web. In the app the page already has it. */
export function followWebKeyboard(element: HTMLElement): () => void {
  const visible = window.visualViewport;
  if (!visible || isNativeIOS()) return () => {};
  const update = () => element.style.setProperty('--keyboard-room', `${visible.scale < 1.05 ? Math.max(0, Math.round(document.documentElement.clientHeight - visible.height - visible.offsetTop)) : 0}px`);
  update();
  visible.addEventListener('resize', update);
  visible.addEventListener('scroll', update);
  return () => { visible.removeEventListener('resize', update); visible.removeEventListener('scroll', update); };
}

export function keyboardIsUp(): boolean {
  if (isNativeIOS()) return document.documentElement.classList.contains('keyboard-open');
  const visible = window.visualViewport;
  return Boolean(visible && visible.scale < 1.05 && document.documentElement.clientHeight - visible.height > 80);
}

let nativeHeight = 0;
if (typeof window !== 'undefined') window.addEventListener('notehub-keyboard', (event) => { nativeHeight = (event as CustomEvent<{ height: number }>).detail.height; });
/** Where the keyboard starts on the screen, or null when it is closed. */
export function keyboardTop(): number | null {
  if (isNativeIOS()) return nativeHeight > 0 ? document.documentElement.clientHeight - nativeHeight : null;
  return keyboardIsUp() ? window.visualViewport!.offsetTop + window.visualViewport!.height : null;
}

/** Brings the keyboard back to `field` after a system screen took it down. Often iOS does it alone, so it waits first. */
export function restoreKeyboard(field: HTMLElement, attempts = 2): void {
  window.setTimeout(() => {
    const focused = document.activeElement;
    // Another field, or a closed chat, means the person has moved on.
    if (!field.isConnected || field.closest('[inert]') || keyboardIsUp() || focused !== field && focused !== document.body && !(focused instanceof HTMLButtonElement)) return;
    // Focusing a field that already has the focus does not open the keyboard.
    field.blur(); field.focus({ preventScroll: true });
    if (attempts > 1) restoreKeyboard(field, attempts - 1);
  }, 400);
}
