import { locale } from '../i18n';
import type { CalendarEvent, PendingProposal, PersonalProfile } from '../types';
import { localDateText } from './currentTime';
import { preparedUntil } from './assistantSettings';
import { memoryLines } from './memoryReview';
import type { ProviderProposal } from './provider';

// A standing request is an ordinary memory line, such as "Encargo hasta el 28 de mayo de 2027: crear cada semana…".
// Its events are ordinary events; nothing else in the app knows about it.
export const hasStandingRequests = (profile: PersonalProfile) => memoryLines(profile).some((line) => /^encargo\b/i.test(line.text));

export function standingRequestContext(events: CalendarEvent[], now: Date, weeks?: number): Array<{ id: string; type: string; content: string }> {
  const until = preparedUntil(now, weeks);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const listed = events.filter((event) => new Date(event.end) >= today && new Date(event.start) <= until)
    .sort((a, b) => a.start.localeCompare(b.start)).map((event) => `${event.title}: ${localDateText(event.start)} to ${localDateText(event.end)}`);
  return [
    { id: 'calendar', type: 'calendar-events', content: listed.join('\n') || '(no events in this period)' },
  ];
}

/** Things the user keeps adding by hand on the same weekday and time, and that are about to run out. */
export function repeatingEvents(events: CalendarEvent[], now: Date, weeks?: number): string[] {
  const DAY = 86_400_000, WEEKS_SEEN = 3;
  const groups = new Map<string, { title: string; label: string; starts: Set<number> }>();
  for (const event of events) {
    const start = new Date(event.start), end = new Date(event.end);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start.getTime() < now.getTime() - 70 * DAY) continue;
    const time = (date: Date) => `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
    const label = `${start.toLocaleDateString('en-US', { weekday: 'long' })} ${time(start)}-${time(end)}`;
    const key = `${name(event.title)}|${label}`;
    const group = groups.get(key) ?? { title: event.title.trim(), label, starts: new Set<number>() };
    group.starts.add(start.getTime()); groups.set(key, group);
  }
  const until = preparedUntil(now, weeks).getTime();
  return [...groups.values()].filter(({ starts }) => {
    const last = Math.max(...starts);
    return starts.size >= WEEKS_SEEN && last >= now.getTime() - 7 * DAY && last <= until;
  }).slice(0, 10).map(({ title, label, starts }) => `${title}: ${label}, last one ${localDateText(new Date(Math.max(...starts)).toISOString())}`);
}

/** Goes with the review and with a chat answer that reads the calendar, so the AI can offer to take over a routine. */
export function repeatingContext(events: CalendarEvent[], now: Date, weeks?: number) {
  const repeating = repeatingEvents(events, now, weeks);
  return repeating.length ? [{ id: 'repeating-events', type: 'repeating-events', content: repeating.join('\n') }] : [];
}

const minute = (value: unknown) => Math.floor(new Date(String(value)).getTime() / 60_000);
const name = (value: unknown) => String(value).trim().toLocaleLowerCase();

/** Leaves out events that exist or were already proposed: one the user rejected or deleted must not come back every day. */
export function missingEvents(proposals: ProviderProposal[], events: CalendarEvent[], earlier: PendingProposal[], now: Date, weeks?: number): Array<{ title: string; start: string; end: string; projectId?: string }> {
  const until = preparedUntil(now, weeks).getTime();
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
  const time = (value: string) => new Date(value).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return `${new Date(start).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}, ${time(start)}–${time(end)}`;
}
