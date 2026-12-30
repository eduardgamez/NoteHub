import { useRef, type MouseEvent } from 'react';

const WITHIN_MS = 400, WITHIN_PX = 28;

/** Tells a second tap on the same spot from two single ones: iOS does not reliably send dblclick for touches. Returns true when it ran `onDouble`, with what the first tap touched. */
export function useDoubleTap<T>(onDouble: (value: T) => void) {
  const first = useRef<{ value: T; at: number; x: number; y: number } | null>(null);
  return (event: MouseEvent<HTMLElement>, value: T | null) => {
    const previous = first.current, button = (event.target as Element).closest('button, .agenda-item');
    first.current = null;
    // What is already in the calendar keeps its own taps.
    if (value === null || (button && button !== event.currentTarget)) return false;
    if (previous && event.timeStamp - previous.at < WITHIN_MS && Math.hypot(event.clientX - previous.x, event.clientY - previous.y) < WITHIN_PX) { onDouble(previous.value); return true; }
    first.current = { value, at: event.timeStamp, x: event.clientX, y: event.clientY };
    return false;
  };
}

/** The day at that hour, to the nearest quarter and never into the next day. */
export function atHour(day: Date, hour: number) {
  const date = new Date(day);
  date.setHours(0, Math.max(0, Math.min(24 * 60 - 15, Math.round(hour * 4) * 15)), 0, 0);
  return date;
}
/** The hour under a height of the list of hours, whose rows grow with what they hold. */
export function hourAt(scroller: HTMLElement, y: number) {
  const rows = [...scroller.querySelectorAll<HTMLElement>('[data-hour]')];
  const row = rows.filter((item) => item.getBoundingClientRect().top <= y).at(-1);
  if (!row) return 0;
  const { top, height } = row.getBoundingClientRect();
  return Number(row.dataset.hour) + (height ? Math.min(1, (y - top) / height) : 0);
}
