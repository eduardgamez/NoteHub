import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const keyboardLock = vi.fn().mockResolvedValue(undefined);
vi.mock('./bridge', () => ({ isNativeIOS: () => true, nativeBridge: { keyboardLock } }));
const { keepAboveKeyboard } = await import('./keyboard');
const keyboard = (height: number) => window.dispatchEvent(new CustomEvent('notehub-keyboard', { detail: { height } }));

beforeEach(() => { vi.useFakeTimers(); keyboardLock.mockClear(); });
afterEach(() => vi.useRealTimers());

it('makes room at once and removes it only after the tap that closes the keyboard', () => {
  const page = document.createElement('main'), stop = keepAboveKeyboard(page);
  const room = () => page.style.getPropertyValue('--keyboard-room');
  keyboard(300); expect(room()).toBe('300px');
  keyboard(0); vi.advanceTimersByTime(300); expect(room()).toBe('300px');
  vi.advanceTimersByTime(200); expect(room()).toBe('0px');
  keyboard(300); keyboard(0); vi.advanceTimersByTime(100); keyboard(280); vi.advanceTimersByTime(1000); expect(room()).toBe('280px');
  stop();
});

it('keeps the page still until the sheet and the workout behind it are both closed', () => {
  const workout = keepAboveKeyboard(document.createElement('main')), sheet = keepAboveKeyboard(document.createElement('div'));
  sheet(); expect(keyboardLock).not.toHaveBeenCalledWith({ locked: false });
  workout(); expect(keyboardLock).toHaveBeenLastCalledWith({ locked: false });
});
