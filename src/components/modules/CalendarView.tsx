import { TabHeader } from '../PageHeader';
import { movePage, SheetExit, stepAside } from '../../lib/pageMotion';
import { SlidingSet } from '../SlidingSet';
import { language, t } from '../../i18n';
import { useNotificationNavigation } from '../../native/navigation';
import { EditableTaskList } from './EditableTaskList';
import { alertChoices, DAY_BEFORE, eventDone, isAllDayReminder, reminderDate, reminderDone } from '../../lib/reminderTime';
import { addDays, capital, eventOn, eventsOn, format, monday, monthDays, partOn, progressText, sameDay, time, weekdays } from '../../lib/dates';
import { sideBySide, stepped } from '../../lib/lanes';
import { isTouchDevice, useNarrow } from '../../lib/responsive';
import { atHour, useDoubleTap } from '../../lib/doubleTap';
import { keepAboveKeyboard } from '../../native/keyboard';
import { HOME_EVENT, navigate } from '../../lib/navigate';
import { DayAgenda, EventTasks, TaskDrop, WeekStrip } from './CalendarAgenda';
import { useHourZoom } from '../../lib/pinchZoom';
import { movedEvent, movedTask, useCalendarItemMenu } from './CalendarItemMenu';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Bell, Check, ChevronLeft, ChevronRight, Search, Trash2, X } from 'lucide-react';
import { useWorkspace } from '../../store/useWorkspace';
import type { CalendarEvent, ChecklistEntry, Task } from '../../types';

type PopoverPosition = { id: string; x: number; y: number; anchorTop: number; maxHeight: number };

function popoverPosition(id: string, element: HTMLElement, width = 300): PopoverPosition {
  const rect = element.getBoundingClientRect();
  return { id, x: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)), y: rect.bottom + 8, anchorTop: rect.top, maxHeight: window.innerHeight * .82 };
}

type CalendarMode = 'day' | 'week' | 'month';
const modes: Array<[CalendarMode, string]> = [['day', t('Día')], ['week', t('Semana')], ['month', t('Mes')]];
/** The whole day in the day view. The week goes from eight to ten, stretched when something, or the current time, falls outside. */
function hourRange(events: CalendarEvent[], tasks: Task[], days: Date[], nowHour: number) {
  if (days.length === 1) return Array.from({ length: 24 }, (_, hour) => hour);
  // From six to midnight, and earlier when there is something earlier.
  let first = 6;
  const last = 24;
  if (days.some((day) => sameDay(day, new Date()))) first = Math.min(first, nowHour);
  const include = (date: Date) => { first = Math.min(first, date.getHours()); };
  for (const day of days) {
    for (const event of events) if (eventOn(event, day)) first = Math.min(first, Math.floor(partOn(event, day).from / 60));
    for (const task of tasks) if (!isAllDayReminder(task) && sameDay(reminderDate(task.due!), day)) include(reminderDate(task.due!));
  }
  return Array.from({ length: last - first }, (_, index) => index + first);
}

/** Opens the hours at the current time or, on another day, at the first thing in it or its middle. */
function revealHours(scroller: HTMLElement, day: boolean) {
  const top = (element: Element) => element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
  const line = scroller.querySelector('.calendar-now, .agenda-now');
  const items = day ? [...scroller.querySelectorAll('.agenda-track > .agenda-slot, .day-column > .agenda-slot')].map(top) : [];
  const noon = day && scroller.querySelector('[data-hour="12"]');
  const target = line ? top(line) : items.length ? Math.min(...items) : noon ? top(noon) : 0;
  scroller.scrollTop = Math.max(0, target - scroller.clientHeight / 3);
}

// Stable ref so the forced layout runs on mount and typing, not on every calendar re-render.
function fitTextarea(element: HTMLTextAreaElement | null) { if (element) { element.style.height = 'auto'; element.style.height = `${element.scrollHeight}px`; } }
// Moving the start carries the end along, so a new start never leaves an event that ends before it begins.
function moveStart<T extends { start: string; end: string }>(draft: T, start: string): T {
  const shifted = new Date(new Date(start).getTime() + new Date(draft.end).getTime() - new Date(draft.start).getTime());
  return Number.isNaN(shifted.getTime()) ? { ...draft, start } : { ...draft, start, end: localInputValue(shifted) };
}
function localInputValue(date: Date) { return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
// The saved tick wins over the draft's: it may have changed on the widget while the editor was open.
function liveChecklist(draft: ChecklistEntry[], saved: ChecklistEntry[] = []) { return draft.map((item) => { const stored = saved.find((entry) => entry.id === item.id); return stored ? { ...item, done: stored.done } : item; }); }

// What the editors open with.
function eventForm(event: CalendarEvent) {
  return { title: event.title, start: localInputValue(new Date(event.start)), end: localInputValue(new Date(event.end)), alert: event.alert ?? 0, checklist: structuredClone(event.checklist ?? []) };
}
function reminderForm(task: Task) {
  const due = task.due && !Number.isNaN(reminderDate(task.due).getTime()) ? localInputValue(reminderDate(task.due)) : '', allDay = isAllDayReminder(task);
  return { title: task.title, date: due.slice(0, 10), time: allDay ? '09:00' : due.slice(11, 16) || '09:00', allDay, checklist: structuredClone(task.checklist) };
}

/** To know whether something was written. Ticks do not count, because they are saved at once. */
function written(form: { checklist: ChecklistEntry[] }) { return JSON.stringify({ ...form, checklist: form.checklist.map((item) => ({ ...item, done: false })) }); }

export function CalendarView() {
  const narrow = useNarrow();
  const weekRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const notificationRequest = useNotificationNavigation((state) => state.request);
  const events = useWorkspace((state) => state.calendarEvents);
  const tasks = useWorkspace((state) => state.tasks);
  const updateEvent = useWorkspace((state) => state.updateEvent);
  const addEvent = useWorkspace((state) => state.addEvent);
  const addTask = useWorkspace((state) => state.addTask);
  const removeEvent = useWorkspace((state) => state.removeEvent);
  const removeTask = useWorkspace((state) => state.removeTask);
  const updateTask = useWorkspace((state) => state.updateTask);
  const [mode, setMode] = useState<CalendarMode>(() => narrow ? 'day' : 'week');
  const zoom = useHourZoom(rootRef, mode === 'week' ? 'week' : 'day');
  const hourHeight = zoom * (!narrow ? 54 : mode === 'week' ? 58 : 46);
  const [cursor, setCursor] = useState(new Date());
  const [openTasks, setOpenTasks] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [creationKind, setCreationKind] = useState<'event' | 'reminder'>('event');
  const [selectedTask, setSelectedTask] = useState<PopoverPosition | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<PopoverPosition | null>(null);
  const [eventDraft, setEventDraft] = useState({ title: '', start: '', end: '', alert: 0, checklist: [] as ChecklistEntry[] });
  const [creationTasks, setCreationTasks] = useState<ChecklistEntry[]>([]);
  const [creationAlert, setCreationAlert] = useState(0);
  const [creationAllDay, setCreationAllDay] = useState(false);
  const [opened, setOpened] = useState('');
  const taskPopoverRef = useRef<HTMLFormElement>(null);
  const creationRef = useRef<HTMLFormElement>(null);
  const [reminderDraft, setReminderDraft] = useState({ title: '', date: '', time: '09:00', allDay: false, checklist: [] as ChecklistEntry[] });
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = window.setInterval(refresh, 1000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);
  const [draft, setDraft] = useState(() => { const initialStart = new Date(); const initialEnd = new Date(initialStart.getTime() + 3600000); return { title: '', start: localInputValue(initialStart), end: localInputValue(initialEnd) }; });
  // Phones show about three days at a time out of two weeks; the rest is a swipe away.
  const days = useMemo(() => Array.from({ length: mode === 'day' ? 1 : narrow ? 14 : 7 }, (_, index) => addDays(mode === 'day' ? cursor : monday(cursor), index)), [cursor, mode, narrow]);
  const nowHour = now.getHours();
  const today = now.toDateString();
  // What has no day would be nowhere: it waits in today until it is given one.
  const datedTasks = useMemo(() => tasks.flatMap((task) => {
    if (!task.due) return task.done ? [] : [{ ...task, due: localInputValue(new Date(today)).slice(0, 10) }];
    return Number.isNaN(reminderDate(task.due).getTime()) ? [] : [task];
  }), [tasks, today]);
  /** Ticking something without a day does not give it one. */
  const tickTask = (task: Task) => { const next = { ...task, due: tasks.find((item) => item.id === task.id)?.due }; updateTask({ ...next, done: reminderDone(next, now) }); };
  const hours = useMemo(() => hourRange(events, datedTasks, days, nowHour), [events, datedTasks, days, nowHour]);
  const activeEvent = events.find((event) => event.id === selectedEvent?.id);
  const activeTask = tasks.find((task) => task.id === selectedTask?.id);

  useLayoutEffect(() => {
    const scroller = weekRef.current;
    if (!scroller || mode === 'month') return;
    const place = () => {
      if (narrow && mode === 'week') {
        const target = scroller.querySelector<HTMLElement>('.day-column.current') ?? scroller.querySelector<HTMLElement>('.day-column');
        const hoursWidth = scroller.querySelector<HTMLElement>('.time-column')?.offsetWidth ?? 0;
        if (target) scroller.scrollLeft = target.offsetLeft - hoursWidth;
      }
      revealHours(scroller, mode === 'day');
    };
    place();
    if (typeof ResizeObserver === 'undefined') return;
    // On launch the layout still moves: iOS gives the safe areas late, and synchronized events arrive. The hours follow until someone touches the screen.
    const observer = new ResizeObserver(place);
    observer.observe(scroller);
    scroller.querySelectorAll('.agenda-hour, .day-column').forEach((element) => observer.observe(element));
    const touched = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const;
    const stop = () => { observer.disconnect(); touched.forEach((name) => window.removeEventListener(name, stop, true)); };
    touched.forEach((name) => window.addEventListener(name, stop, { capture: true, passive: true }));
    return stop;
  }, [narrow, mode, cursor]);

  // The app stays open in the background: coming back later is opening it again, on the day it is by then.
  useEffect(() => {
    let left = 0;
    const visibility = () => {
      if (document.hidden) { left = Date.now(); return; }
      if (!left || Date.now() - left < 60000) return;
      const away = new Date(left);
      setNow(new Date());
      setCursor((current) => sameDay(current, away) ? new Date() : current);
    };
    document.addEventListener('visibilitychange', visibility);
    return () => document.removeEventListener('visibilitychange', visibility);
  }, []);

  useEffect(() => {
    if (!creating) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setCreating(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [creating]);

  // Whichever of the three windows is open, its fields and its button stay above the on-screen keyboard.
  const openWindow = creating ? 'creation' : selectedTask?.id ?? selectedEvent?.id;
  useEffect(() => {
    const form = creationRef.current ?? taskPopoverRef.current;
    if (openWindow && form) return keepAboveKeyboard(form, form.closest<HTMLElement>('.modal-backdrop') ?? form);
  }, [openWindow]);

  useLayoutEffect(() => {
    const position = selectedTask ?? selectedEvent;
    const form = taskPopoverRef.current;
    if (!position || !form) return;
    const place = () => {
      const bottom = window.innerHeight - (parseFloat(form.style.getPropertyValue('--keyboard-room')) || 0);
      const heightLimit = bottom * .82;
      form.style.maxHeight = `${heightLimit}px`;
      const height = form.offsetHeight;
      const belowFits = position.y + height <= bottom - 12;
      const aboveFits = position.anchorTop - height - 8 >= 12;
      const preferred = belowFits ? position.y : aboveFits ? position.anchorTop - height - 8 : position.y;
      form.style.top = `${Math.max(12, Math.min(preferred, bottom - height - 12))}px`;
      form.style.left = `${Math.max(12, Math.min(position.x, window.innerWidth - form.offsetWidth - 12))}px`;
    };
    place();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : undefined;
    observer?.observe(form);
    window.addEventListener('resize', place);
    // After --keyboard-room changes, which on closing takes a moment.
    let timer = 0;
    const keyboard = (event: Event) => { window.clearTimeout(timer); timer = window.setTimeout(place, (event as CustomEvent<{ height: number }>).detail.height ? 0 : 420); };
    window.addEventListener('notehub-keyboard', keyboard);
    return () => { observer?.disconnect(); window.clearTimeout(timer); window.removeEventListener('resize', place); window.removeEventListener('notehub-keyboard', keyboard); };
  }, [selectedTask, selectedEvent, reminderDraft.title, reminderDraft.checklist.length, eventDraft.title, eventDraft.checklist.length]);

  function openTask(task: Task, element: HTMLElement) {
    setSelectedEvent(null);
    setReminderDraft(reminderForm(task)); setOpened(written(reminderForm(task)));
    setSelectedTask(popoverPosition(task.id, element, Math.min(390, window.innerWidth - 24)));
  }

  function openEvent(event: CalendarEvent, element: HTMLElement) {
    setSelectedTask(null);
    setEventDraft(eventForm(event)); setOpened(written(eventForm(event)));
    setSelectedEvent(popoverPosition(event.id, element, Math.min(390, window.innerWidth - 24)));
  }

  // Ticks are saved at once so the widget and the app always agree; the draft only holds unsaved edits.
  function toggleReminderTask(id: string, done: boolean) {
    setReminderDraft((current) => ({ ...current, checklist: current.checklist.map((item) => item.id === id ? { ...item, done } : item) }));
    if (!activeTask?.checklist.some((item) => item.id === id)) return;
    const updated = { ...activeTask, checklist: activeTask.checklist.map((item) => item.id === id ? { ...item, done } : item) };
    updateTask({ ...updated, done: reminderDone(updated) });
  }

  function toggleEventTask(id: string, done: boolean) {
    setEventDraft((current) => ({ ...current, checklist: current.checklist.map((item) => item.id === id ? { ...item, done } : item) }));
    if (!activeEvent?.checklist?.some((item) => item.id === id)) return;
    updateEvent({ ...activeEvent, checklist: activeEvent.checklist.map((item) => item.id === id ? { ...item, done } : item) });
  }

  function saveEvent() {
    if (!activeEvent || !eventDraft.title.trim() || !eventDraft.start || !eventDraft.end || new Date(eventDraft.end) <= new Date(eventDraft.start)) return false;
    updateEvent({ ...activeEvent, title: eventDraft.title.trim(), start: new Date(eventDraft.start).toISOString(), end: new Date(eventDraft.end).toISOString(), alert: eventDraft.alert || undefined, checklist: liveChecklist(eventDraft.checklist, activeEvent.checklist).map((item) => ({ ...item, text: item.text.trim() })).filter((item) => item.text) });
    setSelectedEvent(null);
    return true;
  }

  function saveReminder() {
    if (!activeTask || !reminderDraft.title.trim() || !reminderDraft.date) return false;
    const due = reminderDraft.allDay ? reminderDraft.date : new Date(`${reminderDraft.date}T${reminderDraft.time || '09:00'}`).toISOString();
    const updated = { ...activeTask, title: reminderDraft.title.trim(), due, checklist: liveChecklist(reminderDraft.checklist, activeTask.checklist).map((item) => ({ ...item, text: item.text.trim() })).filter((item) => item.text) };
    updateTask({ ...updated, done: reminderDone(updated) });
    setSelectedTask(null);
    return true;
  }

  /** Closing an editor saves what was written in it. When it cannot be saved it asks, and it may stay open. */
  function leaveEditor() {
    const changed = selectedEvent ? activeEvent && written(eventDraft) !== opened : activeTask && written(reminderDraft) !== opened;
    if (changed && !(selectedEvent ? saveEvent() : saveReminder())
      && !window.confirm(selectedEvent ? t('No se puede guardar sin título o si termina antes de empezar. ¿Descartar los cambios?') : t('No se puede guardar sin título o sin día. ¿Descartar los cambios?'))) return false;
    setSelectedTask(null); setSelectedEvent(null);
    return true;
  }

  useEffect(() => {
    if (!selectedTask && !selectedEvent) return;
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') leaveEditor(); };
    const closeOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || taskPopoverRef.current?.contains(event.target) || leaveEditor()) return;
      // It stays open, so the same touch must not open something else.
      const swallow = (click: MouseEvent) => { click.preventDefault(); click.stopPropagation(); };
      document.addEventListener('click', swallow, { capture: true, once: true });
      window.setTimeout(() => document.removeEventListener('click', swallow, true), 400);
    };
    window.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', closeOutside, true);
    return () => { window.removeEventListener('keydown', escape); document.removeEventListener('pointerdown', closeOutside, true); };
  });

  useEffect(() => {
    if (!notificationRequest) return;
    let cancelled = false;
    // The request survives navigating from another screen or starting the app cold.
    queueMicrotask(() => {
      if (cancelled || useNotificationNavigation.getState().request?.id !== notificationRequest.id) return;
      // What was being written is kept before another one opens.
      if (!leaveEditor()) { useNotificationNavigation.setState({ request: null }); return; }
      const { tasks, calendarEvents } = useWorkspace.getState();
      const targetId = notificationRequest.targetId;
      const task = targetId.startsWith('task:') ? tasks.find((item) => item.id === targetId.slice(5)) : undefined;
      const calendarEvent = targetId.startsWith('event:') ? calendarEvents.find((item) => item.id === targetId.slice(6)) : undefined;
      const position = { id: task?.id ?? calendarEvent?.id ?? '', x: Math.max(12, (window.innerWidth - 360) / 2), y: Math.max(12, window.innerHeight * .2), anchorTop: 0, maxHeight: window.innerHeight * .82 };
      setCreating(false);
      if (task) {
        const date = task.due ? reminderDate(task.due) : new Date();
        setCursor(date); setMode('day'); setSelectedEvent(null);
        setReminderDraft(reminderForm(task)); setOpened(written(reminderForm(task)));
        setSelectedTask(position);
      } else if (calendarEvent) {
        setCursor(new Date(calendarEvent.start)); setMode('day'); setSelectedTask(null);
        setEventDraft(eventForm(calendarEvent)); setOpened(written(eventForm(calendarEvent)));
        setSelectedEvent(position);
      } else { setSelectedTask(null); setSelectedEvent(null); }
      useNotificationNavigation.setState({ request: null });
    });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- each request is followed once, with what is on screen when it comes
  }, [notificationRequest, tasks, events]);

  // Another day, week or month comes from its own side.
  const step = (direction: number) => { for (const part of rootRef.current?.querySelectorAll('.agenda, .month-calendar, .week-calendar') ?? []) stepAside(part, direction); };
  function pickDay(day: Date) { step(sameDay(day, cursor) ? 0 : day.getTime() - cursor.getTime()); setCursor(day); }

  function move(direction: number) {
    step(direction);
    setCursor((current) => { const next = new Date(current);
      if (mode === 'month') { const day = next.getDate(); next.setDate(1); next.setMonth(next.getMonth() + direction); next.setDate(Math.min(day, new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate())); }
      else next.setDate(next.getDate() + direction * (mode === 'day' ? 1 : 7));
      return next; });
  }

  function openCreation() {
    setSelectedTask(null); setSelectedEvent(null); setCreating(true);
    // An empty task left from before would take the focus, and with it raise the keyboard.
    setCreationTasks((current) => current.filter((item) => item.text.trim()));
  }

  function startCreating() {
    openCreation();
    // The app stays open for days: an untouched form must not offer the time it was first opened.
    if (!draft.title.trim() && !creationTasks.length && !(new Date(draft.start) > new Date())) setDraft({ ...draft, start: localInputValue(new Date()), end: localInputValue(new Date(Date.now() + 3600000)) });
  }

  function startCreatingAt(start: Date) {
    openCreation(); setCreationAllDay(false);
    setDraft((current) => ({ ...current, start: localInputValue(start), end: localInputValue(new Date(start.getTime() + 3600000)) }));
  }
  const tap = useDoubleTap(startCreatingAt);
  // A month has no hours to touch: today offers the current one, and any other day the usual nine.
  const tapDay = (event: React.MouseEvent<HTMLElement>, day: Date) => tap(event, atHour(day, sameDay(day, now) ? now.getHours() + now.getMinutes() / 60 : 9));

  function createItem(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.title.trim() || !draft.start) return;
    if (creationKind === 'event') {
      if (!draft.end || new Date(draft.end) <= new Date(draft.start)) return;
      addEvent({ id: crypto.randomUUID(), title: draft.title.trim(), start: new Date(draft.start).toISOString(), end: new Date(draft.end).toISOString(), color: 'green', ...(creationAlert ? { alert: creationAlert } : {}), checklist: creationTasks.map((item) => ({ ...item, text: item.text.trim() })).filter((item) => item.text) });
    } else {
      const due = creationAllDay ? draft.start.slice(0, 10) : new Date(draft.start).toISOString();
      const task: Task = { id: crypto.randomUUID(), title: draft.title.trim(), done: false, reminder: true, due, checklist: creationTasks.map((item) => ({ ...item, text: item.text.trim() })).filter((item) => item.text) };
      addTask({ ...task, done: reminderDone(task) });
    }
    setCreating(false); setCreationTasks([]); setCreationAllDay(false); setCreationAlert(0); setDraft({ ...draft, title: '' });
  }

  const title = mode === 'day' ? capital(format(cursor, { weekday: 'long', day: 'numeric', ...(cursor.getMonth() === now.getMonth() ? {} : { month: 'short' }) }))
    : mode === 'month' ? capital(format(cursor, { month: 'long', ...(narrow && cursor.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) }))
    : (() => { const first = monday(cursor), last = addDays(first, 6); return `${first.getDate()}${first.getMonth() === last.getMonth() ? '' : ` ${format(first, { month: 'short' })}`} – ${last.getDate()} ${narrow || first.getMonth() !== last.getMonth() ? '' : language === 'es' ? 'de ' : ''}${format(last, { month: !narrow && first.getMonth() === last.getMonth() ? 'long' : 'short' })}`; })();
  useEffect(() => { const home = () => { setCursor(new Date()); setMode(narrow ? 'day' : 'week'); }; window.addEventListener(HOME_EVENT, home); return () => window.removeEventListener(HOME_EVENT, home); }, [narrow]);
  const nowTop = ((now.getHours() + now.getMinutes() / 60) - hours[0]) / hours.length * 100;
  const busy = (day: Date) => events.some((event) => eventOn(event, day)) ? 'event' : datedTasks.some((task) => sameDay(reminderDate(task.due!), day)) ? 'reminder' : undefined;

  /** Asks first, because it cannot be undone. */
  function remove(item: { id: string; title: string }, kind: 'event' | 'task') {
    if (!window.confirm(t`¿Eliminar «${item.title}»?`)) return;
    if (kind === 'event') removeEvent(item.id); else removeTask(item.id);
    setSelectedEvent(null); setSelectedTask(null);
  }
  const { handlers, layer, lifted } = useCalendarItemMenu({
    root: rootRef, events, tasks: datedTasks,
    onEdit: (item, element) => item.kind === 'event' ? openEvent(item.event, element) : openTask(item.task, element),
    onRemove: (item) => { remove(item.kind === 'event' ? item.event : item.task, item.kind); },
    onMove: (item, to) => item.kind === 'event' ? updateEvent(movedEvent(item.event, to)) : updateTask(movedTask(item.task, to)),
  });
  /** The events of a day of the week with their hours in it, and their place among those that coincide. */
  const placed = (day: Date) => {
    const parts = eventsOn(events, day).map((event) => ({ event, ...partOn(event, day) })).sort((a, b) => a.from - b.from);
    const lanes = sideBySide(parts.map(({ from, to }) => ({ from, until: Math.max(to, from + 24 / hourHeight * 60) })));
    return parts.map((part, index) => ({ ...part, lane: lanes[index] }));
  };
  const slot = (kind: 'event' | 'task', id: string) => `agenda-slot ${openTasks === id ? 'open' : ''} ${lifted === `${kind}:${id}` ? 'held' : ''}`;
  const taskDrop = (item: CalendarEvent | Task) => <TaskDrop small title={item.title} items={item.checklist ?? []} open={openTasks === item.id} onOpen={(open) => setOpenTasks(open ? item.id : null)} onTick={(id) => {
    const checklist = (item.checklist ?? []).map((entry) => entry.id === id ? { ...entry, done: !entry.done } : entry);
    if ('due' in item || 'reminder' in item) { const next = { ...item, checklist } as Task; tickTask(next); }
    else updateEvent({ ...item, checklist } as CalendarEvent);
  }} />;
  const agenda = <DayAgenda hourHeight={hourHeight} lifted={lifted} onTap={tap} scroller={mode === 'day' ? weekRef : undefined} day={cursor} now={now} events={events} tasks={datedTasks} onOpenEvent={openEvent} onOpenTask={openTask} onUpdateEvent={updateEvent} onUpdateTask={tickTask} />;

  return <main ref={rootRef} {...handlers} className={`page calendar-view mode-${mode}`} aria-label={t('Calendario')}>
    {layer}
    <TabHeader title={t('Calendario')} subtitle={title} addLabel={t('Crear')} onAdd={startCreating}>
      {narrow && <button type="button" className="round-button" aria-label={t('Buscar')} onClick={() => movePage('push', () => navigate('search'))}><Search size={21} /></button>}
    </TabHeader>
    <div className="calendar-controls">
      <SlidingSet className="segmented">{modes.map(([id, label]) => <button type="button" key={id} className={mode === id ? 'active' : ''} aria-pressed={mode === id} onClick={() => setMode(id)}>{label}</button>)}</SlidingSet>
      <button type="button" className="round-button" aria-label={t('Anterior')} onClick={() => move(-1)}><ChevronLeft size={20} /></button><button type="button" className="round-button" aria-label={t('Siguiente')} onClick={() => move(1)}><ChevronRight size={20} /></button>
    </div>

    {mode === 'month' ? <><MonthGrid lifted={lifted} onTap={tapDay} narrow={narrow} cursor={cursor} onPick={setCursor} events={events} reminders={datedTasks} onOpenEvent={openEvent} onMore={(day) => { setCursor(day); setMode('day'); }} onOpenReminder={openTask} now={now} />{narrow && <section className="month-agenda"><h2>{capital(format(cursor, { weekday: 'long', day: 'numeric' }))}</h2>{agenda}</section>}</>
      : mode === 'day' && narrow ? <><WeekStrip day={cursor} now={now} busy={busy} onPick={pickDay} />{agenda}</>
      : <div ref={weekRef} className={`week-calendar ${mode}`} style={{ '--days': days.length, '--hours': hours.length, '--hour-h': `${hourHeight}px` } as React.CSSProperties}>
      <div className="calendar-corner" />
      {days.map((day) => <div key={day.toDateString()} className={`day-heading ${day.toDateString() === today ? 'today' : ''}`}><span>{format(day, { weekday: 'short' })}</span><strong>{day.getDate()}</strong></div>)}
      <div className="calendar-prehour calendar-corner" aria-hidden="true" />
      {days.map((day) => <div className="calendar-prehour calendar-prehour-day" data-day={day.getTime()} data-all-day="1" key={`pre-${day.toDateString()}`}>
        {datedTasks.filter((task) => isAllDayReminder(task) && sameDay(reminderDate(task.due!), day)).map((task) => <div key={task.id} data-cal={`task:${task.id}`} className={slot('task', task.id)}><button type="button" className={`calendar-reminder calendar-all-day ${reminderDone(task, now) ? 'done' : ''} ${task.checklist.length ? 'with-tasks' : ''}`} title={t`${task.title} · Todo el día`} aria-label={t`Recordatorio: ${task.title}`} onClick={(event) => openTask(task, event.currentTarget)}><Bell size={13} /><span>{task.title}</span></button>{taskDrop(task)}</div>)}
      </div>)}
      <div className="time-column">{hours.map((hour, index) => <span key={hour} data-hour={hour} style={{ top: `${index / hours.length * 100}%` }}>{hour}</span>)}{hourHeight >= 100 && hours.map((hour, index) => <span key={`${hour}:30`} className="half" style={{ top: `${(index + .5) / hours.length * 100}%` }}>{hour}:30</span>)}{mode !== 'day' && <span className="midnight">24</span>}</div>
      {days.map((day) => <div data-day={day.getTime()} data-first={hours[0]} data-count={hours.length} className={`day-column ${hourHeight >= 100 ? 'halves' : ''} ${sameDay(day, cursor) ? 'current' : ''}`} key={day.toDateString()} onClick={(event) => { if (!(event.target as Element).closest('.agenda-slot')) setOpenTasks(null); const box = event.currentTarget.getBoundingClientRect(); tap(event, atHour(day, hours[0] + (event.clientY - box.top) / box.height * hours.length)); }}>
        {day.toDateString() === today && nowTop >= 0 && nowTop <= 100 && <div className="calendar-now" style={{ top: `${nowTop}%` }} />}
        {placed(day).map(({ event, from, to, shown, lane }) => {
          const eventStart = new Date(event.start), eventEnd = new Date(event.end);
          const top = `${(from / 60 - hours[0]) / hours.length * 100}%`;
          const room = (to - from) / 60 * hourHeight;
          const height = `max(24px, ${(to - from) / 60 / hours.length * 100}%)`;
          const { left, width } = stepped(lane);
          return <div key={event.id} data-cal={`event:${event.id}`} data-shown={shown} className={`${slot('event', event.id)} ${lane.of > 1 ? 'shared' : ''}`} style={{ top, height, maxHeight: `calc(100% - ${top})`, ...(lane.of > 1 ? { left: `calc(3px + (100% - 7px) * ${left / 100})`, width: `calc((100% - 7px) * ${width / 100})`, right: 'auto' } : {}) }}><button type="button" className={`calendar-event ${event.color} ${room < 44 ? 'short' : room < 63 ? 'tight' : ''} ${eventDone(event, now) ? 'done' : ''} ${event.checklist?.length ? 'with-tasks' : ''}`} onClick={(click) => openEvent(event, click.currentTarget)} aria-label={t`Evento: ${event.title}`}><strong>{event.title}</strong><span>{time(eventStart)}{room >= 72 && lane.of === 1 && ` – ${time(eventEnd)}`}</span><EventProgress event={event} /><EventTasks items={event.checklist ?? []} room={room - 80} /></button>{taskDrop(event)}</div>;
        })}
        {datedTasks.filter((task) => !isAllDayReminder(task) && sameDay(reminderDate(task.due!), day)).map((task, index, dayTasks) => {
          const date = reminderDate(task.due!);
          const minute = date.getHours() * 60 + date.getMinutes();
          const beside = dayTasks.slice(0, index).filter((item) => { const due = new Date(item.due!); return due.getHours() * 60 + due.getMinutes() === minute; }), lane = beside.length;
          const wide = (item: Task) => item.checklist.length ? 48 : 24, right = 4 + beside.reduce((sum, item) => sum + wide(item), 0);
          const line = `clamp(15px, ${((minute / 60 - hours[0]) / hours.length) * 100}%, calc(100% - 15px))`;
          const reach = 13 / hourHeight * 3600000;
          // Over an event, or beside another at the same time, only the bell: the event's text stays readable.
          const compact = lane > 0 || events.some((event) => eventOn(event, day) && new Date(event.start).getTime() < date.getTime() + reach && Math.max(new Date(event.end).getTime(), new Date(event.start).getTime() + reach * 2) > date.getTime() - reach);
          const done = reminderDone(task, now) ? 'done' : '';
          return <Fragment key={task.id}><i className={`calendar-reminder-line ${done}`} style={{ top: line }} /><div data-cal={`task:${task.id}`} className={`${slot('task', task.id)} bell-slot`} style={{ top: `calc(${line} - 13px)`, left: compact ? 'auto' : 0, right, width: compact ? wide(task) : 'auto' }}><button type="button" className={`calendar-reminder ${compact ? 'compact' : ''} ${done} ${task.checklist.length ? 'with-tasks' : ''}`} title={task.title} onClick={(event) => openTask(task, event.currentTarget)} aria-label={t`Recordatorio: ${task.title}`}><Bell size={13} /><span>{task.title}</span></button>{taskDrop(task)}</div></Fragment>;
        })}
      </div>)}
    </div>}

    {selectedEvent && activeEvent && <form ref={taskPopoverRef} className="reminder-popover reminder-editor event-editor" role="dialog" aria-label={t('Editar evento')} style={{ left: selectedEvent.x, top: selectedEvent.y, maxHeight: selectedEvent.maxHeight }} onSubmit={(event) => { event.preventDefault(); saveEvent(); }}><SheetExit leave={leaveEditor} />
      <div className="reminder-title-line"><textarea key={activeEvent.id} aria-label={t('Título del evento')} value={eventDraft.title} onChange={(event) => setEventDraft({ ...eventDraft, title: event.target.value })} rows={1} ref={fitTextarea} onInput={(event) => fitTextarea(event.currentTarget)} required /><button type="button" className="reminder-close" aria-label={t('Cerrar evento')} onClick={leaveEditor}><X size={14} /></button></div>
      {(['start', 'end'] as const).map((field) => <div className="reminder-moment" key={field}><span>{field === 'start' ? t('Inicio') : t('Fin')}</span><input aria-label={t`Día de ${field === 'start' ? t('inicio') : t('fin')}`} type="date" value={eventDraft[field].slice(0, 10)} onChange={(event) => setEventDraft(field === 'start' ? moveStart(eventDraft, `${event.target.value}T${eventDraft[field].slice(11, 16)}`) : { ...eventDraft, [field]: `${event.target.value}T${eventDraft[field].slice(11, 16)}` })} required /><input aria-label={t`Hora de ${field === 'start' ? t('inicio') : t('fin')}`} type="time" value={eventDraft[field].slice(11, 16)} onChange={(event) => setEventDraft(field === 'start' ? moveStart(eventDraft, `${eventDraft[field].slice(0, 10)}T${event.target.value}`) : { ...eventDraft, [field]: `${eventDraft[field].slice(0, 10)}T${event.target.value}` })} required /></div>)}
      <AlertChoice value={eventDraft.alert} onChange={(alert) => setEventDraft({ ...eventDraft, alert })} />
      <EditableTaskList items={liveChecklist(eventDraft.checklist, activeEvent.checklist)} onChange={(checklist) => setEventDraft({ ...eventDraft, checklist })} onToggle={toggleEventTask} />
      <div className="reminder-editor-footer"><span className="reminder-auto-status">{eventDone(activeEvent, now) ? t('Terminado') : ''}</span><button type="button" className="reminder-delete" aria-label={t('Eliminar evento')} onClick={() => remove(activeEvent, 'event')}><Trash2 size={16} /></button><button type="submit" className="reminder-save">{t('Guardar')}</button></div>
    </form>}

    {selectedTask && activeTask && <form ref={taskPopoverRef} className="reminder-popover reminder-editor" role="dialog" aria-label={t('Editar recordatorio')} style={{ left: selectedTask.x, top: selectedTask.y, maxHeight: selectedTask.maxHeight }} onSubmit={(event) => { event.preventDefault(); saveReminder(); }}><SheetExit leave={leaveEditor} />
      <div className="reminder-title-line"><textarea key={activeTask.id} aria-label={t('Título del recordatorio')} value={reminderDraft.title} onChange={(event) => setReminderDraft({ ...reminderDraft, title: event.target.value })} rows={1} ref={fitTextarea} onInput={(event) => fitTextarea(event.currentTarget)} required /><button type="button" className="reminder-close" aria-label={t('Cerrar recordatorio')} onClick={leaveEditor}><X size={14} /></button></div>
      <div className="reminder-moment"><span>{t('Momento')}</span><input aria-label={t('Día del recordatorio')} type="date" value={reminderDraft.date} onChange={(event) => setReminderDraft({ ...reminderDraft, date: event.target.value })} required /><div className={`reminder-time-field ${reminderDraft.allDay ? 'without-time' : ''}`}><input aria-label={t('Hora del recordatorio')} className={reminderDraft.allDay ? 'without-time' : ''} type={reminderDraft.allDay ? 'text' : 'time'} value={reminderDraft.time} disabled={reminderDraft.allDay} onChange={(event) => setReminderDraft({ ...reminderDraft, time: event.target.value })} /></div><button type="button" className={`reminder-time-toggle ${reminderDraft.allDay ? 'off' : ''}`} aria-label={reminderDraft.allDay ? t('Activar hora') : t('Quitar hora')} aria-pressed={reminderDraft.allDay} title={reminderDraft.allDay ? t('Recordatorio de todo el día. Activar hora') : t('Convertir en recordatorio de todo el día')} onClick={() => setReminderDraft({ ...reminderDraft, allDay: !reminderDraft.allDay })}><X size={15} /></button></div>
      <EditableTaskList items={liveChecklist(reminderDraft.checklist, activeTask.checklist)} onChange={(checklist) => setReminderDraft({ ...reminderDraft, checklist })} onToggle={toggleReminderTask} />
      <div className="reminder-editor-footer"><span className="reminder-auto-status">{reminderDone(activeTask, now) ? t('Terminado') : ''}</span><button type="button" className="reminder-delete" aria-label={t('Eliminar recordatorio')} onClick={() => remove(activeTask, 'task')}><Trash2 size={16} /></button><button type="submit" className="reminder-save">{t('Guardar')}</button></div>
    </form>}

    {creating && <div className="modal-backdrop" onMouseDown={() => setCreating(false)}><SheetExit leave={() => setCreating(false)} /><form ref={creationRef} className={`reminder-popover reminder-editor calendar-creation ${creationKind === 'event' ? 'event-editor' : ''}`} role="dialog" aria-label={t('Crear en el calendario')} onSubmit={createItem} onMouseDown={(event) => event.stopPropagation()}>
      <div className="creation-head"><SlidingSet className="segmented create-kind"><button type="button" className={creationKind === 'event' ? 'active' : ''} onClick={() => setCreationKind('event')}>{t('Evento')}</button><button type="button" className={creationKind === 'reminder' ? 'active' : ''} onClick={() => setCreationKind('reminder')}>{t('Recordatorio')}</button></SlidingSet><button type="button" className="reminder-close" aria-label={t('Cerrar creación')} onClick={() => setCreating(false)}><X size={14} /></button></div>
      <div className="reminder-title-line"><textarea aria-label={t('Título')} autoFocus={!isTouchDevice()} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder={t('Título')} rows={1} ref={fitTextarea} onInput={(event) => fitTextarea(event.currentTarget)} required /></div>
      {(creationKind === 'event' ? ['start', 'end'] as const : ['start'] as const).map((field) => {
        const label = creationKind === 'reminder' ? t('momento') : field === 'start' ? t('inicio') : t('fin');
        const withoutTime = creationKind === 'reminder' && creationAllDay;
        return <div className="reminder-moment" key={field}><span>{label === t('momento') ? t('Momento') : label === t('inicio') ? t('Inicio') : t('Fin')}</span><input aria-label={t`Día de ${label}`} type="date" value={draft[field].slice(0, 10)} onChange={(event) => setDraft(field === 'start' ? moveStart(draft, `${event.target.value}T${draft[field].slice(11, 16)}`) : { ...draft, [field]: `${event.target.value}T${draft[field].slice(11, 16)}` })} required /><div className={`reminder-time-field ${withoutTime ? 'without-time' : ''}`}><input aria-label={t`Hora de ${label}`} type={withoutTime ? 'text' : 'time'} value={draft[field].slice(11, 16)} disabled={withoutTime} onChange={(event) => setDraft(field === 'start' ? moveStart(draft, `${draft[field].slice(0, 10)}T${event.target.value}`) : { ...draft, [field]: `${draft[field].slice(0, 10)}T${event.target.value}` })} required={!withoutTime} /></div>{creationKind === 'reminder' && <button type="button" className={`reminder-time-toggle ${withoutTime ? 'off' : ''}`} aria-label={withoutTime ? t('Activar hora') : t('Quitar hora')} aria-pressed={withoutTime} onClick={() => setCreationAllDay(!creationAllDay)}><X size={15} /></button>}</div>;
      })}
      {creationKind === 'event' && <AlertChoice value={creationAlert} onChange={setCreationAlert} />}
      <EditableTaskList items={creationTasks} onChange={setCreationTasks} />
      <div className="reminder-editor-footer"><button className="reminder-save" type="submit">{t('Crear')} {creationKind === 'event' ? t('evento') : t('recordatorio')}</button></div>
    </form></div>}
  </main>;
}

function MonthGrid({ lifted, onTap, narrow, cursor, onPick, events, reminders, onOpenEvent, onMore, onOpenReminder, now }: { lifted?: string; onTap: (event: React.MouseEvent<HTMLElement>, day: Date) => boolean; narrow: boolean; now: Date; cursor: Date; onPick: (day: Date) => void; events: CalendarEvent[]; reminders: Task[]; onOpenEvent: (event: CalendarEvent, element: HTMLElement) => void; /** Opens a day where not everything fits. */ onMore: (day: Date) => void; onOpenReminder: (task: Task, element: HTMLElement) => void }) {
  return <div className="month-calendar">
    {weekdays.map((day, index) => <div className="month-weekday" key={index}>{day}</div>)}
    {monthDays(cursor).filter((_, index, days) => index < 35 || days[35].getMonth() === cursor.getMonth()).map((day) => {
      const dayEvents = eventsOn(events, day), dayReminders = reminders.filter((task) => sameDay(reminderDate(task.due!), day));
      const className = `month-day ${day.getMonth() !== cursor.getMonth() ? 'outside' : ''} ${sameDay(day, now) ? 'today' : ''}`;
      if (narrow) return <button type="button" data-day={day.getTime()} className={`${className} ${sameDay(day, cursor) ? 'active' : ''}`} key={day.toDateString()} aria-pressed={sameDay(day, cursor)} aria-label={capital(format(day, { weekday: 'long', day: 'numeric', month: 'long' }))} onClick={(event) => { if (!onTap(event, day)) onPick(day); }}><strong>{day.getDate()}</strong><span>{dayEvents.slice(0, dayReminders.length ? 2 : 3).map((event) => <i className={event.color} key={event.id} />)}{dayReminders.length > 0 && <Bell size={10} />}</span></button>;
      return <div data-day={day.getTime()} className={className} key={day.toDateString()} onClick={(event) => onTap(event, day)}><strong>{day.getDate()}</strong>
        {dayEvents.slice(0, 3).map((event) => <button type="button" data-cal={`event:${event.id}`} data-shown={partOn(event, day).shown} className={`month-event ${event.color} ${eventDone(event, now) ? 'done' : ''} ${lifted === `event:${event.id}` ? 'held' : ''}`} key={event.id} aria-label={t`Evento: ${event.title}`} onClick={(click) => onOpenEvent(event, click.currentTarget)}>{event.title}</button>)}
        {dayEvents.length > 3 && <button type="button" className="month-more" aria-label={t`Ver los ${dayEvents.length} eventos del día`} onClick={(click) => { click.stopPropagation(); onMore(day); }}>{t`${dayEvents.length - 3} más`}</button>}
        {dayReminders.map((task) => <button type="button" data-cal={`task:${task.id}`} className={`month-reminder ${reminderDone(task, now) ? 'done' : ''} ${lifted === `task:${task.id}` ? 'held' : ''}`} key={task.id} onClick={(event) => onOpenReminder(task, event.currentTarget)} aria-label={t`Recordatorio: ${task.title}`}><Bell size={12} /><span>{task.title}</span></button>)}
      </div>;
    })}
  </div>;
}

function EventProgress({ event }: { event: CalendarEvent }) {
  const checklist: ChecklistEntry[] = event.checklist ?? [];
  return checklist.length ? <span className="event-checklist-progress"><Check size={12} /> {progressText(checklist)}</span> : null;
}

function AlertChoice({ value, onChange }: { value: number; onChange: (minutes: number) => void }) {
  const label = (minutes: number) => !minutes ? t('Al empezar') : minutes === DAY_BEFORE ? t('1 día antes') : minutes === 60 ? t('1 hora antes') : t`${minutes} minutos antes`;
  return <div className="reminder-moment reminder-alert"><span>{t('Aviso')}</span><select aria-label={t('Aviso')} value={value} onChange={(event) => onChange(Number(event.target.value))}>{alertChoices.map((minutes) => <option key={minutes} value={minutes}>{label(minutes)}</option>)}</select></div>;
}
