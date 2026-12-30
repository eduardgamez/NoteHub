import type { AIContextItem } from './provider';

const pad = (value: number) => String(value).padStart(2, '0');

/** ISO date and time with the device's own offset, e.g. 2026-12-30T13:10+01:00. */
export function localISO(date: Date): string {
  const offset = -date.getTimezoneOffset();
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}

/** Saved dates are UTC; the AI must read the hours the user sees. Date-only and unreadable values stay as they are. */
export function localDateText(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : localISO(date);
}

export function currentTimeContext(now: Date): AIContextItem {
  return { id: 'current-time', type: 'current-time', content: `Now: ${localISO(now)} (${now.toLocaleDateString('en-US', { weekday: 'long' })}), time zone ${Intl.DateTimeFormat().resolvedOptions().timeZone}. This is the user's local time. Use it for "today", "tomorrow", "next Monday" and to tell what is already past. Workspace dates are supplied in local time; write proposal dates in local time with the correct offset for that date, never in UTC.` };
}
