import { SlidingSet } from '../SlidingSet';
import { t } from '../../i18n';
import { Fragment, useState, type MouseEvent, type Ref } from 'react';
import { Bell, Check, ChevronDown } from 'lucide-react';
import { addDays, capital, eventsOn, format, monday, progressText, sameDay, time, weekdays } from '../../lib/dates';
import { atHour, hourAt } from '../../lib/doubleTap';
import { eventDone, isAllDayReminder, reminderDate, reminderDone } from '../../lib/reminderTime';
import type { CalendarEvent, ChecklistEntry, Task } from '../../types';

interface AgendaProps {
  /** What is being held or moved, as `event:id` or `task:id`. */
  lifted?: string;
  day: Date; now: Date; events: CalendarEvent[]; tasks: Task[];
  onOpenEvent: (event: CalendarEvent, element: HTMLElement) => void; onOpenTask: (task: Task, element: HTMLElement) => void;
  onUpdateEvent: (event: CalendarEvent) => void; onUpdateTask: (task: Task) => void;
  /** Given for the day view: its 24 hours scroll in here, under whatever lasts all day. */
  scroller?: Ref<HTMLDivElement>;
  /** A tap on those hours, with the time it falls on. */
  onTap?: (event: MouseEvent<HTMLElement>, at: Date) => void;
}

/** One day as a list, for phones. */
export function DayAgenda({ lifted, day, now, events, tasks, onOpenEvent, onOpenTask, onUpdateEvent, onUpdateTask, scroller, onTap }: AgendaProps) {
  const [open, setOpen] = useState<string | null>(null);
  const items = [
    ...tasks.filter((task) => sameDay(reminderDate(task.due!), day)).map((task) => ({ id: task.id, kind: 'task' as const, task, title: task.title, allDay: isAllDayReminder(task), at: isAllDayReminder(task) ? 0 : reminderDate(task.due!).getTime(), label: isAllDayReminder(task) ? t('Todo el día') : time(reminderDate(task.due!)), done: reminderDone(task, now), checklist: task.checklist })),
    ...eventsOn(events, day).map((event) => ({ id: event.id, kind: 'event' as const, event, title: event.title, allDay: false, at: new Date(event.start).getTime(), label: time(new Date(event.start)), done: eventDone(event, now), checklist: event.checklist ?? [] })),
  ].sort((a, b) => a.at - b.at);
  const nowIndex = sameDay(day, now) ? items.filter((item) => item.at <= now.getTime()).length : -1;
  const nowLine = <div className="agenda-now" aria-hidden="true"><span>{time(now)}</span></div>;
  const tick = (item: typeof items[number], id: string) => {
    const checklist = (list: ChecklistEntry[]) => list.map((entry) => entry.id === id ? { ...entry, done: !entry.done } : entry);
    if (item.kind === 'event') onUpdateEvent({ ...item.event, checklist: checklist(item.checklist) });
    else { const next = { ...item.task, checklist: checklist(item.checklist) }; onUpdateTask({ ...next, done: reminderDone(next, now) }); }
  };
  const row = (item: typeof items[number]) => <div key={item.id} data-cal={`${item.kind}:${item.id}`} className={`agenda-item ${item.kind === 'event' ? `agenda-event ${item.event.color}` : ''} ${item.done ? 'done' : ''} ${lifted === `${item.kind}:${item.id}` ? 'held' : ''}`}>
      <span className="agenda-time">{item.label}</span>
      {item.kind === 'task' && <Bell className="agenda-bell" size={16} />}
      <div>
        <button type="button" className="agenda-open" aria-label={`${item.kind === 'event' ? t('Evento') : t('Recordatorio')}: ${item.title}`} onClick={(click) => item.kind === 'event' ? onOpenEvent(item.event, click.currentTarget) : onOpenTask(item.task, click.currentTarget)}><strong>{item.title}</strong>{item.kind === 'event' && <small>{t('hasta las')} {time(new Date(item.event.end))}</small>}</button>
        {item.checklist.length > 0 && <button type="button" className="agenda-progress" aria-expanded={open === item.id} onClick={() => setOpen(open === item.id ? null : item.id)}>{progressText(item.checklist)}<ChevronDown size={16} /></button>}
        {open === item.id && <div className="agenda-tasks">{item.checklist.map((entry) => <button type="button" role="checkbox" aria-checked={entry.done} key={entry.id} onClick={() => tick(item, entry.id)}><i>{entry.done && <Check size={15} strokeWidth={2.6} />}</i><span>{entry.text}</span></button>)}</div>}
      </div>
    </div>;
  const nothing = `${t('Nada para')} ${sameDay(day, now) ? t('hoy') : t('este día')}`;
  if (!scroller) return <div className="agenda">
    {items.map((item, index) => <Fragment key={item.id}>{index === nowIndex && nowLine}{row(item)}</Fragment>)}
    {nowIndex === items.length && items.length > 0 && nowLine}
    {!items.length && <p className="empty-note">{nothing}.</p>}
  </div>;

  const allDay = items.filter((item) => item.allDay), timed = items.filter((item) => !item.allDay);
  const inHour = (hour: number) => timed.filter((item) => new Date(item.at).getHours() === hour);
  const minutes = sameDay(day, now) ? now.getHours() * 60 + now.getMinutes() : -1, nowHour = Math.floor(minutes / 60);
  // An hour with nothing in it is drawn to scale, so the line can fall on a label: its own or the next one.
  const lineToScale = minutes >= 0 && !inHour(nowHour).length;
  return <>
    {allDay.length > 0 && <div className="agenda agenda-all-day" data-day={day.getTime()} data-all-day="1">{allDay.map(row)}</div>}
    <div ref={scroller} data-day={day.getTime()} className="agenda agenda-hours" onClick={(event) => onTap?.(event, atHour(day, hourAt(event.currentTarget, event.clientY)))} role="region" aria-label={timed.length ? t('Día') : nothing}>
      {Array.from({ length: 25 }, (_, hour) => {
        const list = inHour(hour), before = list.filter((item) => item.at <= now.getTime()).length;
        const covered = (lineToScale && Math.abs(minutes - hour * 60) < 22) || (list.length > 0 && new Date(list[0].at).getMinutes() === 0);
        return <div key={hour} data-hour={hour} className={`agenda-hour ${list.length ? 'filled' : ''}`}>
          <div className="agenda-hour-label" aria-hidden="true"><span className={covered ? 'covered' : ''}>{String(hour).padStart(2, '0')}:00</span></div>
          {list.map((item, index) => <Fragment key={item.id}>{hour === nowHour && index === before && nowLine}{row(item)}</Fragment>)}
          {hour === nowHour && list.length > 0 && before === list.length && nowLine}
          {hour === nowHour && lineToScale && <div className="agenda-now to-scale" aria-hidden="true" style={{ top: `${minutes % 60 / 60 * 100}%` }}><span>{time(now)}</span></div>}
        </div>;
      })}
    </div>
  </>;
}

export function WeekStrip({ day, now, busy, onPick }: { day: Date; now: Date; busy: (day: Date) => 'event' | 'reminder' | undefined; onPick: (day: Date) => void }) {
  const start = monday(day);
  return <SlidingSet mark="strong" className="week-strip">{weekdays.map((label, index) => { const date = addDays(start, index); return <button type="button" key={index} data-day={date.getTime()} className={`${sameDay(date, day) ? 'active' : ''} ${sameDay(date, now) ? 'today' : ''}`} aria-label={capital(format(date, { weekday: 'long', day: 'numeric' }))} aria-pressed={sameDay(date, day)} onClick={() => onPick(date)}><span>{label}</span><strong>{date.getDate()}</strong><i className={busy(date)}>{busy(date) === 'reminder' && <Bell size={10} />}</i></button>; })}</SlidingSet>;
}
