import { openNotification, useNotificationNavigation } from '../../native/navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { seedWorkspace } from '../../data/seed';
import { useWorkspace } from '../../store/useWorkspace';
import { syncEngine } from '../../sync/syncEngine';
import { DayAgenda } from './CalendarAgenda';
import { movedEvent, movedTask } from './CalendarItemMenu';
import { CalendarView } from './CalendarView';

vi.mock('../../lib/storage', () => ({ loadWorkspace: vi.fn(), scheduleSave: vi.fn() }));
vi.mock('../../sync/syncEngine', () => ({ syncEngine: { publish: vi.fn(), subscribe: vi.fn() } }));

beforeEach(() => {
  cleanup(); vi.clearAllMocks();
  useNotificationNavigation.setState({ request: null });
  const start = new Date(); start.setHours(10, 0, 0, 0);
  useWorkspace.setState({ ...structuredClone(seedWorkspace), calendarEvents: [{ id: 'event-test', title: 'Study session', start: start.toISOString(), end: new Date(start.getTime() + 3600000).toISOString(), color: 'green' }] });
});

describe('event task lists', () => {
  it('adds, completes and removes tasks from an existing event and synchronizes updates', () => {
    render(<CalendarView />);
    fireEvent.click(screen.getByRole('button', { name: 'Evento: Study session' }));
    const dialog = screen.getByRole('dialog', { name: 'Editar evento' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Añadir tarea' }));
    fireEvent.change(within(dialog).getByPlaceholderText('Tarea'), { target: { value: 'Prepare notes' } });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Prepare notes' }));
    expect(within(dialog).getByRole('checkbox', { name: 'Prepare notes' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(useWorkspace.getState().calendarEvents[0].checklist?.[0].done).toBe(true);
    expect(syncEngine.publish).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'event.upsert', event: expect.objectContaining({ checklist: [expect.objectContaining({ text: 'Prepare notes', done: true })] }) }));
    fireEvent.click(screen.getByRole('button', { name: 'Evento: Study session' }));
    fireEvent.click(screen.getByLabelText('Eliminar tarea Prepare notes'));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(useWorkspace.getState().calendarEvents[0].checklist).toEqual([]);
  });

  it('opens the same checklist in month view and preserves it when editing the event', () => {
    const event = useWorkspace.getState().calendarEvents[0];
    useWorkspace.getState().updateEvent({ ...event, checklist: [{ id: 'item', text: 'Bring book', done: true }] });
    render(<CalendarView />);
    fireEvent.click(screen.getByRole('button', { name: 'Mes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Evento: Study session' }));
    const dialog = screen.getByRole('dialog', { name: 'Editar evento' });
    expect(within(dialog).getByRole('checkbox', { name: 'Bring book' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.change(within(dialog).getByLabelText('Título del evento'), { target: { value: 'Updated session' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(useWorkspace.getState().calendarEvents[0]).toEqual(expect.objectContaining({ title: 'Updated session', checklist: [{ id: 'item', text: 'Bring book', done: true }] }));
  });

  it('creates events with inline tasks, ignoring empty items', () => {
    render(<CalendarView />);
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }));
    const dialog = screen.getByRole('dialog', { name: 'Crear en el calendario' });
    fireEvent.change(within(dialog).getByLabelText('Título'), { target: { value: 'New event' } });
    for (const text of ['First task', ' ', ' Second task ']) {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Añadir tarea' }));
      fireEvent.change(within(dialog).getAllByPlaceholderText('Tarea').at(-1)!, { target: { value: text } });
    }
    fireEvent.click(within(dialog).getByRole('button', { name: 'Crear evento' }));
    expect(useWorkspace.getState().calendarEvents.at(-1)?.checklist?.map((item) => [item.text, item.done])).toEqual([['First task', false], ['Second task', false]]);
  });
});

describe('advance notice', () => {
  it('is chosen when creating an event, changed when editing it, and starts at the beginning', () => {
    render(<CalendarView />);
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }));
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Dentist' } });
    expect(screen.getByLabelText('Aviso')).toHaveDisplayValue('Al empezar');
    fireEvent.change(screen.getByLabelText('Aviso'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear evento' }));
    expect(useWorkspace.getState().calendarEvents.at(-1)).toMatchObject({ title: 'Dentist', alert: 10 });
    fireEvent.click(screen.getByRole('button', { name: 'Evento: Study session' }));
    fireEvent.change(screen.getByLabelText('Aviso'), { target: { value: '1440' } });
    // Closing the editor saves it, like any other change.
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar evento' }));
    expect(useWorkspace.getState().calendarEvents[0].alert).toBe(1440);
  });
  it('is not offered for reminders', () => {
    render(<CalendarView />);
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }));
    fireEvent.click(screen.getByRole('button', { name: 'Recordatorio' }));
    expect(screen.queryByLabelText('Aviso')).toBeNull();
  });
});

describe('reminder clock placement', () => {
  it('aligns equal times across days, respects minutes and separates simultaneous bells horizontally', () => {
    const monday = new Date(); monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7); monday.setHours(9, 15, 0, 0);
    const tuesday = new Date(monday); tuesday.setDate(tuesday.getDate() + 1);
    const earlier = new Date(monday); earlier.setHours(8, 30);
    const later = new Date(monday); later.setMinutes(45);
    const reminder = (id: string, due: Date) => ({ id, title: id, due: due.toISOString(), done: false, reminder: true, checklist: [] });
    useWorkspace.setState({ tasks: [reminder('earlier', earlier), reminder('Monday', monday), reminder('Tuesday', tuesday), reminder('same time', monday), reminder('later', later)] });
    render(<CalendarView />);
    const left = screen.getByRole('button', { name: 'Recordatorio: Monday' }).parentElement!;
    const right = screen.getByRole('button', { name: 'Recordatorio: Tuesday' }).parentElement!;
    const simultaneous = screen.getByRole('button', { name: 'Recordatorio: same time' }).parentElement!;
    expect(left.style.top).toBeTruthy();
    expect(left.style.top).toBe(right.style.top);
    expect(left.style.top).toBe(simultaneous.style.top);
    expect(left.style.right).not.toBe(simultaneous.style.right);
    expect(left.style.top).not.toBe(screen.getByRole('button', { name: 'Recordatorio: later' }).parentElement!.style.top);
  });
});

describe('inline reminder editor', () => {
  it('edits title and tasks, saves an all-day date, restores timing and deletes the reminder', () => {
    const due = new Date(); due.setHours(18, 30, 0, 0);
    useWorkspace.setState({ tasks: [{ id: 'editable', title: 'Gastos', reminder: true, done: false, due: due.toISOString(), checklist: [{ id: 'first', text: 'Revisar', done: false }, { id: 'second', text: 'Separar', done: false }] }] });
    render(<CalendarView />);
    fireEvent.click(screen.getByRole('button', { name: 'Recordatorio: Gastos' }));
    let dialog = screen.getByRole('dialog', { name: 'Editar recordatorio' });
    fireEvent.change(within(dialog).getByLabelText('Título del recordatorio'), { target: { value: 'Gastos del mes' } });
    fireEvent.change(within(dialog).getByDisplayValue('Revisar'), { target: { value: 'Revisar gastos' } });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Revisar gastos' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Eliminar tarea Separar' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Añadir tarea' }));
    fireEvent.change(within(dialog).getAllByPlaceholderText('Tarea').at(-1)!, { target: { value: 'Guardar recibos' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Quitar hora' }));
    expect(within(dialog).getByLabelText('Hora del recordatorio')).toBeDisabled();
    expect(within(dialog).getByLabelText('Hora del recordatorio')).toHaveValue('18:30');
    expect(useWorkspace.getState().tasks[0].title).toBe('Gastos');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(useWorkspace.getState().tasks[0].due).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(useWorkspace.getState().tasks[0].checklist.map((item) => [item.text, item.done])).toEqual([['Revisar gastos', true], ['Guardar recibos', false]]);
    expect(screen.getByRole('button', { name: 'Recordatorio: Gastos del mes' })).toHaveClass('calendar-all-day');
    fireEvent.click(screen.getByRole('button', { name: 'Recordatorio: Gastos del mes' }));
    dialog = screen.getByRole('dialog', { name: 'Editar recordatorio' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Activar hora' }));
    fireEvent.change(within(dialog).getByLabelText('Hora del recordatorio'), { target: { value: '10:45' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(new Date(useWorkspace.getState().tasks[0].due!).getMinutes()).toBe(45);
    expect(screen.getByRole('button', { name: 'Recordatorio: Gastos del mes' })).not.toHaveClass('calendar-all-day');
    fireEvent.click(screen.getByRole('button', { name: 'Recordatorio: Gastos del mes' }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar recordatorio' }));
    expect(useWorkspace.getState().tasks).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar recordatorio' }));
    confirm.mockRestore();
    expect(useWorkspace.getState().tasks).toHaveLength(0);
  });
});


it('reorders reminder tasks with the keyboard, preserving completion and saving the order', () => {
  const due = new Date(); due.setHours(18, 30, 0, 0);
  useWorkspace.setState({ tasks: [{ id: 'ordered', title: 'Orden', reminder: true, done: false, due: due.toISOString(), checklist: [{ id: 'a', text: 'Primera', done: true }, { id: 'b', text: 'Segunda', done: false }] }] });
  render(<CalendarView />);
  fireEvent.click(screen.getByRole('button', { name: 'Recordatorio: Orden' }));
  fireEvent.keyDown(screen.getByRole('button', { name: 'Mover tarea Primera' }), { key: 'ArrowDown' });
  expect(screen.getAllByPlaceholderText('Tarea').map((input) => (input as HTMLInputElement).value)).toEqual(['Segunda', 'Primera']);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  expect(useWorkspace.getState().tasks[0].checklist).toEqual([{ id: 'b', text: 'Segunda', done: false }, { id: 'a', text: 'Primera', done: true }]);
});

it('edits event start and end as separate dates and mandatory times', () => {
  render(<CalendarView />);
  fireEvent.click(screen.getByRole('button', { name: 'Evento: Study session' }));
  const dialog = screen.getByRole('dialog', { name: 'Editar evento' });
  expect(within(dialog).queryByRole('button', { name: 'Quitar hora' })).toBeNull();
  expect(within(dialog).getByLabelText('Día de inicio')).toBeRequired();
  expect(within(dialog).getByLabelText('Hora de inicio')).toBeRequired();
  expect(within(dialog).getByLabelText('Día de fin')).toBeRequired();
  expect(within(dialog).getByLabelText('Hora de fin')).toBeRequired();
  fireEvent.change(within(dialog).getByLabelText('Hora de inicio'), { target: { value: '10:15' } });
  fireEvent.change(within(dialog).getByLabelText('Hora de fin'), { target: { value: '12:45' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
  const event = useWorkspace.getState().calendarEvents[0];
  expect(new Date(event.start).getMinutes()).toBe(15);
  expect(new Date(event.end).getHours()).toBe(12);
  expect(new Date(event.end).getMinutes()).toBe(45);
});


it('creates an all-day reminder with editable and reorderable tasks', () => {
  render(<CalendarView />);
  fireEvent.click(screen.getByRole('button', { name: 'Crear' }));
  const dialog = screen.getByRole('dialog', { name: 'Crear en el calendario' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Recordatorio' }));
  fireEvent.change(within(dialog).getByLabelText('Título'), { target: { value: 'Gastos' } });
  for (const text of ['Revisar', 'Separar']) {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Añadir tarea' }));
    fireEvent.change(within(dialog).getAllByPlaceholderText('Tarea').at(-1)!, { target: { value: text } });
  }
  fireEvent.change(within(dialog).getByDisplayValue('Revisar'), { target: { value: 'Revisar recibos' } });
  fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Mover tarea Revisar recibos' }), { key: 'ArrowDown' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Quitar hora' }));
  expect(within(dialog).getByLabelText('Hora de momento')).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Crear recordatorio' }));
  const task = useWorkspace.getState().tasks.at(-1)!;
  expect(task.due).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(task.checklist.map((item) => item.text)).toEqual(['Separar', 'Revisar recibos']);
  expect(task.done).toBe(false);
});


it('marks only elapsed events and reminders as done in week and month views', () => {
  const now = new Date();
  const past = new Date(now.getTime() - 60000).toISOString();
  const future = new Date(now.getTime() + 3600000).toISOString();
  useWorkspace.setState({
    calendarEvents: [
      { id: 'past-event', title: 'Pasado', start: new Date(now.getTime() - 3600000).toISOString(), end: past, color: 'green' },
      { id: 'future-event', title: 'En curso', start: past, end: future, color: 'purple' },
    ],
    tasks: [
      { id: 'past-reminder', title: 'Pasado', reminder: true, due: past, done: false, checklist: [] },
      { id: 'future-reminder', title: 'Futuro', reminder: true, due: future, done: true, checklist: [] },
    ],
  });
  render(<CalendarView />);
  for (const view of ['Semana', 'Mes']) {
    fireEvent.click(screen.getByRole('button', { name: view }));
    expect(screen.getByRole('button', { name: 'Evento: Pasado' })).toHaveClass('done');
    expect(screen.getByRole('button', { name: 'Evento: En curso' })).not.toHaveClass('done');
    expect(screen.getByRole('button', { name: 'Recordatorio: Pasado' })).toHaveClass('done');
    expect(screen.getByRole('button', { name: 'Recordatorio: Futuro' })).not.toHaveClass('done');
  }
  fireEvent.click(screen.getByRole('button', { name: 'Evento: Pasado' }));
  expect(within(screen.getByRole('dialog', { name: 'Editar evento' })).getByText('Terminado')).toBeInTheDocument();
});

it('opens a notification reminder on home after starting from another screen, including an older date', async () => {
  useWorkspace.setState({ activeView: 'note', tasks: [{ id: 'notified', title: 'Aviso recibido', due: '2026-09-10T08:00:00+02:00', reminder: true, done: false, checklist: [] }] });
  openNotification({ id: 'tap-cold-start', targetId: 'task:notified' });
  expect(useWorkspace.getState().activeView).toBe('calendar');
  render(<CalendarView />);
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'Editar recordatorio' })).toBeInTheDocument());
  expect(screen.getByLabelText('Título del recordatorio')).toHaveValue('Aviso recibido');
  expect(screen.getByLabelText('Día del recordatorio')).toHaveValue('2026-09-10');
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar recordatorio' }));
  act(() => openNotification({ id: 'second-tap', targetId: 'task:notified' }));
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'Editar recordatorio' })).toBeInTheDocument());
});

it('returns to home safely when the notification refers to a deleted reminder', async () => {
  useWorkspace.setState({ activeView: 'settings', tasks: [] });
  openNotification({ id: 'deleted-tap', targetId: 'task:deleted' });
  render(<CalendarView />);
  await waitFor(() => expect(useNotificationNavigation.getState().request).toBeNull());
  expect(useWorkspace.getState().activeView).toBe('calendar');
  expect(screen.queryByRole('dialog', { name: 'Editar recordatorio' })).toBeNull();
});

it('saves a tick at once and keeps ticks made on the widget while the editor is open', () => {
  const start = new Date(); start.setHours(10, 0, 0, 0);
  useWorkspace.setState({ calendarEvents: [{ id: 'event-test', title: 'Study session', start: start.toISOString(), end: new Date(start.getTime() + 3600000).toISOString(), color: 'green', checklist: [{ id: 'a', text: 'Read', done: false }, { id: 'b', text: 'Write', done: false }] }] });
  render(<CalendarView />);
  fireEvent.click(screen.getByRole('button', { name: 'Evento: Study session' }));
  const dialog = screen.getByRole('dialog', { name: 'Editar evento' });
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Read' }));
  expect(useWorkspace.getState().calendarEvents[0].checklist?.[0].done).toBe(true);
  // A tick arriving from the widget shows in the open editor and survives saving it.
  act(() => { const event = useWorkspace.getState().calendarEvents[0]; useWorkspace.getState().updateEvent({ ...event, checklist: event.checklist!.map((item) => item.id === 'b' ? { ...item, done: true } : item) }); });
  expect(within(dialog).getByRole('checkbox', { name: 'Write' })).toHaveAttribute('aria-checked', 'true');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
  expect(useWorkspace.getState().calendarEvents[0].checklist?.map((item) => item.done)).toEqual([true, true]);
});

describe('dates', () => {
  it('steps month by month from the 31st without skipping February', () => {
    vi.useFakeTimers({ now: new Date(2027, 0, 31, 12), toFake: ['Date'] });
    try {
      const { container } = render(<CalendarView />);
      fireEvent.click(screen.getByRole('button', { name: 'Mes' }));
      fireEvent.click(container.querySelectorAll('.calendar-controls > .round-button')[1]);
      expect(container.querySelectorAll('.month-day:not(.outside)')).toHaveLength(28);
    } finally { vi.useRealTimers(); }
  });

  it('keeps the duration when the start moves to another day', () => {
    render(<CalendarView />);
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }));
    const dialog = screen.getByRole('dialog', { name: 'Crear en el calendario' });
    fireEvent.change(within(dialog).getByLabelText('Hora de inicio'), { target: { value: '10:00' } });
    fireEvent.change(within(dialog).getByLabelText('Día de inicio'), { target: { value: '2030-05-10' } });
    expect(within(dialog).getByLabelText('Día de fin')).toHaveValue('2030-05-10');
    expect(within(dialog).getByLabelText('Hora de fin')).toHaveValue('11:00');
  });
});

describe('hours of the day view', () => {
  it('has the 24 hours and the current time, with all-day reminders outside what scrolls', () => {
    const today = new Date(), due = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
    useWorkspace.setState({ tasks: [{ id: 'all-day', title: 'Birthday', done: false, reminder: true, due, checklist: [] }] });
    const props = { day: today, now: today, events: useWorkspace.getState().calendarEvents, tasks: useWorkspace.getState().tasks, onOpenEvent: vi.fn(), onOpenTask: vi.fn(), onUpdateEvent: vi.fn(), onUpdateTask: vi.fn(), scroller: { current: null } };
    const { container, rerender } = render(<DayAgenda {...props} />);
    const scroller = container.querySelector<HTMLElement>('.agenda-hours')!;
    expect(scroller.querySelectorAll('[data-hour]')).toHaveLength(25);
    expect(scroller.querySelectorAll('.agenda-now')).toHaveLength(1);
    const box = within(scroller).getByRole('button', { name: 'Evento: Study session' }).parentElement!;
    expect(box.style.top).toContain('* 10)');
    expect(box.style.height).toContain('* 1)');
    expect(within(scroller).queryByText('Birthday')).toBeNull();
    expect(screen.getByText('Birthday')).toBeInTheDocument();
    rerender(<DayAgenda {...props} events={[]} tasks={[]} />);
    expect(container.querySelectorAll('[data-hour]')).toHaveLength(25);
  });
});

describe('double tap', () => {
  it('creates on the touched day, and a single tap or an existing event does not', () => {
    render(<CalendarView />);
    const today = new Date(), column = document.querySelector<HTMLElement>('.day-column.current')!, count = document.querySelectorAll('.time-column [data-hour]').length;
    const first = Number(document.querySelector<HTMLElement>('.time-column span')!.dataset.hour);
    column.getBoundingClientRect = () => ({ top: 0, height: count * 60 }) as DOMRect;
    const y = (17 - first) * 60 + 34;
    fireEvent.click(column, { clientX: 5, clientY: y });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(column, { clientX: 8, clientY: y + 3 });
    const dialog = screen.getByRole('dialog', { name: 'Crear en el calendario' });
    expect(within(dialog).getByLabelText('Hora de inicio')).toHaveValue('17:30');
    expect(within(dialog).getByLabelText('Hora de fin')).toHaveValue('18:30');
    expect(within(dialog).getByLabelText('Día de inicio')).toHaveValue([today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar creación' }));
    const event = screen.getByRole('button', { name: 'Evento: Study session' });
    fireEvent.click(event); fireEvent.click(event);
    expect(screen.queryByRole('dialog', { name: 'Crear en el calendario' })).toBeNull();
  });
});

describe('focus when creating', () => {
  it('goes to the title with a pointer, but touch screens keep the keyboard down', () => {
    const original = window.matchMedia;
    for (const touch of [false, true]) {
      window.matchMedia = ((query: string) => ({ matches: touch && query.includes('pointer: coarse') })) as unknown as typeof window.matchMedia;
      render(<CalendarView />);
      fireEvent.click(screen.getByRole('button', { name: 'Crear' }));
      const title = within(screen.getByRole('dialog', { name: 'Crear en el calendario' })).getByLabelText('Título');
      if (touch) expect(document.body).toHaveFocus(); else expect(title).toHaveFocus();
      cleanup();
    }
    window.matchMedia = original;
  });
});

describe('holding an item', () => {
  const start = () => { const date = new Date(); date.setHours(10, 0, 0, 0); return date; };
  it('opens a menu to edit or delete it, and the press does not count as a tap', () => {
    vi.useFakeTimers();
    try {
      render(<CalendarView />);
      const event = screen.getByRole('button', { name: 'Evento: Study session' });
      const hold = () => { fireEvent.pointerDown(event, { button: 0, isPrimary: true, pointerId: 1, pointerType: 'touch' }); act(() => { vi.advanceTimersByTime(500); }); fireEvent.pointerUp(window, { pointerId: 1 }); fireEvent.click(event); };
      hold();
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Editar' }));
      expect(screen.getByRole('dialog', { name: 'Editar evento' })).toBeInTheDocument();
      expect(screen.queryByRole('menu')).toBeNull();
      hold();
      vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
      fireEvent.click(screen.getByRole('menuitem', { name: 'Eliminar' }));
      expect(useWorkspace.getState().calendarEvents).toHaveLength(0);
    } finally { vi.useRealTimers(); }
  });

  it('moves keeping the length of an event, and the time or the whole day of a reminder', () => {
    const event = useWorkspace.getState().calendarEvents[0], day = new Date(2027, 4, 3), at = new Date(2027, 4, 3, 16, 15);
    expect(movedEvent(event, { day, at })).toMatchObject({ start: at.toISOString(), end: new Date(2027, 4, 3, 17, 15).toISOString() });
    expect(movedEvent(event, { day }).start).toBe(new Date(2027, 4, 3, 10).toISOString());
    const task = { id: 'r', title: 'R', done: false, reminder: true, due: start().toISOString(), checklist: [] };
    expect(movedTask(task, { day }).due).toBe(new Date(2027, 4, 3, 10).toISOString());
    expect(movedTask(task, { day, allDay: true }).due).toBe('2027-05-03');
    expect(movedTask({ ...task, due: '2027-01-01' }, { day }).due).toBe('2027-05-03');
  });
});

it('keeps a reminder without a day in sight, and does not let one be left without it', () => {
  useWorkspace.setState({ tasks: [{ id: 'lost', title: 'Perdido', reminder: true, done: false, checklist: [{ id: 'a', text: 'Parte', done: false }] }] });
  render(<CalendarView />);
  fireEvent.click(screen.getByRole('button', { name: /^Perdido: / }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Parte' }));
  expect(useWorkspace.getState().tasks[0]).toEqual(expect.objectContaining({ due: undefined, checklist: [expect.objectContaining({ done: true })] }));
  fireEvent.click(screen.getByRole('button', { name: 'Recordatorio: Perdido' }));
  const dialog = screen.getByRole('dialog', { name: 'Editar recordatorio' }), day = within(dialog).getByLabelText('Día del recordatorio');
  const today = (day as HTMLInputElement).value;
  fireEvent.change(day, { target: { value: '' } });
  fireEvent.submit(dialog);
  expect(screen.getByRole('dialog', { name: 'Editar recordatorio' })).toBeInTheDocument();
  fireEvent.change(day, { target: { value: today } });
  fireEvent.submit(dialog);
  expect(useWorkspace.getState().tasks[0].due).toBe(today);
});

it('does not delete an event on a double click', () => {
  render(<CalendarView />);
  fireEvent.doubleClick(screen.getByRole('button', { name: 'Evento: Study session' }));
  expect(useWorkspace.getState().calendarEvents).toHaveLength(1);
});
