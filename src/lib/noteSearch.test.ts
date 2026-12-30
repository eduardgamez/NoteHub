import { expect, it } from 'vitest';
import type { Note } from '../types';
import { searchNotes } from './noteSearch';

const block = (id: string, type: string, content: string, extra = {}) => ({ id, type, content, x: 0, y: 0, width: 1, height: 1, ...extra });
const note = (id: string, title: string, blocks: object[], updatedAt = 1) => ({ id, title, emoji: '', projectId: 'p', updatedAt, strokes: [], blocks }) as unknown as Note;
const notes = [
  note('a', 'Economía', [block('t', 'text', '<h1>Economía</h1>', { isTitle: true }), block('a1', 'text', `<p>${'Relleno '.repeat(30)}</p><p>La <b>elasticidad</b> de la demanda &amp; la oferta</p>`), block('a2', 'image', 'data:image/png;base64,elasticidad')]),
  note('b', 'Elasticidad', [block('b1', 'text', '<p>Otra cosa</p>')]),
  note('c', 'Tabla', [block('c1', 'table', '[["Tema","Física cuántica"]]'), block('c2', 'checklist', '[{"id":"x","text":"Repasar","done":false}]')]),
];

it('finds words inside notes, titles first, ignoring accents, tags and image data', () => {
  const found = searchNotes(notes, 'ELASTICÍDAD');
  expect(found.map((item) => item.note.id)).toEqual(['b', 'a']);
  expect(found[1].blocks).toHaveLength(1);
  expect(found[1].blocks[0]).toMatchObject({ block: { id: 'a1' } });
  expect(found[1].blocks[0].snippet).toContain('elasticidad de la demanda & la oferta');
  expect(found[1].blocks[0].snippet.length).toBeLessThan(95);
});
it('needs every word, across the title and the content', () => {
  expect(searchNotes(notes, 'economia demanda').map((item) => item.note.id)).toEqual(['a']);
  expect(searchNotes(notes, 'economia cuantica')).toEqual([]);
  expect(searchNotes(notes, 'fisica')[0].blocks[0].snippet).toBe('Tema · Física cuántica');
  expect(searchNotes(notes, 'repasar')).toHaveLength(1);
  expect(searchNotes(notes, ' . ')).toEqual([]);
});
