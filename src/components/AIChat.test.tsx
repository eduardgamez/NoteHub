import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiProvider } from '../ai/provider';
import { seedWorkspace } from '../data/seed';
import { useWorkspace } from '../store/useWorkspace';
import { AIChat } from './AIChat';
// Loaded on demand by the chat; loading it here keeps a busy computer from timing the tests out.
import './AIMessageContent';

vi.mock('../lib/storage', () => ({ loadWorkspace: vi.fn(), preserveInBackground: vi.fn(), scheduleSave: vi.fn() }));
vi.mock('../sync/syncEngine', () => ({ syncEngine: { publish: vi.fn(), subscribe: vi.fn() } }));
vi.mock('../ai/provider', async (original) => ({
  ...await original<typeof import('../ai/provider')>(),
  aiProvider: { complete: vi.fn() }, getProviderStatus: vi.fn().mockResolvedValue(null), getCodexModels: vi.fn().mockResolvedValue([]),
}));

vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
const complete = vi.mocked(aiProvider.complete);
const purposes = () => complete.mock.calls.map(([, , options]) => options?.purpose ?? 'chat');
const profile = () => useWorkspace.getState().personalProfile;
// The changed words are marked, so the text is in several pieces.
const memoryChange = (text: string) => (_: string, element: Element | null) => Boolean(element?.matches('.diff-row.memory') && element.textContent?.endsWith(text));
async function ask(text: string, calls: number) {
  const input = screen.getAllByRole('textbox').at(-1)!;
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(complete).toHaveBeenCalledTimes(calls));
}

describe('memory review in the chat', () => {
  beforeEach(() => {
    complete.mockReset();
    useWorkspace.setState({ ...structuredClone(seedWorkspace), chatThreads: {}, chatSessions: {}, activeChatIds: {}, pendingProposals: [], personalProfile: { answers: { events: 'Mi viaje a Roma es en marzo\n/Cursa el semestre de otoño./' }, notes: '', updatedAt: 5 } });
  });
  afterEach(cleanup);

  it('answers a greeting, then reviews once a day, says what changed and asks before touching user text', async () => {
    complete.mockResolvedValueOnce({ text: 'Hola' }).mockResolvedValueOnce({ text: 'He anotado que el semestre terminó.', memoryChanges: [
      { from: ['m2'], field: 'background', value: 'Terminó el semestre de otoño.' }, { from: ['m1'], field: 'events', value: 'Mi viaje a Roma es en abril' },
    ] }).mockResolvedValue({ text: 'Vale' });
    render(<AIChat global />);
    await ask('hola', 2);
    expect(purposes()).toEqual(['chat', 'memory-review']);
    await screen.findByText(/He anotado que el semestre terminó/);
    expect(profile().answers).toEqual({ events: 'Mi viaje a Roma es en marzo', background: '/Terminó el semestre de otoño./' });
    expect(screen.getByText(memoryChange('Mi viaje a Roma es en marzo'))).toBeInTheDocument();
    expect(screen.getByText(memoryChange('Mi viaje a Roma es en abril'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Aprobar/ }));
    expect(profile().answers.events).toBe('Mi viaje a Roma es en abril');
    await ask('¿Qué tal?', 3);
    await screen.findByText('Vale');
    expect(purposes()).toEqual(['chat', 'memory-review', 'chat']);
  });

  it('proposes a surgical change to user text when told something new', async () => {
    useWorkspace.setState({ personalProfile: { ...profile(), lastReviewAt: Date.now() } });
    complete.mockResolvedValueOnce({ text: 'Te propongo el cambio.', proposals: [{ kind: 'profile.update', title: 'Viaje', description: '', after: '', payload: { field: 'events', line: 'Mi viaje a Roma es en marzo', value: 'Mi viaje a Roma es en mayo' } }] });
    render(<AIChat global />);
    await ask('al final voy en mayo', 1);
    await screen.findByText(memoryChange('Mi viaje a Roma es en mayo'));
    expect(profile().answers.events).toContain('en marzo');
    useWorkspace.getState().setProfileField('events', 'Otro texto');
    fireEvent.click(screen.getByRole('button', { name: /Aprobar/ }));
    await screen.findByText(/ha cambiado desde la propuesta/);
    expect(profile().answers.events).toBe('Otro texto');
  });

  it('proposes the missing events of a standing request once, as ordinary events', async () => {
    const start = new Date(Date.now() + 86_400_000); start.setSeconds(0, 0);
    const missing = { kind: 'calendar.create' as const, title: 'Cálculo', description: '', after: '', payload: { title: 'Cálculo', start: start.toISOString(), end: new Date(start.getTime() + 3_600_000).toISOString() } };
    useWorkspace.setState({ calendarEvents: [], personalProfile: { answers: { classes: '/Encargo hasta el 28 de mayo de 2099: crear cada semana Cálculo./' }, notes: '', updatedAt: 5 } });
    complete.mockResolvedValueOnce({ text: 'Hola' }).mockResolvedValueOnce({ text: '', memoryChanges: [], proposals: [missing, missing] });
    render(<AIChat global />);
    await ask('hola', 2);
    expect(complete.mock.calls[1][1].map((item) => item.type)).toContain('calendar-events');
    await screen.findByText(/Falta 1 evento de lo que me encargaste/);
    expect(useWorkspace.getState().calendarEvents).toEqual([]);
    expect(screen.getByText(/^Cálculo ·/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Aprobar/ }));
    expect(useWorkspace.getState().calendarEvents).toMatchObject([{ title: 'Cálculo', start: missing.payload.start }]);
  });

  it('keeps the memory unmarked when a review fails, and reviews again when asked', async () => {
    complete.mockResolvedValueOnce({ text: 'Primera' }).mockRejectedValueOnce(new Error('Sin conexión'))
      .mockResolvedValueOnce({ text: 'Segunda' }).mockResolvedValueOnce({ text: 'La reviso.', reviewMemory: true }).mockResolvedValueOnce({ text: '', memoryChanges: [] });
    render(<AIChat global />);
    await ask('uno', 2);
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(profile().lastReviewAt).toBeUndefined();
    await ask('dos', 3);
    await screen.findByText('Segunda');
    await ask('ordena mi memoria', 5);
    await waitFor(() => expect(profile().lastReviewAt).toBeTypeOf('number'));
    expect(purposes()).toEqual(['chat', 'memory-review', 'chat', 'chat', 'memory-review']);
  });
});

describe('calendar changes from the chat', () => {
  afterEach(cleanup);
  const event = { id: 'event-a', title: 'Dentista inventado', start: '2027-01-12T10:00:00.000Z', end: '2027-01-12T11:00:00.000Z', color: 'green' as const };
  const move = { text: 'Propongo moverlo.', proposals: [{ kind: 'calendar.update' as const, title: 'Mover', description: '', after: '', payload: { eventId: 'event-a', start: '2027-01-13T10:00:00Z' } }] };
  beforeEach(() => {
    complete.mockReset();
    useWorkspace.setState({ ...structuredClone(seedWorkspace), chatThreads: {}, chatSessions: {}, activeChatIds: {}, pendingProposals: [], calendarEvents: [event], personalProfile: { answers: {}, notes: '', updatedAt: 5 } });
    complete.mockResolvedValueOnce({ text: '', readWorkspace: ['calendar'] }).mockResolvedValueOnce(move);
  });

  it('moves an event when the proposal is approved', async () => {
    render(<AIChat global />);
    await ask('Mueve el dentista a mañana', 2);
    fireEvent.click(await screen.findByRole('button', { name: 'Aprobar' }));
    expect(useWorkspace.getState().calendarEvents).toEqual([{ ...event, start: '2027-01-13T10:00:00.000Z', end: '2027-01-13T11:00:00.000Z' }]);
  });

  it('keeps an edit made after the proposal and moves only what was asked', async () => {
    render(<AIChat global />);
    await ask('Mueve el dentista a mañana', 2);
    const approve = await screen.findByRole('button', { name: 'Aprobar' });
    act(() => useWorkspace.getState().updateEvent({ ...event, title: 'Otro título' }));
    fireEvent.click(approve);
    expect(useWorkspace.getState().calendarEvents[0].start).toBe(event.start);
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar datos actuales' }));
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
    expect(useWorkspace.getState().calendarEvents[0]).toMatchObject({ title: 'Otro título', start: '2027-01-13T10:00:00.000Z' });
  });
});

describe('very long chats', () => {
  afterEach(cleanup);
  it('answers first, then condenses the older part once', async () => {
    complete.mockReset();
    const thread = Array.from({ length: 42 }, (_, index) => ({ id: `m${index}`, role: index % 2 ? 'assistant' as const : 'user' as const, content: `Mensaje ${index}`, createdAt: index }));
    useWorkspace.setState({ ...structuredClone(seedWorkspace), pendingProposals: [], personalProfile: { answers: {}, notes: '', updatedAt: 5 }, chatSessions: { long: { id: 'long', scope: 'global', title: 'Largo', createdAt: 1, updatedAt: 1 } }, chatThreads: { long: thread }, activeChatIds: { global: 'long' } });
    complete.mockResolvedValueOnce({ text: 'Respuesta' }).mockResolvedValueOnce({ text: 'Lo antiguo, resumido' }).mockResolvedValue({ text: 'Otra' });
    render(<AIChat global />);
    await ask('Sigue', 2);
    expect(complete.mock.calls[0][0]).toHaveLength(43);
    expect(complete.mock.calls[1][2]?.purpose).toBe('summarize');
    await waitFor(() => expect(useWorkspace.getState().chatSessions.long.summary).toBe('Lo antiguo, resumido'));
    await screen.findByRole('button', { name: 'Enviar' });
    await ask('Y ahora', 3);
    expect(complete.mock.calls[2][0]).toHaveLength(21);
    expect(complete.mock.calls[2][1].find((item) => item.id === 'conversation-summary')?.content).toContain('Lo antiguo, resumido');
    expect(useWorkspace.getState().chatThreads.long).toHaveLength(46);
  });
});
