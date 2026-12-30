import { beforeEach, describe, expect, it, vi } from 'vitest';
import { seedWorkspace } from '../data/seed';
import { useWorkspace } from '../store/useWorkspace';
import { askCleanup, askWeeksAhead, withWeeksQuestion } from './askPending';
import { assistantContext, cleanupDue, validSettings, withSuggestion } from './assistantSettings';

vi.mock('../lib/storage', () => ({ loadWorkspace: vi.fn(), preserveWorkspace: vi.fn(), scheduleSave: vi.fn() }));
vi.mock('../sync/syncEngine', () => ({ syncEngine: { publish: vi.fn(), subscribe: vi.fn() } }));

const DAY = 86_400_000;
const now = new Date();
const ago = (days: number) => new Date(now.getTime() - days * DAY).toISOString();
const later = (days: number) => new Date(now.getTime() + days * DAY);
const event = (id: string, days: number) => ({ id, title: id, start: ago(days), end: ago(days), color: 'green' as const });
const task = (id: string, days: number, extra: object) => ({ id, title: id, done: false, due: ago(days), checklist: [], ...extra });
const store = () => useWorkspace.getState();
const texts = () => (store().chatThreads.chat ?? []).map((message) => message.content);

describe('questions the AI asks on its own', () => {
  beforeEach(() => useWorkspace.setState({
    ...structuredClone(seedWorkspace), chatThreads: {}, pendingProposals: [], chatSessions: { chat: { id: 'chat', scope: 'global', title: '', createdAt: 1, updatedAt: 1 } },
    personalProfile: { answers: {}, notes: '', updatedAt: 1 },
    calendarEvents: [event('viejo', 9), event('movido', 9), event('reciente', 3)],
    tasks: [task('aviso', 9, { reminder: true }), task('hecha', 9, { done: true }), task('pendiente', 9, {}), task('nuevo', 2, { reminder: true })],
  }));

  it('offers to delete what is over a week old and deletes only that, once approved', () => {
    askCleanup('chat', now);
    const proposal = store().pendingProposals[0];
    expect(texts()[0]).toMatch(/2 eventos y 2 recordatorios.*una vez por semana/);
    expect(proposal.before).toMatch(/viejo.*\nmovido.*\naviso.*\nhecha/);
    expect(store().calendarEvents).toHaveLength(3);
    useWorkspace.setState({ calendarEvents: store().calendarEvents.map((item) => item.id === 'movido' ? { ...item, end: later(3).toISOString() } : item) });
    store().resolveProposal(proposal.id, 'approved');
    expect(store().calendarEvents.map((item) => item.id)).toEqual(['movido', 'reciente']);
    expect(store().tasks.map((item) => item.id)).toEqual(['pendiente', 'nuevo']);
  });

  it('waits a week after asking, unless the user chose another frequency', () => {
    askCleanup('chat', now);
    store().resolveProposal(store().pendingProposals[0].id, 'rejected');
    askCleanup('chat', later(3));
    expect(texts()).toHaveLength(1);
    askCleanup('chat', later(7));
    expect(texts()).toHaveLength(2);
    expect(texts()[1]).not.toContain('frecuencia');
    expect(cleanupDue({ lastCleanupAt: now.getTime(), cleanupEveryDays: 2 }, later(3))).toBe(true);
    expect(cleanupDue({ cleanupEveryDays: 0 }, now)).toBe(false);
  });

  it('asks one thing a day: first how far ahead to prepare events, then the cleanup', () => {
    store().setProfileField('classes', '/Encargo hasta el 28 de mayo de 2099: crear cada semana Cálculo./');
    askWeeksAhead('chat', now); askCleanup('chat', now); askWeeksAhead('chat', now);
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toMatch(/cuántas semanas de antelación.*serán 2/);
    askWeeksAhead('chat', later(1)); askCleanup('chat', later(1));
    expect(texts()).toHaveLength(2);
    expect(texts()[1]).toContain('¿Los borro?');
  });

  it('asks how far ahead only once, together with the first routine it offers', () => {
    expect(withWeeksQuestion('Hola')).toBe('Hola');
    expect(withWeeksQuestion('¿Los creo?', 'clases')).toMatch(/^¿Los creo\?\n\n.*semanas de antelación/);
    expect(withWeeksQuestion('¿Y estos?', 'piscina')).toBe('¿Y estos?');
    store().setProfileField('classes', '/Encargo hasta el 28 de mayo de 2099: crear cada semana Cálculo./');
    askWeeksAhead('chat', now);
    expect(texts()).toEqual([]);
  });

  it('gives the model the dates of each weekday instead of letting it count them', () => {
    expect(assistantContext(undefined, new Date(2027, 1, 20, 23)).content).toContain('Monday: 2027-02-22, 2027-03-01, 2027-03-08, 2027-03-15\n');
  });

  it('accepts only sensible settings and remembers what was offered', () => {
    expect(validSettings({ weeksAhead: 3, cleanupEveryDays: 0 })).toEqual({ weeksAhead: 3, cleanupEveryDays: 0 });
    expect(validSettings({ weeksAhead: 0, cleanupEveryDays: '7' })).toEqual({});
    expect(withSuggestion({ suggested: ['clases'] }, ' piscina ')).toEqual({ suggested: ['clases', 'piscina'] });
    expect(withSuggestion(undefined, '')).toEqual({});
  });
});
