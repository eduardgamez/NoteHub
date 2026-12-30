import { useEffect, useState, useSyncExternalStore } from 'react';

export const NARROW = '(max-width: 820px)';
const media = () => typeof window.matchMedia === 'function' ? window.matchMedia(NARROW) : undefined;

const TOUCH = '(hover: none) and (pointer: coarse)';
const touch = () => typeof window.matchMedia === 'function' ? window.matchMedia(TOUCH) : undefined;

/** Phones and tablets used with the fingers. An iPad with a trackpad or mouse does not count: there the pointer hints work. */
export const isTouchDevice = () => touch()?.matches ?? false;
/** The same, updated when a trackpad or mouse is connected or removed. */
export function useTouch() {
  return useSyncExternalStore((change) => { const query = touch(); query?.addEventListener?.('change', change); return () => query?.removeEventListener?.('change', change); }, isTouchDevice);
}

/** A phone by the size of its screen, whichever way it is held. A narrow window on a tablet or a computer does not count. */
export const isPhone = () => isTouchDevice() && Math.min(window.screen.width, window.screen.height) < 600;

/** Phones and narrow windows: bottom tabs instead of the side rail. */
export function useNarrow() {
  return useSyncExternalStore((change) => { const query = media(); query?.addEventListener?.('change', change); return () => query?.removeEventListener?.('change', change); }, () => media()?.matches ?? false);
}

/** Keeps something mounted while its closing animation plays. */
export function usePresence(open: boolean, duration = 200) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open || !mounted) return;
    const timer = window.setTimeout(() => setMounted(false), duration);
    return () => window.clearTimeout(timer);
  }, [open, mounted, duration]);
  return { mounted: open || mounted, closing: !open && mounted };
}
