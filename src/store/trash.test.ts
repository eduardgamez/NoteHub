import { beforeEach, expect, it, vi } from 'vitest';
import { seedWorkspace } from '../data/seed';
import { ensureTitleBlock } from '../lib/noteTitle';
import { syncEngine } from '../sync/syncEngine';
import type { CalendarEvent, Note } from '../types';
vi.mock('../lib/storage', () => ({ loadWorkspace: vi.fn(), preserveInBackground: vi.fn(), scheduleSave: vi.fn() }));
vi.mock('../sync/syncEngine', () => ({ syncEngine: { publish: vi.fn(), subscribe: vi.fn() } }));
import { compareCopy, joinItems, readCopy } from './backupCopy';
import { visibleTrash } from './trash';
import { useWorkspace, workspaceDataFrom } from './useWorkspace';

const DAY = 86_400_000;
const state = () => useWorkspace.getState();
const note = (id: string, folderId?: string): Note => ({ id, title: id, emoji: '◇', projectId: 'p', folderId, updatedAt: 1, blocks: [], strokes: [] });
const event = (id: string, title = id): CalendarEvent => ({ id, title, start: '2026-12-01T10:00', end: '2026-12-01T11:00', color: 'green' });
const entries = () => visibleTrash(state()).map((entry) => entry.id);
beforeEach(() => {
  useWorkspace.setState({ ...structuredClone(seedWorkspace), projects: [{ id: 'p', title: 'P', emoji: '◇', context: [] }], folders: [{ id: 'f', projectId: 'p', title: 'F', context: [] }, { id: 'g', projectId: 'p', parentId: 'f', title: 'G', context: [] }], notes: { a: ensureTitleBlock(note('a')), b: ensureTitleBlock(note('b', 'g')) }, trash: [], syncReceipts: [], history: {}, future: {} });
  vi.mocked(syncEngine.publish).mockClear();
});

it('restores a project with its folders and notes, and sends them to the other devices', () => {
  state().removeProject('p');
  expect(state().notes).toEqual({});
  expect(entries()).toEqual(['project:p']);
  state().restoreTrash('project:p');
  expect(Object.keys(state().notes).sort()).toEqual(['a', 'b']);
  expect(state().folders).toHaveLength(2);
  expect(entries()).toEqual([]);
  expect(vi.mocked(syncEngine.publish).mock.calls.at(-1)!.map((item) => item.kind)).toEqual(['project.upsert', 'folder.upsert', 'folder.upsert', 'note.upsert', 'note.upsert']);
});

it('restores a note with the folders and project deleted after it, and leaves the rest in the trash', () => {
  state().removeNote('b'); state().removeFolder('f'); state().removeProject('p');
  state().restoreTrash('note:b');
  expect([state().projects.map((item) => item.id), state().folders.map((item) => item.id).sort(), Object.keys(state().notes)]).toEqual([['p'], ['f', 'g'], ['b']]);
  expect(entries()).toEqual(['project:p']);
  state().restoreTrash('project:p');
  expect(Object.keys(state().notes).sort()).toEqual(['a', 'b']);
});

it('keeps only the last version of what is deleted twice, and forgets it after 30 days', () => {
  state().addEvent(event('e')); state().removeEvent('e'); state().restoreTrash('event:e');
  state().updateEvent(event('e', 'New')); state().removeEvent('e');
  expect(visibleTrash(state()).map((entry) => entry.title)).toEqual(['New']);
  expect(visibleTrash(state(), Date.now() + 29 * DAY)).toHaveLength(1);
  expect(visibleTrash(state(), Date.now() + 31 * DAY)).toHaveLength(0);
});

it('keeps what another device deleted, unless that was long ago', () => {
  const remove = (noteId: string, timestamp: number) => state().applyRemote({ kind: 'note.remove', noteId, source: 'x', opId: noteId, timestamp });
  remove('a', Date.now() - DAY); remove('b', Date.now() - 40 * DAY);
  expect(state().notes).toEqual({});
  expect(entries()).toEqual(['note:a']);
});

const copied = () => readCopy(JSON.stringify(workspaceDataFrom(state())))!;
it('adds what a copy has and is missing, without touching what is here', () => {
  state().addEvent(event('e', 'Before')); state().addEvent(event('gone'));
  const copy = copied();
  state().updateEvent(event('e', 'Now')); state().removeEvent('gone'); state().removeNote('a'); state().addEvent(event('newer'));
  const { missing, changed } = compareCopy(workspaceDataFrom(state()), copy);
  expect([missing.notes!.map((item) => item.id), missing.calendarEvents!.map((item) => item.id), changed.calendarEvents!.map((item) => item.title), changed.notes]).toEqual([['a'], ['gone'], ['Before'], []]);
  state().restoreItems(missing);
  const titles = () => state().calendarEvents.map((item) => item.title).sort();
  expect(titles()).toEqual(['Now', 'gone', 'newer']);
  expect(entries()).toEqual([]);
  state().restoreItems(joinItems({}, changed));
  expect(titles()).toEqual(['Before', 'gone', 'newer']);
  const again = compareCopy(workspaceDataFrom(state()), copy);
  expect(Object.values(again).flatMap((items) => Object.values(items).flat())).toEqual([]);
});

it('restores the memory only when it is empty, or on request', () => {
  state().setProfileField('notes', 'Old memory');
  const copy = copied();
  state().setProfileField('notes', 'New memory');
  expect(compareCopy(workspaceDataFrom(state()), copy)).toMatchObject({ changed: { profile: { notes: expect.stringContaining('Old memory') } } });
  state().setProfileField('notes', '');
  const { missing } = compareCopy(workspaceDataFrom(state()), copy);
  state().restoreItems(missing);
  expect(state().personalProfile.notes).toContain('Old memory');
});

it('rejects files that are not a copy', () => {
  for (const text of ['', 'title,start', '[]', '{}', '{"projects":[],"notes":[]}', '{"projects":[null],"notes":{}}', '{"projects":[],"notes":{"a":null}}']) expect(readCopy(text), text).toBeNull();
});
