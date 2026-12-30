import { SlidingSet } from '../SlidingSet';
import { t } from '../../i18n';
import { Fragment, useState } from 'react';
import { Bell, Check, ChevronDown } from 'lucide-react';
import { addDays, capital, eventsOn, format, monday, progressText, sameDay, time, weekdays } from '../../lib/dates';
import { eventDone, isAllDayReminder, reminderDate, reminderDone } from '../../lib/reminderTime';
import type { CalendarEvent, ChecklistEntry, Task } from '../../types';

interface AgendaProps {
  day: Date; now: Date; events: CalendarEvent[]; tasks: Task[];
  onOpenEvent: (event: CalendarEvent, element: HTMLElement) => void; onOpenTask: (task: Task, element: HTMLElement) => void;
  onUpdateEvent: (event: CalendarEvent) => void; onUpdateTask: (task: Task) => void;
  /** Whether a day with nothing in it shows its hours instead of only a line of text. */
  hours?: boolean;
}

const EMPTY_HOURS = 11;
/** The hours of a day with nothing in it, around the current time, so that it does not look unfinished. */
function EmptyHours({ day, now }: { day: Date; now: Date }) {
  const today = sameDay(day, now), minutes = now.getHours() * 60 + now.getMinutes();
  const first = today ? Math.min(Math.max(now.getHours() - 3, 0), 24 - EMPTY_HOURS) : 9;
  return <div className="agenda-hours" role="img" aria-label={`${t('Nada para')} ${today ? t('hoy') : t('este día')}`}>
    {Array.from({ length: EMPTY_HOURS + 1 }, (_, index) => first + index).map((hour) => <div key={hour} aria-hidden="true"><span className={today && Math.abs(minutes - hour * 60) < 22 ? 'covered' : ''}>{String(hour % 24).padStart(2, '0')}:00</span></div>)}
    {today && <div className="agenda-now" aria-hidden="true" style={{ top: `${(minutes / 60 - first) / (EMPTY_HOURS + 1) * 100}%` }}><span>{time(now)}</span></div>}
  </div>;
}

/** One day as a list, for phones. */
export function DayAgenda({ day, now, events, tasks, onOpenEvent, onOpenTask, onUpdateEvent, onUpdateTask, hours = false }: AgendaProps) {
  const [open, setOpen] = useState<string | null>(null);
  const items = [
    ...tasks.filter((task) => sameDay(reminderDate(task.due!), day)).map((task) => ({ id: task.id, kind: 'task' as const, task, title: task.title, at: isAllDayReminder(task) ? 0 : reminderDate(task.due!).getTime(), label: isAllDayReminder(task) ? t('Todo el día') : time(reminderDate(task.due!)), done: reminderDone(task, now), checklist: task.checklist })),
    ...eventsOn(events, day).map((event) => ({ id: event.id, kind: 'event' as const, event, title: event.title, at: new Date(event.start).getTime(), label: time(new Date(event.start)), done: eventDone(event, now), checklist: event.checklist ?? [] })),
  ].sort((a, b) => a.at - b.at);
  const nowIndex = sameDay(day, now) ? items.filter((item) => item.at <= now.getTime()).length : -1;
  const nowLine = <div className="agenda-now" aria-hidden="true"><span>{time(now)}</span></div>;
  const tick = (item: typeof items[number], id: string) => {
    const checklist = (list: ChecklistEntry[]) => list.map((entry) => entry.id === id ? { ...entry, done: !entry.done } : entry);
    if (item.kind === 'event') onUpdateEvent({ ...item.event, checklist: checklist(item.checklist) });
    else { const next = { ...item.task, checklist: checklist(item.checklist) }; onUpdateTask({ ...next, done: reminderDone(next, now) }); }
  };
  return <div className="agenda">
    {items.map((item, index) => <Fragment key={item.id}>
      {index === nowIndex && nowLine}
      <div className={`agenda-item ${item.done ? 'done' : ''}`}>
        <span className="agenda-time">{item.label}</span>
        {item.kind === 'event' ? <i className={`agenda-dot ${item.event.color}`} /> : <Bell className="agenda-bell" size={16} />}
        <div>
          <button type="button" className="agenda-open" aria-label={`${item.kind === 'event' ? t('Evento') : t('Recordatorio')}: ${item.title}`} onClick={(click) => item.kind === 'event' ? onOpenEvent(item.event, click.currentTarget) : onOpenTask(item.task, click.currentTarget)}><strong>{item.title}</strong>{item.kind === 'event' && <small>{t('hasta las')} {time(new Date(item.event.end))}</small>}</button>
          {item.checklist.length > 0 && <button type="button" className="agenda-progress" aria-expanded={open === item.id} onClick={() => setOpen(open === item.id ? null : item.id)}>{progressText(item.checklist)}<ChevronDown size={16} /></button>}
          {open === item.id && <div className="agenda-tasks">{item.checklist.map((entry) => <button type="button" role="checkbox" aria-checked={entry.done} key={entry.id} onClick={() => tick(item, entry.id)}><i>{entry.done && <Check size={15} strokeWidth={2.6} />}</i><span>{entry.text}</span></button>)}</div>}
        </div>
      </div>
    </Fragment>)}
    {nowIndex === items.length && items.length > 0 && nowLine}
    {!items.length && hours && <EmptyHours day={day} now={now} />}
    {!items.length && !hours && <p className="empty-note">{t('Nada para')} {sameDay(day, now) ? t('hoy') : t('este día')}.</p>}
  </div>;
}

export function WeekStrip({ day, now, busy, onPick }: { day: Date; now: Date; busy: (day: Date) => boolean; onPick: (day: Date) => void }) {
  const start = monday(day);
  return <SlidingSet mark="strong" className="week-strip">{weekdays.map((label, index) => { const date = addDays(start, index); return <button type="button" key={index} className={`${sameDay(date, day) ? 'active' : ''} ${sameDay(date, now) ? 'today' : ''}`} aria-label={capital(format(date, { weekday: 'long', day: 'numeric' }))} aria-pressed={sameDay(date, day)} onClick={() => onPick(date)}><span>{label}</span><strong>{date.getDate()}</strong><i className={busy(date) ? 'busy' : ''} /></button>; })}</SlidingSet>;
}
