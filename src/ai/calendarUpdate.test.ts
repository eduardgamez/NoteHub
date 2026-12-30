import { expect, it } from 'vitest';
import { updatedEvent, updatedTask } from './calendarUpdate';

const event = { id: 'e', title: 'Dentista', start: '2027-01-12T10:00:00.000Z', end: '2027-01-12T11:30:00.000Z', color: 'green' as const, notes: 'Llevar informe' };
const task = { id: 't', title: 'Pagar', done: false, due: '2027-01-13T09:00:00.000Z', reminder: true, checklist: [{ id: 'a', text: 'Uno', done: true }, { id: 'b', text: 'Dos', done: false }] };

it('moves an event keeping its duration and everything else', () => {
  expect(updatedEvent(event, { eventId: 'e', start: '2027-01-14T17:00:00+01:00' })).toEqual({ ...event, start: '2027-01-14T16:00:00.000Z', end: '2027-01-14T17:30:00.000Z' });
});
it('refuses unreadable, reversed or empty changes', () => {
  expect(updatedEvent(event, { start: 'mañana' })).toBeNull();
  expect(updatedEvent(event, { end: '2027-01-12T09:00:00Z' })).toBeNull();
  expect(updatedEvent(event, {})).toBeNull();
  expect(updatedTask(task, { title: ' ' })).toBeNull();
});
it('changes a reminder and keeps the ticks of the items that stay', () => {
  const next = updatedTask(task, { due: '2027-02-01', checklist: ['Tres', 'Uno'] })!;
  expect(next.due).toBe('2027-02-01');
  expect(next.checklist.map(({ text, done }) => [text, done])).toEqual([['Tres', false], ['Uno', true]]);
  expect(updatedTask(task, { due: '' })!.due).toBeUndefined();
});
