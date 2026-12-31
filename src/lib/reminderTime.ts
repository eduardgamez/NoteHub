import type { CalendarEvent, Task } from '../types';

export function isAllDayReminder(task: Pick<Task, 'due'>): boolean { return /^\d{4}-\d{2}-\d{2}$/.test(task.due ?? ''); }
export function reminderDate(due: string): Date { return /^\d{4}-\d{2}-\d{2}$/.test(due) ? new Date(`${due}T00:00:00`) : new Date(due); }
export function reminderDone(task: Task, now = new Date()): boolean {
  if (!task.reminder) return task.done;
  if (!task.due) return false;
  const deadline = reminderDate(task.due);
  if (isAllDayReminder(task)) deadline.setDate(deadline.getDate() + 1);
  return !Number.isNaN(deadline.getTime()) && now.getTime() >= deadline.getTime();
}

export function eventDone(event: Pick<CalendarEvent, 'end'>, now = new Date()): boolean {
  const end = new Date(event.end).getTime();
  return Number.isFinite(end) && now.getTime() >= end;
}

export const DAY_BEFORE = 1440;
export const alertChoices = [0, 5, 10, 15, 30, 60, DAY_BEFORE];
/** When the iPhone tells about an event. The day before is at the same time, also when the clocks change. */
export function eventNotice(event: Pick<CalendarEvent, 'start' | 'alert'>): Date {
  const notice = new Date(event.start);
  if (event.alert === DAY_BEFORE) notice.setDate(notice.getDate() - 1); else notice.setTime(notice.getTime() - (event.alert ?? 0) * 60000);
  return notice;
}
