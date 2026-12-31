import type { CanvasBlock, Note } from '../types';

export interface NoteMatch { note: Note; titleMatch: boolean; blocks: Array<{ block: CanvasBlock; snippet: string }> }

/** Same length as the original, so positions found here are valid in the visible text. */
export const plain = (text: string) => [...text].map((letter) => { const base = letter.normalize('NFD')[0].toLowerCase(); return base.length === letter.length ? base : letter; }).join('');
const withoutTags = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export const searchWords = (query: string) => [...new Set(plain(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean))];

export function blockText(block: CanvasBlock): string {
  if (block.type === 'image') return withoutTags(block.caption ?? '');
  if (block.type === 'drawing') return '';
  if (block.type === 'code') return block.content.replace(/\s+/g, ' ').trim();
  if (block.type === 'table' || block.type === 'checklist') {
    try {
      const rows: unknown = JSON.parse(block.content);
      if (Array.isArray(rows)) return withoutTags(rows.flatMap((row) => Array.isArray(row) ? row.map(String) : [String((row as { text?: unknown })?.text ?? '')]).join(' · '));
    } catch { /* Shown as it is below. */ }
  }
  return withoutTags(block.content);
}

// Stored blocks are replaced, never changed in place, so their text is prepared only once.
const cache = new WeakMap<CanvasBlock, { text: string; plain: string }>();
function prepared(block: CanvasBlock) {
  let entry = cache.get(block);
  if (!entry) { const text = blockText(block); entry = { text, plain: plain(text) }; cache.set(block, entry); }
  return entry;
}

export function snippetAt(text: string, position: number, length: number): string {
  const start = position <= length / 3 ? 0 : text.indexOf(' ', position - Math.floor(length / 3)) + 1 || position;
  return `${start ? '…' : ''}${text.slice(Math.min(start, position), Math.min(start, position) + length).trim()}${Math.min(start, position) + length < text.length ? '…' : ''}`;
}

/** Notes that contain every word of the query, in the title or the content. Accents and capitals do not matter. */
export function searchNotes(notes: Note[], query: string, options: { snippetLength?: number; blocksPerNote?: number } = {}): NoteMatch[] {
  const words = searchWords(query);
  if (!words.length) return [];
  const { snippetLength = 90, blocksPerNote = 1 } = options;
  const found: Array<NoteMatch & { score: number }> = [];
  for (const note of notes) {
    const title = plain(note.title);
    const entries = note.blocks.filter((block) => !block.isTitle).map((block) => ({ block, ...prepared(block) }));
    if (!words.every((word) => title.includes(word) || entries.some((entry) => entry.plain.includes(word)))) continue;
    const blocks = entries.map((entry) => ({ ...entry, hits: words.filter((word) => entry.plain.includes(word)) })).filter((entry) => entry.hits.length)
      .sort((a, b) => b.hits.length - a.hits.length);
    const titleMatch = words.every((word) => title.includes(word));
    found.push({
      note, titleMatch, score: (titleMatch ? 100 : 0) + (blocks[0]?.hits.length ?? 0),
      blocks: blocks.slice(0, blocksPerNote).map(({ block, text, plain: searchable, hits }) => ({ block, snippet: snippetAt(text, searchable.indexOf(hits[0]), snippetLength) })),
    });
  }
  return found.sort((a, b) => b.score - a.score || b.note.updatedAt - a.note.updatedAt).map(({ note, titleMatch, blocks }) => ({ note, titleMatch, blocks }));
}
