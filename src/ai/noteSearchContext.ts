import type { WorkspaceStateData } from '../types';
import { searchNotes } from '../lib/noteSearch';
import type { AIPermissions } from './permissions';
import type { AIContextItem } from './provider';

const NOTES_PER_QUERY = 8;

/** Tells the AI where something is, with short excerpts, so it opens only the blocks that matter. */
export function noteSearchContext(data: WorkspaceStateData, queries: string[], options: { projectId?: string; permissions?: AIPermissions }): { item: AIContextItem; blockIds: string[] } {
  if (options.permissions && !options.permissions.searchFiles) return { item: { id: 'note-search', type: 'note-search', content: 'Searching other files is disabled in the settings.' }, blockIds: [] };
  const notes = Object.values(data.notes).filter((note) => !options.projectId || note.projectId === options.projectId);
  const blockIds: string[] = [];
  const shown = new Set<string>();
  const parts = queries.map((query) => {
    const found = searchNotes(notes, query, { snippetLength: 160, blocksPerNote: 3 });
    const lines = found.slice(0, NOTES_PER_QUERY).map(({ note, blocks }) => {
      if (shown.has(note.id)) return `file ${note.id} (listed above)`;
      shown.add(note.id);
      return [`file ${note.id} ${JSON.stringify(note.title)}`, ...blocks.map(({ block, snippet }) => { blockIds.push(`${note.id}:${block.id}`); return `  block ${note.id}:${block.id} type=${block.type} ${JSON.stringify(snippet)}`; })].join('\n');
    });
    return `Query ${JSON.stringify(query)}: ${found.length ? `${found.length} ${found.length === 1 ? 'file' : 'files'}${found.length > NOTES_PER_QUERY ? `, best ${NOTES_PER_QUERY} shown` : ''}\n${lines.join('\n')}` : 'no matches'}`;
  });
  if (notes.some((note) => note.strokes.length)) parts.push('Handwriting is not searchable; the file map shows which files have ink.');
  return { item: { id: 'note-search', type: 'note-search', content: parts.join('\n') }, blockIds };
}
