import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Move, Pencil, Trash2, X } from 'lucide-react';
import { t } from '../../i18n';
import { format, time } from '../../lib/dates';
import { atHour, hourAt } from '../../lib/doubleTap';
import { isAllDayReminder, reminderDate, reminderDone } from '../../lib/reminderTime';
import type { CalendarEvent, Task } from '../../types';

const HOLD_MS = 420, MENU = { width: 200, height: 138 };

export type CalendarItem = { kind: 'event'; event: CalendarEvent } | { kind: 'task'; task: Task };
/** Where something lands: a day, and a time in it when the place has hours. */
export interface CalendarDrop { day: Date; at?: Date; allDay?: boolean }

const onDay = (date: Date, day: Date) => { const next = new Date(date); next.setFullYear(day.getFullYear(), day.getMonth(), day.getDate()); return next; };
const dateKey = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');

/** An event keeps its length. Without a time in the new place, everything keeps the one it had. */
export function movedEvent(event: CalendarEvent, { day, at }: CalendarDrop): CalendarEvent {
  const from = new Date(event.start), start = at ?? onDay(from, day);
  return { ...event, start: start.toISOString(), end: new Date(start.getTime() + new Date(event.end).getTime() - from.getTime()).toISOString() };
}
export function movedTask(task: Task, { day, at, allDay }: CalendarDrop): Task {
  const due = allDay || (!at && isAllDayReminder(task)) ? dateKey(day) : (at ?? onDay(reminderDate(task.due!), day)).toISOString();
  const next = { ...task, due };
  return { ...next, done: reminderDone(next) };
}

/** Every place that takes a drop carries data-day; `top` is the height that marks the time. */
function dropAt(x: number, y: number, top = y): CalendarDrop | null {
  const place = document.elementFromPoint?.(x, y)?.closest<HTMLElement>('[data-day]');
  if (!place) return null;
  const day = new Date(Number(place.dataset.day));
  if (place.dataset.allDay) return { day, allDay: true };
  if (place.classList.contains('agenda-hours')) return { day, at: atHour(day, hourAt(place, top)) };
  if (place.dataset.first) {
    const box = place.getBoundingClientRect(), first = Number(place.dataset.first), count = Number(place.dataset.count);
    return { day, at: atHour(day, Math.max(first, Math.min(first + count - .25, first + (top - box.top) / box.height * count))) };
  }
  return { day };
}

interface Options {
  events: CalendarEvent[]; tasks: Task[];
  onEdit: (item: CalendarItem, element: HTMLElement) => void; onRemove: (item: CalendarItem) => void; onMove: (item: CalendarItem, to: CalendarDrop) => void;
}

/** Holding something in the calendar opens its menu; without lifting the finger it can be dragged. A mouse drags at once and has the right button. */
export function useCalendarItemMenu({ events, tasks, onEdit, onRemove, onMove }: Options) {
  const [menu, setMenu] = useState<{ item: CalendarItem; element: HTMLElement; x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<{ item: CalendarItem; x: number; y: number; width: number; drop: CalendarDrop | null } | null>(null);
  const [placing, setPlacing] = useState<CalendarItem | null>(null);
  const root = useRef<HTMLElement>(null);
  const holding = useRef(false), swallowClick = useRef(false), armed = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  const move = useRef(onMove);
  useEffect(() => { move.current = onMove; });

  // From the first touch on, or iOS would already be scrolling when the hold is recognised.
  useEffect(() => {
    const element = root.current;
    const keepStill = (event: TouchEvent) => { if (holding.current && event.cancelable) event.preventDefault(); };
    element?.addEventListener('touchmove', keepStill, { passive: false });
    return () => { element?.removeEventListener('touchmove', keepStill); stop.current?.(); };
  }, []);
  useEffect(() => {
    if (!menu && !placing) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { setMenu(null); setPlacing(null); } };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [menu, placing]);

  const find = (target: EventTarget): { item: CalendarItem; element: HTMLElement } | null => {
    const element = (target as Element).closest<HTMLElement>('[data-cal]');
    const [kind, id] = element?.dataset.cal?.split(/:(.*)/s) ?? [];
    const event = kind === 'event' && events.find((entry) => entry.id === id), task = kind === 'task' && tasks.find((entry) => entry.id === id);
    if (!element) return null;
    return event ? { item: { kind: 'event', event }, element } : task ? { item: { kind: 'task', task }, element } : null;
  };
  const showMenu = (item: CalendarItem, element: HTMLElement, x: number, y: number) => {
    armed.current = false;
    setMenu({ item, element, x: Math.max(12, Math.min(x, window.innerWidth - MENU.width - 12)), y: Math.max(12, y + MENU.height + 12 > window.innerHeight ? y - MENU.height - 24 : y) });
  };

  const onPointerDown = (down: ReactPointerEvent<HTMLElement>) => {
    swallowClick.current = false;
    stop.current?.();
    const found = !placing && down.button === 0 && down.isPrimary !== false ? find(down.target) : null;
    if (!found) return;
    const { item, element } = found, box = element.getBoundingClientRect(), mouse = down.pointerType === 'mouse';
    const width = Math.min(box.width, 220), dx = Math.min(down.clientX - box.left, width - 12), dy = down.clientY - box.top;
    // A reminder among the hours is centred on its time; everything else starts at it.
    const offset = dy - (element.matches('.calendar-reminder:not(.calendar-all-day)') ? box.height / 2 : 0);
    const start = { x: down.clientX, y: down.clientY };
    let x = start.x, y = start.y, dragging = false, frame = 0;
    const scroller = root.current?.querySelector<HTMLElement>('.agenda-hours, .week-calendar') ?? root.current;

    const show = () => setDrag({ item, x: x - dx, y: y - dy, width, drop: dropAt(x, y, y - offset) });
    const scrollAtEdges = () => {
      frame = requestAnimationFrame(scrollAtEdges);
      if (!scroller) return;
      const area = scroller.getBoundingClientRect(), before = scroller.scrollTop + scroller.scrollLeft;
      const bottom = area.bottom - Math.max(40, parseFloat(getComputedStyle(scroller).paddingBottom) * .8);
      if (y > bottom && y > start.y) scroller.scrollTop += 6; else if (y > area.top - 10 && y < area.top + 40 && y < start.y) scroller.scrollTop -= 6;
      if (x > area.right - 28) scroller.scrollLeft += 7; else if (x < area.left + 40) scroller.scrollLeft -= 7;
      if (scroller.scrollTop + scroller.scrollLeft !== before) show();
    };
    const beginDrag = () => {
      dragging = true; holding.current = true; swallowClick.current = true;
      setMenu(null);
      if (scroller) scroller.style.scrollSnapType = 'none';
      frame = requestAnimationFrame(scrollAtEdges);
    };
    const timer = window.setTimeout(() => { holding.current = true; swallowClick.current = true; showMenu(item, element, x - 20, Math.min(box.bottom, y + 40) + 8); }, HOLD_MS);
    const end = () => {
      window.clearTimeout(timer); cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', moved); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', end); window.removeEventListener('keydown', escape);
      if (scroller) scroller.style.scrollSnapType = '';
      holding.current = false; stop.current = null;
      setDrag(null);
      // The click of this same press, if there is one, comes right after it.
      window.setTimeout(() => { if (!stop.current) swallowClick.current = false; }, 350);
    };
    const moved = (event: PointerEvent) => {
      if (event.pointerId !== down.pointerId) return;
      x = event.clientX; y = event.clientY;
      if (!dragging) {
        if (Math.hypot(x - start.x, y - start.y) < 8) return;
        if (!holding.current && !mouse) { end(); return; }
        window.clearTimeout(timer);
        beginDrag();
      }
      show();
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId !== down.pointerId) return;
      const drop = dragging ? dropAt(x, y, y - offset) : null;
      end();
      if (drop) move.current(item, drop);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') end(); };
    window.addEventListener('pointermove', moved); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', end); window.addEventListener('keydown', escape);
    stop.current = end;
  };

  const onContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    const found = find(event.target);
    if (!found) return;
    event.preventDefault();
    if (holding.current) return;
    stop.current?.();
    const box = found.element.getBoundingClientRect();
    showMenu(found.item, found.element, event.clientX || box.left, event.clientY || box.bottom);
  };

  const onClickCapture = (event: ReactMouseEvent<HTMLElement>) => {
    if (swallowClick.current) { swallowClick.current = false; event.stopPropagation(); event.preventDefault(); return; }
    // The strip of days still changes the day, to choose the time there.
    const place = placing && (event.target as Element).closest('[data-day]');
    if (!place || place.closest('.week-strip')) return;
    event.stopPropagation(); event.preventDefault();
    const drop = dropAt(event.clientX, event.clientY);
    if (drop) { onMove(placing, drop); setPlacing(null); }
  };
  const setRoot = useCallback((element: HTMLElement | null) => { root.current = element; }, []);

  const titleOf = (item: CalendarItem) => item.kind === 'event' ? item.event.title : item.task.title;
  const dropLabel = (item: CalendarItem, drop: CalendarDrop) => {
    const day = format(drop.day, { weekday: 'short', day: 'numeric' });
    if (item.kind === 'event') return `${day} · ${time(new Date(movedEvent(item.event, drop).start))}`;
    const next = movedTask(item.task, drop);
    return `${day} · ${isAllDayReminder(next) ? t('Todo el día') : time(reminderDate(next.due!))}`;
  };
  const choose = (action: () => void) => () => { setMenu(null); action(); };

  const layer = createPortal(<>
    {menu && <>
      {/* Only a new press closes it: lifting the finger that opened it does not. */}
      <div className="calendar-menu-backdrop" onPointerDown={() => { armed.current = true; }} onClick={() => { if (armed.current) setMenu(null); }} onContextMenu={(event) => { event.preventDefault(); }} />
      <div className="project-context-menu calendar-item-menu" role="menu" aria-label={titleOf(menu.item)} style={{ left: menu.x, top: menu.y }}>
        <button type="button" role="menuitem" onClick={choose(() => onEdit(menu.item, menu.element))}><Pencil size={16} />{t('Editar')}</button>
        <button type="button" role="menuitem" onClick={choose(() => setPlacing(menu.item))}><Move size={16} />{t('Mover')}</button>
        <button type="button" role="menuitem" className="danger" onClick={choose(() => onRemove(menu.item))}><Trash2 size={16} />{t('Eliminar')}</button>
      </div>
    </>}
    {drag && <div className={`calendar-ghost ${drag.item.kind === 'event' ? `calendar-event ${drag.item.event.color}` : 'reminder'}`} style={{ left: drag.x, top: drag.y, width: drag.width }}>
      <strong>{titleOf(drag.item)}</strong>{drag.drop && <small>{dropLabel(drag.item, drag.drop)}</small>}
    </div>}
    {placing && <div className="calendar-placing" role="status"><span>{t`Toca dónde poner «${titleOf(placing)}»`}</span><button type="button" aria-label={t('Cancelar')} onClick={() => setPlacing(null)}><X size={18} /></button></div>}
  </>, document.body);

  const lifted = drag?.item ?? placing;
  return { handlers: { ref: setRoot, onPointerDown, onContextMenu, onClickCapture }, layer, lifted: lifted ? `${lifted.kind}:${lifted.kind === 'event' ? lifted.event.id : lifted.task.id}` : undefined };
}
