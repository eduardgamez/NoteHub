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
export const eventsOn = (events: CalendarEvent[], day: Date) => events.filter((event) => sameDay(new Date(event.start), day)).sort((a, b) => a.start.localeCompare(b.start));
export const progressText = (items: Array<{ done: boolean }>) => `${items.filter((item) => item.done).length} ${t('de')} ${items.length} ${items.length === 1 ? t('tarea') : t('tareas')}`;
