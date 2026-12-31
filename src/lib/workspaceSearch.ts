import { matchesExercise } from '../gym/catalog';
import type { CalendarEvent, ChatMessageRecord, ChatSession, Exercise, Note, Task } from '../types';
import { plain, searchNotes, searchWords, snippetAt, type NoteMatch } from './noteSearch';
import { reminderDate } from './reminderTime';

export type SearchResult = { titleMatch: boolean; snippet?: string } & (
  | { kind: 'note'; id: string; match: NoteMatch }
  | { kind: 'event'; id: string; event: CalendarEvent }
  | { kind: 'task'; id: string; task: Task }
  | { kind: 'exercise'; id: string; exercise: Exercise }
  | { kind: 'chat'; id: string; session: ChatSession });

export interface SearchSource {
  notes: Note[]; events: CalendarEvent[]; tasks: Task[]; exercises: Exercise[]; chats: ChatSession[]; messages: Record<string, ChatMessageRecord[]>;
}

type Text = { text: string; plain: string };
const ready = (text: string): Text => ({ text, plain: plain(text) });
// Messages are replaced, never changed in place, so their text is prepared only once.
const cache = new WeakMap<ChatMessageRecord, Text>();
function messageText(message: ChatMessageRecord) {
  let entry = cache.get(message);
  if (!entry) { entry = ready(message.content.replace(/[*`#]+/g, '').replace(/\s+/g, ' ').trim()); cache.set(message, entry); }
  return entry;
}

/** Every word has to be somewhere, in the title or in the rest. The excerpt comes from the part with most of them. */
function find(words: string[], title: string, parts: Text[]): { titleMatch: boolean; snippet?: string } | undefined {
  const name = plain(title);
  if (words.every((word) => name.includes(word))) return { titleMatch: true };
  if (!words.every((word) => name.includes(word) || parts.some((part) => part.plain.includes(word)))) return undefined;
  const hits = (part: Text) => words.filter((word) => part.plain.includes(word));
  const best = parts.reduce((top, part) => hits(part).length > hits(top).length ? part : top);
  return { titleMatch: false, snippet: snippetAt(best.text, best.plain.indexOf(hits(best)[0]), 90) };
}

/** What is coming first, from the soonest; then what has passed, from the latest. Without a date, it counts as now. */
function byTime(now: number) {
  const at = (result: SearchResult) => {
    const time = result.kind === 'event' ? new Date(result.event.end).getTime() : result.kind === 'task' && result.task.due ? reminderDate(result.task.due).getTime() : now;
    return Number.isNaN(time) ? now : time;
  };
  return (a: SearchResult, b: SearchResult) => { const x = at(a) - now, y = at(b) - now; return x >= 0 !== y >= 0 ? y - x : x >= 0 ? x - y : y - x; };
}

/** Searches the whole workspace. Titles go first; each kind has a limit so that none buries the others. */
export function searchWorkspace(source: SearchSource, query: string, now = Date.now()): SearchResult[] {
  const words = searchWords(query);
  if (!words.length) return [];
  const checklist = (items: Array<{ text: string }> = []) => items.map((item) => ready(item.text));
  const notes = searchNotes(source.notes, query).map((match): SearchResult => ({ kind: 'note', id: match.note.id, match, titleMatch: match.titleMatch, snippet: match.blocks[0]?.snippet }));
  const calendar = [
    ...source.events.flatMap((event): SearchResult[] => { const found = find(words, event.title, [...(event.notes ? [ready(event.notes)] : []), ...checklist(event.checklist)]); return found ? [{ kind: 'event', id: event.id, event, ...found }] : []; }),
    ...source.tasks.flatMap((task): SearchResult[] => { const found = find(words, task.title, checklist(task.checklist)); return found ? [{ kind: 'task', id: task.id, task, ...found }] : []; }),
  ].sort(byTime(now));
  const exercises = source.exercises.filter((exercise) => matchesExercise(exercise, query))
    .map((exercise): SearchResult => ({ kind: 'exercise', id: exercise.id, exercise, titleMatch: Boolean(find(words, exercise.name, [])) }));
  const chats = [...source.chats].sort((a, b) => b.updatedAt - a.updatedAt)
    .flatMap((session): SearchResult[] => { const messages = source.messages[session.id] ?? [], found = messages.length ? find(words, session.title, messages.map(messageText)) : undefined; return found ? [{ kind: 'chat', id: session.id, session, ...found }] : []; });
  const titlesFirst = (a: SearchResult, b: SearchResult) => Number(b.titleMatch) - Number(a.titleMatch);
  return [notes.slice(0, 20), ...[calendar, exercises, chats].map((found) => found.sort(titlesFirst).slice(0, 10))].flat().sort(titlesFirst);
}
