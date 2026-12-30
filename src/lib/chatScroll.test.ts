import { afterEach, expect, it, vi } from 'vitest';
import { watchChatScroll } from './chatScroll';
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
it('opens at the bottom, follows delayed rendering, and preserves a short background visit', () => {
  let resized = () => {};
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resized = callback; }
    observe() {}
    disconnect() {}
  });
  let hidden = false;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  const thread = document.createElement('div');
  thread.innerHTML = '<div class="ai-thread-content"></div>';
  let height = 1000;
  let top = 0;
  Object.defineProperties(thread, {
    clientHeight: { get: () => 200 },
    scrollHeight: { get: () => height },
    scrollTop: { get: () => top, set: (value: number) => { top = Math.min(height - 200, value); } },
  });
  const stop = watchChatScroll(thread);
  expect(top).toBe(800);
  height = 1500; resized();
  expect(top).toBe(1300);
  thread.scrollTop = 400; thread.dispatchEvent(new Event('scroll'));
  height = 2000; resized();
  expect(top).toBe(400);
  hidden = true; document.dispatchEvent(new Event('visibilitychange'));
  height = 2500; resized();
  expect(top).toBe(400);
  thread.scrollTop = 0;
  hidden = false; document.dispatchEvent(new Event('visibilitychange'));
  expect(top).toBe(400);
  stop();
});
it('keeps following when text or the keyboard hides the end before it is measured, and stops when the reader moves up', () => {
  let resized = () => {};
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resized = callback; }
    observe() {}
    disconnect() {}
  });
  const thread = document.createElement('div');
  let height = 1000, visible = 500, top = 0;
  Object.defineProperties(thread, {
    clientHeight: { get: () => visible },
    scrollHeight: { get: () => height },
    scrollTop: { get: () => top, set: (value: number) => { top = Math.min(height - visible, value); } },
  });
  const stop = watchChatScroll(thread);
  height = 1400; thread.dispatchEvent(new Event('scroll')); resized();
  expect(top).toBe(900);
  visible = 200; thread.dispatchEvent(new Event('scroll')); resized();
  expect(top).toBe(1200);
  thread.scrollTop = 900; thread.dispatchEvent(new Event('scroll')); height = 1600; resized();
  expect(top).toBe(900);
  stop();
});
