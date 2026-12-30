import type { CalendarEvent, ChecklistEntry, Task } from '../types';
import { isAllDayReminder } from '../lib/reminderTime';

const time = (value: string) => new Date(value).getTime();
const readable = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(time(value));
const given = (payload: Record<string, unknown>, key: string) => payload[key] !== undefined && payload[key] !== null;

/** Items that keep their text keep their tick too. */
function checklistFrom(value: unknown, current: ChecklistEntry[]): ChecklistEntry[] | null {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) return null;
  const left = [...current];
  return (value as string[]).map((text) => text.trim()).filter(Boolean).map((text) => {
    const index = left.findIndex((item) => item.text.trim() === text);
    return index >= 0 ? left.splice(index, 1)[0] : { id: crypto.randomUUID(), text, done: false };
  });
}

/** Applies only the fields the AI sent. Returns null if any of them is not usable, or if nothing would change. */
export function updatedEvent(event: CalendarEvent, payload: Record<string, unknown>): CalendarEvent | null {
  const next = { ...event };
  if (given(payload, 'title')) { if (typeof payload.title !== 'string' || !payload.title.trim()) return null; next.title = payload.title.trim(); }
  if (given(payload, 'start')) { if (!readable(payload.start)) return null; next.start = new Date(payload.start).toISOString(); }
  if (given(payload, 'end')) { if (!readable(payload.end)) return null; next.end = new Date(payload.end).toISOString(); }
  // Moving only the start keeps the duration.
  else if (given(payload, 'start')) next.end = new Date(time(next.start) + time(event.end) - time(event.start)).toISOString();
  if (time(next.end) <= time(next.start)) return null;
  if (given(payload, 'notes')) { if (typeof payload.notes !== 'string') return null; next.notes = payload.notes.trim() || undefined; }
  if (given(payload, 'checklist')) { const checklist = checklistFrom(payload.checklist, event.checklist ?? []); if (!checklist) return null; next.checklist = checklist; }
  return JSON.stringify(next) === JSON.stringify(event) ? null : next;
}

export function updatedTask(task: Task, payload: Record<string, unknown>): Task | null {
  const next = { ...task };
  if (given(payload, 'title')) { if (typeof payload.title !== 'string' || !payload.title.trim()) return null; next.title = payload.title.trim(); }
  if (payload.due === '') next.due = undefined;
  else if (given(payload, 'due')) { if (!readable(payload.due)) return null; next.due = isAllDayReminder({ due: payload.due }) ? payload.due : new Date(payload.due).toISOString(); }
  if (given(payload, 'done')) { if (typeof payload.done !== 'boolean') return null; next.done = payload.done; }
  if (given(payload, 'checklist')) { const checklist = checklistFrom(payload.checklist, task.checklist); if (!checklist) return null; next.checklist = checklist; }
  return JSON.stringify(next) === JSON.stringify(task) ? null : next;
}
