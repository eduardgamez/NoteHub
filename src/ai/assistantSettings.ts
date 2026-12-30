import type { AssistantState, CalendarEvent, Task } from '../types';
import { localISO } from './currentTime';
import { localDay } from './memoryReview';

export const DEFAULT_WEEKS_AHEAD = 2;
export const DEFAULT_CLEANUP_DAYS = 7;
const KEEP_PAST_DAYS = 7;
const DAY = 86_400_000;

export const weeksAhead = (assistant?: AssistantState) => assistant?.weeksAhead ?? DEFAULT_WEEKS_AHEAD;
export const cleanupEveryDays = (assistant?: AssistantState) => assistant?.cleanupEveryDays ?? DEFAULT_CLEANUP_DAYS;

/** Events of standing requests are prepared until the Sunday that ends this many weeks after the current one. */
export function preparedUntil(now: Date, weeks = DEFAULT_WEEKS_AHEAD): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + (7 - now.getDay()) % 7 + 7 * weeks, 23, 59);
}

/** What the user chose, as the model returns it. Zero turns the cleanup off. */
export function validSettings(value: unknown): Pick<AssistantState, 'weeksAhead' | 'cleanupEveryDays'> {
  if (typeof value !== 'object' || value === null) return {};
  const { weeksAhead: weeks, cleanupEveryDays: days } = value as Record<string, unknown>;
  const whole = (item: unknown, min: number, max: number): item is number => Number.isInteger(item) && (item as number) >= min && (item as number) <= max;
  return { ...(whole(weeks, 1, 12) ? { weeksAhead: weeks } : {}), ...(whole(days, 0, 365) ? { cleanupEveryDays: days } : {}) };
}

/** A repeating thing the model offered to prepare, kept so that it is offered only once. */
export function withSuggestion(assistant: AssistantState | undefined, topic: unknown): Partial<AssistantState> {
  const text = typeof topic === 'string' ? topic.trim().slice(0, 120) : '';
  return text ? { suggested: [...(assistant?.suggested ?? []).filter((item) => item !== text), text].slice(-20) } : {};
}

/** Dates grouped by weekday: models miscount weekdays now and then, and a class would land on the wrong day. */
function weekdayDates(now: Date, until: Date): string {
  const dates = new Map<string, string[]>();
  for (let day = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12); day <= until; day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1, 12)) {
    const name = day.toLocaleDateString('en-US', { weekday: 'long' });
    dates.set(name, [...(dates.get(name) ?? []), localDay(day)]);
  }
  return [...dates].map(([name, days]) => `${name}: ${days.join(', ')}`).join('\n');
}

export function assistantContext(assistant: AssistantState | undefined, now: Date): { id: string; type: string; content: string } {
  const cleanup = cleanupEveryDays(assistant);
  return { id: 'assistant-settings', type: 'assistant-settings', content: [
    `weeksAhead: ${weeksAhead(assistant)}${assistant?.weeksAhead === undefined ? ' (default)' : ''}`,
    `create-until: ${localISO(preparedUntil(now, weeksAhead(assistant)))}`,
    `cleanupEveryDays: ${cleanup}${assistant?.cleanupEveryDays === undefined ? ' (default)' : ''}${cleanup ? '' : ' (off)'}`,
    `Dates of each weekday:\n${weekdayDates(now, preparedUntil(now, weeksAhead(assistant) + 2))}`,
    `already offered: ${assistant?.suggested?.join('; ') || '(none)'}`,
  ].join('\n') };
}

/** One question a day at most, so they never pile up. */
export const mayAskToday = (assistant: AssistantState | undefined, now: Date) => !assistant?.lastQuestionAt || localDay(new Date(assistant.lastQuestionAt)) !== localDay(now);

const pastLimit = (now: number) => now - KEEP_PAST_DAYS * DAY;
const dueTime = (due: string) => /^\d{4}-\d{2}-\d{2}$/.test(due) ? new Date(`${due}T23:59:59`).getTime() : new Date(due).getTime();

/** Events that ended and reminders that were due over a week ago. A task still to be done is never old. */
export function oldItems(events: CalendarEvent[], tasks: Task[], now: number): { events: CalendarEvent[]; tasks: Task[] } {
  const limit = pastLimit(now);
  return {
    events: events.filter((event) => new Date(event.end).getTime() < limit).sort((a, b) => a.start.localeCompare(b.start)),
    tasks: tasks.filter((task) => task.due && (task.reminder || task.done) && dueTime(task.due) < limit).sort((a, b) => a.due!.localeCompare(b.due!)),
  };
}

export function cleanupDue(assistant: AssistantState | undefined, now: Date): boolean {
  const days = cleanupEveryDays(assistant);
  if (!days) return false;
  if (!assistant?.lastCleanupAt) return true;
  const last = new Date(assistant.lastCleanupAt);
  return now >= new Date(last.getFullYear(), last.getMonth(), last.getDate() + days);
}
