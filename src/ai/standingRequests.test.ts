import { describe, expect, it } from 'vitest';
import type { CalendarEvent, PendingProposal } from '../types';
import { preparedUntil } from './assistantSettings';
import { hasStandingRequests, missingEvents, repeatingEvents, standingRequestContext } from './standingRequests';

const now = new Date(2027, 1, 17, 10); // Wednesday
const at = (day: number, hour: number) => new Date(2027, 1, day, hour).toISOString();
const event = (title: string, day: number, hour: number): CalendarEvent => ({ id: `${title}-${day}`, title, start: at(day, hour), end: at(day, hour + 1), color: 'green' });
const proposal = (title: string, day: number, hour: number) => ({ kind: 'calendar.create' as const, title, description: '', after: '', payload: { title, start: at(day, hour), end: at(day, hour + 1) } });

describe('standing requests', () => {
  it('are ordinary memory lines', () => {
    const profile = { answers: { classes: '/Encargo hasta el 28 de mayo de 2027: crear cada semana Cálculo, lunes de 9 a 10./' }, notes: '', updatedAt: 1 };
    expect(hasStandingRequests(profile)).toBe(true);
    expect(hasStandingRequests({ ...profile, answers: { classes: '/Trabaja por encargo./' } })).toBe(false);
  });

  it('prepare events for the chosen weeks and only list that period', () => {
    expect(preparedUntil(now, 1).getDate()).toBe(28);
    expect(preparedUntil(new Date(2027, 1, 21, 10), 1).getDate()).toBe(28);
    expect(preparedUntil(now)).toEqual(new Date(2027, 2, 7, 23, 59));
    const text = standingRequestContext([event('Pasado', 10, 9), event('Dentro', 22, 9), event('Lejano', 30, 9)], now, 1)[0].content;
    expect(text).toContain('Dentro');
    expect(text).not.toMatch(/Pasado|Lejano/);
  });

  it('never repeat events that exist, were rejected, are past or fall outside the period', () => {
    const rejected = { ...proposal('Física', 23, 9), id: 'r', threadId: 't', status: 'rejected', createdAt: 1 } as PendingProposal;
    const wanted = [proposal('cálculo ', 22, 9), proposal('Física', 23, 9), proposal('Pasada', 15, 9), proposal('Lejana', 40, 9), proposal('Nueva', 24, 9), proposal('Nueva', 24, 9), proposal('Otro nombre', 22, 9)];
    expect(missingEvents(wanted, [event('Cálculo', 22, 9)], [rejected], now, 1).map((item) => item.title)).toEqual(['Nueva']);
  });

  it('notices what the user keeps adding by hand, unless it is already prepared or over', () => {
    const weekly = (title: string, ...days: number[]) => days.map((day) => event(title, day, 9));
    const found = repeatingEvents([...weekly('Piscina', 4, 11, 18), ...weekly('Dos veces', 5, 12), ...weekly('Terminada', -10, -3, 4), ...weekly('Preparada', 12, 19, 26, 33)], now, 1);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^Piscina: Thursday 9:00-10:00, last one 2027-02-18T09:00/);
  });
});
