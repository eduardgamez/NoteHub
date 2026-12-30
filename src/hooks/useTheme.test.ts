import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const setTheme = vi.fn().mockResolvedValue(undefined);
vi.mock('../native/bridge', () => ({ isNativeIOS: () => true, nativeBridge: { setTheme } }));
const { resolveTheme, startTheme, useTheme } = await import('./useTheme');

describe('resolveTheme', () => {
  it('uses the system preference when there is no manual choice', () => {
    expect(resolveTheme(null, true)).toBe('dark');
    expect(resolveTheme(null, false)).toBe('light');
  });

  it('gives a saved manual choice priority over the system', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
});

describe('theme on iOS', () => {
  let systemChanged: ((dark: boolean) => void);
  beforeEach(() => {
    localStorage.clear(); setTheme.mockClear();
    const listeners = new Set<(event: { matches: boolean }) => void>(), query = { matches: false, addEventListener: (_: string, listener: () => void) => listeners.add(listener), removeEventListener: (_: string, listener: () => void) => listeners.delete(listener) };
    vi.stubGlobal('matchMedia', () => query);
    systemChanged = (dark) => { query.matches = dark; listeners.forEach((listener) => listener({ matches: dark })); };
  });

  it('sends the saved choice when the app opens and each change at once', () => {
    localStorage.setItem('notehub-theme', 'dark');
    startTheme();
    expect(setTheme).toHaveBeenLastCalledWith({ preference: 'dark' });
    const { result } = renderHook(() => useTheme());
    act(() => result.current.chooseTheme('light'));
    expect(setTheme).toHaveBeenLastCalledWith({ preference: 'light' });
    act(() => result.current.useSystemTheme());
    expect(setTheme).toHaveBeenLastCalledWith({ preference: 'system' });
  });

  it('follows the system without forcing a look on iOS, and ignores it after a manual choice', () => {
    startTheme();
    systemChanged(true);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(setTheme).toHaveBeenLastCalledWith({ preference: 'system' });
    localStorage.setItem('notehub-theme', 'dark');
    systemChanged(false);
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
