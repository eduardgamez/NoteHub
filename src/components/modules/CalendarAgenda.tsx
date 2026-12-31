import { SlidingSet } from '../SlidingSet';
import { t } from '../../i18n';
import { Fragment, useState, type CSSProperties, type MouseEvent, type Ref } from 'react';
import { Bell, Check, ChevronDown } from 'lucide-react';
import { addDays, capital, eventsOn, format, monday, progressText, sameDay, time, weekdays } from '../../lib/dates';
import { atHour, hourAt } from '../../lib/doubleTap';
import { eventDone, isAllDayReminder, reminderDate, reminderDone } from '../../lib/reminderTime';
import type { CalendarEvent, ChecklistEntry, Task } from '../../types';

interface AgendaProps {
  /** Pixels in an hour of the day view, which two fingers change. */
  hourHeight?: number;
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
export function DayAgenda({ hourHeight = 46, lifted, day, now, events, tasks, onOpenEvent, onOpenTask, onUpdateEvent, onUpdateTask, scroller, onTap }: AgendaProps) {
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
        {open === item.id && <TaskList items={item.checklist} onTick={(id) => tick(item, id)} />}
      </div>
    </div>;
  const nothing = `${t('Nada para')} ${sameDay(day, now) ? t('hoy') : t('este día')}`;
  if (!scroller) return <div className="agenda">
    {items.map((item, index) => <Fragment key={item.id}>{index === nowIndex && nowLine}{row(item)}</Fragment>)}
    {nowIndex === items.length && items.length > 0 && nowLine}
    {!items.length && <p className="empty-note">{nothing}.</p>}
  </div>;

  const allDay = items.filter((item) => item.allDay), timed = items.filter((item) => !item.allDay);
  const minutes = sameDay(day, now) ? now.getHours() * 60 + now.getMinutes() : -1;
  // Pixels as minutes: what looks thin or on top of something else depends on the zoom.
  const span = (pixels: number) => pixels / hourHeight * 60;
  const boxes = timed.flatMap((item) => {
    if (item.kind !== 'event') return [];
    const from = minuteOf(new Date(item.at)), end = new Date(item.event.end);
    const to = sameDay(end, day) ? minuteOf(end) : 24 * 60;
    return [{ item, from, to, until: Math.max(to, from + span(20)) }];
  });
  const bells = timed.flatMap((item) => {
    if (item.kind !== 'task') return [];
    const at = minuteOf(new Date(item.at));
    return [{ item, at, from: at - span(13), until: at + span(13) }];
  });
  const lanes = sideBySide(boxes), bellLanes = sideBySide(bells);
  const slot = (item: typeof items[number]) => `agenda-slot ${open === item.id ? 'open' : ''} ${lifted === `${item.kind}:${item.id}` ? 'held' : ''}`;
  const drop = (item: typeof items[number]) => <TaskDrop title={item.title} items={item.checklist} open={open === item.id} onOpen={(next) => setOpen(next ? item.id : null)} onTick={(id) => tick(item, id)} />;
  const top = (minute: number) => `calc(var(--hour-h) * ${minute / 60})`;
  return <>
    {allDay.length > 0 && <div className="agenda agenda-all-day" data-day={day.getTime()} data-all-day="1">{allDay.map(row)}</div>}
    <div ref={scroller} data-day={day.getTime()} className="agenda agenda-hours" onClick={(event) => { if (open && !(event.target as Element).closest('.agenda-slot')) setOpen(null); onTap?.(event, atHour(day, hourAt(event.currentTarget, event.clientY))); }} role="region" aria-label={timed.length ? t('Día') : nothing}>
      <div className="agenda-grid" style={{ '--hour-h': `${hourHeight}px` } as CSSProperties}>
        {Array.from({ length: 25 }, (_, hour) => <div key={hour} data-hour={hour} className="agenda-hour">
          <div className="agenda-hour-label" aria-hidden="true"><span className={minutes >= 0 && Math.abs(minutes - hour * 60) < span(17) ? 'covered' : ''}>{String(hour).padStart(2, '0')}:00</span></div>
          {hourHeight >= 90 && hour < 24 && <div className="agenda-hour-label half" aria-hidden="true"><span className={minutes >= 0 && Math.abs(minutes - hour * 60 - 30) < span(17) ? 'covered' : ''}>{String(hour).padStart(2, '0')}:30</span></div>}
        </div>)}
        {minutes >= 0 && <div className="agenda-now to-scale" aria-hidden="true" style={{ top: top(minutes) }}><span>{time(now)}</span></div>}
        <div className="agenda-track">
          {boxes.map(({ item, from, to }, index) => <div key={item.id} data-cal={`event:${item.id}`} className={slot(item)}
            style={{ top: top(from), height: `max(20px, ${top(to - from)})`, left: `${lanes[index].lane / lanes[index].of * 100}%`, width: `calc(${100 / lanes[index].of}% - 3px)` }}>
            <button type="button" className={`calendar-event ${item.event.color} ${to - from < span(38) ? 'short' : ''} ${item.checklist.length ? 'with-tasks' : ''} ${item.done ? 'done' : ''}`} aria-label={t`Evento: ${item.title}`} onClick={(click) => onOpenEvent(item.event, click.currentTarget)}>
              <strong>{item.title}</strong><span>{item.label} – {time(new Date(item.event.end))}</span><EventTasks items={item.checklist} room={(to - from) / 60 * hourHeight - 48} />
            </button>
            {drop(item)}
          </div>)}
          {bells.map(({ item, at, from, until }, index) => {
            // Over an event it keeps to the right half, so both can be read.
            const start = boxes.some((box) => box.from < until && box.until > from) ? 50 : 0, share = (100 - start) / bellLanes[index].of;
            const line = `clamp(13px, ${top(at)}, calc(100% - 13px))`;
            return <Fragment key={item.id}><i className={`calendar-reminder-line ${item.done ? 'done' : ''}`} style={{ top: line }} />
              <div data-cal={`task:${item.id}`} className={`${slot(item)} bell-slot`} style={{ top: `calc(${line} - 13px)`, left: `${start + bellLanes[index].lane * share}%`, width: `calc(${share}% - 4px)` }}>
                <button type="button" className={`calendar-reminder ${item.checklist.length ? 'with-tasks' : ''} ${item.done ? 'done' : ''}`} aria-label={t`Recordatorio: ${item.title}`} onClick={(click) => onOpenTask(item.task, click.currentTarget)}><Bell size={13} /><span>{item.title}</span></button>
                {drop(item)}
              </div></Fragment>;
          })}
        </div>
      </div>
    </div>
  </>;
}

const minuteOf = (date: Date) => date.getHours() * 60 + date.getMinutes();
/** Things that coincide share the width: which column each one takes, and out of how many. Expects them by start. */
function sideBySide(spans: Array<{ from: number; until: number }>) {
  const result: Array<{ lane: number; of: number }> = [];
  let ends: number[] = [], first = 0;
  spans.forEach(({ from, until }, index) => {
    if (ends.length && ends.every((end) => end <= from)) { ends = []; first = index; }
    const free = ends.findIndex((end) => end <= from), lane = free < 0 ? ends.length : free;
    ends[lane] = until;
    result.push({ lane, of: 0 });
    for (let each = first; each <= index; each++) result[each].of = ends.length;
  });
  return result;
}

function TaskList({ items, onTick }: { items: ChecklistEntry[]; onTick: (id: string) => void }) {
  return <div className="agenda-tasks">{items.map((entry) => <button type="button" role="checkbox" aria-checked={entry.done} key={entry.id} onClick={() => onTick(entry.id)}><i>{entry.done && <Check size={15} strokeWidth={2.6} />}</i><span>{entry.text}</span></button>)}</div>;
}

/** The arrow of something in the grid of hours. Its list opens over the hours below, which stay where they are. */
export function TaskDrop({ title, items, open, small, onOpen, onTick }: { title: string; items: ChecklistEntry[]; open: boolean; small?: boolean; onOpen: (open: boolean) => void; onTick: (id: string) => void }) {
  const [right, setRight] = useState(false);
  if (!items.length) return null;
  return <>
    <button type="button" className={`agenda-toggle ${small ? 'small' : ''}`} aria-expanded={open} aria-label={`${title}: ${progressText(items)}`} onClick={(event) => {
      const slot = event.currentTarget.closest('.agenda-slot')?.getBoundingClientRect();
      // Near the right edge it grows to the left.
      if (slot) setRight(slot.left + 260 > window.innerWidth);
      onOpen(!open);
    }}>{!small && `${items.filter((entry) => entry.done).length}/${items.length}`}<ChevronDown size={15} /></button>
    {open && <div className={`agenda-drop ${right ? 'right' : ''}`} onClick={(event) => event.stopPropagation()}><TaskList items={items} onTick={onTick} /></div>}
  </>;
}

/** An event's tasks, as many as fit in the pixels it has left. */
export function EventTasks({ items, room }: { items: ChecklistEntry[]; room: number }) {
  const shown = items.slice(0, Math.max(0, Math.floor(room / 19)));
  return shown.length ? <span className="event-tasks">{shown.map((entry) => <span key={entry.id} className={entry.done ? 'done' : ''}><i>{entry.done && <Check size={10} strokeWidth={3} />}</i>{entry.text}</span>)}</span> : null;
}

export function WeekStrip({ day, now, busy, onPick }: { day: Date; now: Date; busy: (day: Date) => 'event' | 'reminder' | undefined; onPick: (day: Date) => void }) {
  const start = monday(day);
  return <SlidingSet mark="strong" className="week-strip">{weekdays.map((label, index) => { const date = addDays(start, index); return <button type="button" key={index} data-day={date.getTime()} className={`${sameDay(date, day) ? 'active' : ''} ${sameDay(date, now) ? 'today' : ''}`} aria-label={capital(format(date, { weekday: 'long', day: 'numeric' }))} aria-pressed={sameDay(date, day)} onClick={() => onPick(date)}><span>{label}</span><strong>{date.getDate()}</strong><i className={busy(date)}>{busy(date) === 'reminder' && <Bell size={10} />}</i></button>; })}</SlidingSet>;
}
