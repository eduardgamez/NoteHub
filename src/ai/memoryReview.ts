import type { ChatMessageRecord, PersonalProfile, ProfileField } from '../types';
import { profileQuestions } from './personalProfile';

type Section = ProfileField | 'notes';
export interface MemoryChange { from: string[]; field: Section; value: string }
interface MemoryLine { id: string; field: Section; text: string; ai: boolean }
export interface UserLineChange { field: Section; line: string; value: string }

const FIRST_REVIEW_DAYS = 7;
const MAX_MESSAGES = 30;
const MAX_MESSAGE_LENGTH = 300;
const MAX_LINE_LENGTH = 2400;
/** Marks the chat messages written by a review, so the next one does not repeat its questions. */
export const REVIEW_MESSAGE_PREFIX = 'memory-review-';

const sections: Array<{ field: Section; label: string }> = [...profileQuestions, { field: 'notes', label: 'Otros datos (memoria general)' }];
const isSection = (value: unknown): value is Section => sections.some((section) => section.field === value);

export function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function memoryLines(profile: PersonalProfile): MemoryLine[] {
  return sections.flatMap(({ field }) => (field === 'notes' ? profile.notes : profile.answers[field] ?? '').split('\n')
    .map((line) => line.trim()).filter(Boolean).map((line) => ({ field, line })))
    .map(({ field, line }, index) => {
      const marked = /^\/(.+)\/$/.exec(line);
      return { id: `m${index + 1}`, field, text: marked ? marked[1] : line, ai: Boolean(marked) };
    });
}

/** An empty memory is only reviewed when there is something else to look at, such as a routine in the calendar. */
export function needsDailyReview(profile: PersonalProfile, now: Date, hasMore = false): boolean {
  return (memoryLines(profile).length > 0 || hasMore) && (!profile.lastReviewAt || localDay(new Date(profile.lastReviewAt)) !== localDay(now));
}

export function memoryReviewContext(profile: PersonalProfile, chatThreads: Record<string, ChatMessageRecord[]>, now: Date, hidden: (text: string) => boolean = () => false): Array<{ id: string; type: string; content: string }> {
  const firstReview = new Date(now.getFullYear(), now.getMonth(), now.getDate() - FIRST_REVIEW_DAYS).getTime();
  const messages = Object.values(chatThreads).flat().sort((a, b) => a.createdAt - b.createdAt);
  const write = (items: ChatMessageRecord[]) => items.slice(-MAX_MESSAGES)
    .map((message) => `${localDay(new Date(message.createdAt))}: ${message.content.replace(/\s+/g, ' ').trim().slice(0, MAX_MESSAGE_LENGTH)}`).join('\n');
  const recent = write(messages.filter((message) => message.role === 'user' && message.createdAt >= (profile.lastReviewAt ?? firstReview)));
  const earlier = write(messages.filter((message) => message.id.startsWith(REVIEW_MESSAGE_PREFIX)).slice(-5));
  // Lines the review must not touch are left out; their ids are simply never offered.
  const lines = memoryLines(profile).filter((line) => !hidden(line.text));
  return [
    { id: 'memory', type: 'memory-lines', content: sections.map(({ field, label }) => `## ${field} = ${label}\n${lines.filter((line) => line.field === field).map((line) => `[${line.id}] ${line.ai ? 'AI' : 'USER'}: ${line.text}`).join('\n') || '(empty)'}`).join('\n') },
    ...(recent ? [{ id: 'recent', type: 'recent-user-messages', content: recent }] : []),
    ...(earlier ? [{ id: 'earlier', type: 'earlier-review-messages', content: earlier }] : []),
  ];
}

export const isUserLine = (profile: PersonalProfile, field: unknown, line: unknown) => memoryLines(profile).some((item) => !item.ai && item.field === field && item.text === line);

export function validMemoryChanges(value: unknown): MemoryChange[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is MemoryChange => typeof item === 'object' && item !== null && isSection(item.field)
    && typeof item.value === 'string' && item.value.length <= MAX_LINE_LENGTH
    && Array.isArray(item.from) && item.from.every((id: unknown) => typeof id === 'string'))
    .map(({ from, field, value: text }) => ({ from: [...new Set(from)], field, value: text.replace(/\s+/g, ' ').trim().replace(/^\/(.*)\/$/, '$1') }))
    .filter((item) => item.from.length > 0 || item.value);
}

/**
 * Rewrites the AI's own lines. Lines the model does not mention stay as they are, so forgetting one never loses it.
 * Changes to a line written by the user are returned apart, to be approved.
 */
export function applyMemoryChanges(profile: PersonalProfile, changes: MemoryChange[]): { profile: PersonalProfile; userLines: UserLineChange[] } {
  const lines = memoryLines(profile);
  const byId = new Map(lines.map((line) => [line.id, line]));
  const userLines: UserLineChange[] = [];
  const accepted: MemoryChange[] = [];
  for (const change of validMemoryChanges(changes)) {
    const sources = change.from.map((id) => byId.get(id));
    if (sources.some((source) => !source)) continue;
    if (sources.every((source) => source!.ai)) accepted.push(change);
    else if (sources.length === 1 && change.value !== sources[0]!.text) userLines.push({ field: sources[0]!.field, line: sources[0]!.text, value: change.value });
  }
  const removed = new Set(accepted.flatMap((change) => change.from));
  const normalize = (text: string) => text.toLocaleLowerCase().replace(/[.!?]+$/, '');
  const known = new Set(lines.filter((line) => !removed.has(line.id)).map((line) => normalize(line.text)));
  const inserted = new Map<string, string[]>();
  const appended = new Map<Section, string[]>();
  for (const { from, field, value } of accepted) {
    if (!value || known.has(normalize(value))) continue;
    known.add(normalize(value));
    // A rewritten line keeps its place; one that is new or comes from another section goes at the end.
    const place = from.find((id) => byId.get(id)!.field === field);
    if (place) inserted.set(place, [...(inserted.get(place) ?? []), `/${value}/`]);
    else appended.set(field, [...(appended.get(field) ?? []), `/${value}/`]);
  }
  let index = 0;
  const rewrite = (field: Section, text: string) => {
    const result = text.split('\n').flatMap((raw) => {
      if (!raw.trim()) return [raw];
      const id = `m${++index}`;
      return removed.has(id) ? inserted.get(id) ?? [] : [raw];
    }).join('\n');
    return [result.trimEnd(), ...(appended.get(field) ?? [])].filter(Boolean).join('\n');
  };
  const touched = accepted.length > 0;
  const answers = { ...profile.answers };
  for (const { field } of profileQuestions) {
    const next = rewrite(field, answers[field] ?? '');
    if (touched && next !== (answers[field] ?? '')) answers[field] = next;
  }
  const notes = rewrite('notes', profile.notes);
  return { profile: touched ? { ...profile, answers, notes } : profile, userLines };
}

/** Applies an approved change to one line written by the user, which stays theirs; null when that line no longer exists. */
export function replaceUserLine(profile: PersonalProfile, { field, line, value }: UserLineChange): PersonalProfile | null {
  const lines = (field === 'notes' ? profile.notes : profile.answers[field] ?? '').split('\n');
  const index = lines.findIndex((item) => item.trim() === line);
  if (index < 0) return null;
  const text = value.replace(/\s+/g, ' ').trim();
  lines.splice(index, 1, ...(text ? [text] : []));
  return field === 'notes' ? { ...profile, notes: lines.join('\n') } : { ...profile, answers: { ...profile.answers, [field]: lines.join('\n') } };
}
