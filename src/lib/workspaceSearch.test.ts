import { expect, it } from 'vitest';
import type { CalendarEvent, ChatMessageRecord, ChatSession, Note, Task } from '../types';
import { allExercises } from '../gym/catalog';
import { searchWorkspace, type SearchSource } from './workspaceSearch';

const now = new Date('2026-03-10T12:00:00').getTime();
const event = (id: string, title: string, day: string, extra = {}) => ({ id, title, start: `${day}T09:00:00`, end: `${day}T10:00:00`, color: 'green', ...extra }) as CalendarEvent;
const message = (id: string, content: string) => ({ id, role: 'assistant', content, createdAt: 1 }) as ChatMessageRecord;
const chat = (id: string, title: string, updatedAt = 1) => ({ id, title, scope: 'global', createdAt: 1, updatedAt }) as ChatSession;
const source: SearchSource = {
  notes: [{ id: 'n', title: 'Física', emoji: '', projectId: 'p', updatedAt: 1, strokes: [], blocks: [{ id: 'b', type: 'text', content: '<p>Examen de óptica</p>', x: 0, y: 0, width: 1, height: 1 }] } as Note],
  events: [event('past', 'Examen', '2026-03-01'), event('far', 'Examen', '2026-05-01'), event('soon', 'Exámen', '2026-03-11'), event('list', 'Compra', '2026-03-12', { checklist: [{ id: 'i', text: 'Pan integral', done: false }] })],
  tasks: [{ id: 'undated', title: 'Estudiar el examen', done: false, reminder: true, checklist: [] } as Task],
  exercises: allExercises([]), chats: [chat('c', 'Dudas'), chat('empty', 'Examen')], messages: { c: [message('m1', 'Hola'), message('m2', 'El **examen** será largo')] },
};
const ids = (query: string) => searchWorkspace(source, query, now).map((result) => result.id);

it('finds every kind, titles first and the calendar from what comes next', () => {
  expect(ids('examen')).toEqual(['undated', 'soon', 'far', 'past', 'n', 'c']);
  expect(searchWorkspace(source, 'examen largo', now)).toMatchObject([{ id: 'c', titleMatch: false, snippet: 'El examen será largo' }]);
});
it('looks inside checklists and across the title and the rest', () => {
  expect(searchWorkspace(source, 'compra pan', now)).toMatchObject([{ kind: 'event', id: 'list', snippet: 'Pan integral' }]);
});
it('finds exercises by their other names, and nothing without words', () => {
  expect(ids('mariposa')).toEqual(['x-contractora-pec-deck']);
  expect(ids(' . ')).toEqual([]);
  expect(ids('zzzz')).toEqual([]);
});
