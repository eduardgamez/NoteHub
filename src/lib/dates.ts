import { language, locale, t } from '../i18n';
import type { CalendarEvent } from '../types';

export function sameDay(a: Date, b: Date) { return a.toDateString() === b.toDateString(); }
export function addDays(date: Date, days: number) { const next = new Date(date); next.setDate(next.getDate() + days); return next; }
export function monday(date: Date) {
  const result = new Date(date); result.setHours(0, 0, 0, 0);
  result.setDate(result.getDate() - ((result.getDay() + 6) % 7));
  return result;
}
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const format = (date: Date, options: Intl.DateTimeFormatOptions) => date.toLocaleDateString(locale, options);
export const time = (date: Date) => date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
const letters = language === 'en' ? 'MTWTFSS' : 'LMXJVSD';
export const weekdays = [...letters];
/** The six weeks that a month table shows. */
export function monthDays(cursor: Date) { const start = monday(new Date(cursor.getFullYear(), cursor.getMonth(), 1)); return Array.from({ length: 42 }, (_, index) => addDays(start, index)); }
/** Whether an event takes place on a day, also when it began before. One that ends at midnight does not reach the next day. */
export function eventOn(event: Pick<CalendarEvent, 'start' | 'end'>, day: Date) {
  const start = new Date(event.start), from = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  return sameDay(start, day) || start < from && new Date(event.end) > from;
}
/** Minutes of a day that an event fills, and the attribute that says it began before, which moving it needs. */
export function partOn(event: Pick<CalendarEvent, 'start' | 'end'>, day: Date) {
  const start = new Date(event.start), end = new Date(event.end), minute = (date: Date) => date.getHours() * 60 + date.getMinutes();
  const before = !sameDay(start, day);
  return { from: before ? 0 : minute(start), to: sameDay(end, day) ? minute(end) : 24 * 60, shown: before ? new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime() : undefined };
}
export const eventsOn = (events: CalendarEvent[], day: Date) => events.filter((event) => eventOn(event, day)).sort((a, b) => a.start.localeCompare(b.start));
export const progressText = (items: Array<{ done: boolean }>) => `${items.filter((item) => item.done).length} ${t('de')} ${items.length} ${items.length === 1 ? t('tarea') : t('tareas')}`;
