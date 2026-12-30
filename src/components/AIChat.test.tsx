import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiProvider } from '../ai/provider';
import { localDay } from '../ai/dailyProfileReview';
import { seedWorkspace } from '../data/seed';
import { useWorkspace } from '../store/useWorkspace';
import { AIChat } from './AIChat';

vi.mock('../lib/storage', () => ({ loadWorkspace: vi.fn(), preserveWorkspace: vi.fn(), scheduleSave: vi.fn() }));
vi.mock('../sync/syncEngine', () => ({ syncEngine: { publish: vi.fn(), subscribe: vi.fn() } }));
vi.mock('../ai/provider', async (original) => ({
  ...await original<typeof import('../ai/provider')>(),
  aiProvider: { complete: vi.fn() }, getProviderStatus: vi.fn().mockResolvedValue(null), getCodexModels: vi.fn().mockResolvedValue([]),
}));

vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
const complete = vi.mocked(aiProvider.complete);
const reviewed = (call: number) => complete.mock.calls[call][1].some((item) => item.id === 'daily-memory-review');
async function ask(text: string, calls: number) {
  const input = screen.getAllByRole('textbox').at(-1)!;
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(complete).toHaveBeenCalledTimes(calls));
}

describe('daily memory review in the chat', () => {
  beforeEach(() => {
    complete.mockReset();
    useWorkspace.setState({ ...structuredClone(seedWorkspace), chatThreads: {}, chatSessions: {}, activeChatIds: {}, personalProfile: { answers: { events: '/Viaje a Roma el 12 de diciembre./' }, notes: '', updatedAt: 5 } });
  });
  afterEach(cleanup);

  it('reviews with the first message of the day, even a greeting, and not again', async () => {
    complete.mockResolvedValueOnce({ text: 'Hola', profileUpdates: [{ field: 'events', value: '(eliminar)', replace: [{ field: 'events', value: 'Viaje a Roma el 12 de diciembre.' }] }] });
    complete.mockResolvedValue({ text: 'Vale' });
    useWorkspace.getState().setProfileField('notes', 'Vive en una ciudad inventada');
    render(<AIChat global />);
    await ask('hola', 1);
    expect(reviewed(0)).toBe(true);
    expect(complete.mock.calls[0][1].find((item) => item.id === 'personal-profile')?.content).toContain('Roma');
    await waitFor(() => expect(useWorkspace.getState().personalProfile).toMatchObject({ answers: { events: '' }, reviewedOn: localDay(new Date()) }));
    await screen.findByText('Hola');
    await ask('¿Qué tal?', 2);
    expect(reviewed(1)).toBe(false);
  });

  it('applies every update of the review but at most 3 in other messages', async () => {
    const facts = (prefix: string) => ({ text: prefix, profileUpdates: [1, 2, 3, 4, 5].map((n) => ({ field: 'notes' as const, value: `${prefix} ${n}` })) });
    complete.mockResolvedValueOnce(facts('Revisado')).mockResolvedValueOnce(facts('Normal'));
    render(<AIChat global />);
    await ask('uno', 1);
    await waitFor(() => expect(useWorkspace.getState().personalProfile.notes.match(/Revisado/g)).toHaveLength(5));
    await ask('dos', 2);
    await waitFor(() => expect(useWorkspace.getState().personalProfile.notes.match(/Normal/g)).toHaveLength(3));
  });

  it('tries again with the next message when the first request fails', async () => {
    complete.mockRejectedValueOnce(new Error('Sin conexión')).mockResolvedValue({ text: 'Vale' });
    render(<AIChat global />);
    await ask('uno', 1);
    await screen.findByText(/Sin conexión/);
    expect(useWorkspace.getState().personalProfile.reviewedOn).toBeUndefined();
    await ask('dos', 2);
    expect(reviewed(1)).toBe(true);
    await waitFor(() => expect(useWorkspace.getState().personalProfile.reviewedOn).toBe(localDay(new Date())));
  });
});
