import { isNativeIOS, nativeBridge } from './bridge';

/** iOS moves the whole page up to show a field, header included. This keeps it still and scrolls only `page`. */
export function keepAboveKeyboard(page: HTMLElement): () => void {
  if (!isNativeIOS()) return () => {};
  const lock = (locked: boolean) => { void nativeBridge.keyboardLock({ locked }).catch(() => {}); };
  let keyboard = 0;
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
    page.style.setProperty('--keyboard-room', `${keyboard}px`);
    requestAnimationFrame(reveal);
  };
  lock(true);
  window.addEventListener('notehub-keyboard', changed);
  page.addEventListener('focusin', reveal);
  return () => { lock(false); window.removeEventListener('notehub-keyboard', changed); page.removeEventListener('focusin', reveal); page.style.removeProperty('--keyboard-room'); };
}
