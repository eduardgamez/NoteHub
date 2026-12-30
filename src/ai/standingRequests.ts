import type { CalendarEvent, PendingProposal, PersonalProfile } from '../types';
import { localDateText } from './currentTime';
import { memoryLines } from './memoryReview';
import type { ProviderProposal } from './provider';

// A standing request is an ordinary memory line, such as "Encargo hasta el 28 de mayo de 2027: crear cada semana…".
// Its events are ordinary events; nothing else in the app knows about it.
export const hasStandingRequests = (profile: PersonalProfile) => memoryLines(profile).some((line) => /^encargo\b/i.test(line.text));

/** Events are prepared until the end of next week, so the calendar is never filled months ahead. */
export function preparedUntil(now: Date): Date {
  const daysToSunday = (7 - now.getDay()) % 7;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysToSunday + 7, 23, 59);
}

export function standingRequestContext(events: CalendarEvent[], now: Date): Array<{ id: string; type: string; content: string }> {
  const until = preparedUntil(now);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const listed = events.filter((event) => new Date(event.end) >= today && new Date(event.start) <= until)
    .sort((a, b) => a.start.localeCompare(b.start)).map((event) => `${event.title}: ${localDateText(event.start)} to ${localDateText(event.end)}`);
  return [
    { id: 'create-until', type: 'date', content: localDateText(until.toISOString()) },
    { id: 'calendar', type: 'calendar-events', content: listed.join('\n') || '(no events in this period)' },
  ];
}

const minute = (value: unknown) => Math.floor(new Date(String(value)).getTime() / 60_000);
const name = (value: unknown) => String(value).trim().toLocaleLowerCase();

/** Leaves out events that exist or were already proposed: one the user rejected or deleted must not come back every day. */
export function missingEvents(proposals: ProviderProposal[], events: CalendarEvent[], earlier: PendingProposal[], now: Date): Array<{ title: string; start: string; end: string; projectId?: string }> {
  const until = preparedUntil(now).getTime();
  const taken = [...events, ...earlier.filter((item) => item.kind === 'calendar.create').map((item) => item.payload as { title: unknown; start: unknown; end: unknown })]
    .map((item) => ({ title: name(item.title), start: minute(item.start), end: minute(item.end) }));
  return proposals.flatMap(({ kind, payload }) => {
    const { title, start, end, projectId } = payload ?? {};
    if (kind !== 'calendar.create' || typeof title !== 'string' || !title.trim() || typeof start !== 'string' || typeof end !== 'string') return [];
    const item = { title: name(title), start: minute(start), end: minute(end) };
    const time = new Date(start).getTime();
    if (!(item.end > item.start) || time < now.getTime() || time > until) return [];
    if (taken.some((other) => other.start === item.start && (other.title === item.title || other.end === item.end))) return [];
    taken.push(item);
    return [{ title: title.trim(), start, end, ...(typeof projectId === 'string' ? { projectId } : {}) }];
  });
}

/** When a proposed event takes place, in the words the user sees. */
export function eventTime(start: string, end: string): string {
  const time = (value: string) => new Date(value).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  return `${new Date(start).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}, ${time(start)}–${time(end)}`;
}
