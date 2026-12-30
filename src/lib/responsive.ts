import { useEffect, useState, useSyncExternalStore } from 'react';

export const NARROW = '(max-width: 820px)';
const media = () => typeof window.matchMedia === 'function' ? window.matchMedia(NARROW) : undefined;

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
