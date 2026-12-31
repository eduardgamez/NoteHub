import { seedWorkspace } from '../data/seed';
import { ensureTitleBlock } from '../lib/noteTitle';
import { isSettingLine } from '../ai/memorySettings';
import type { CanvasBlock, FolderContext, Note, PersonalProfile, ProfileField, WorkspaceStateData } from '../types';
import type { SyncOperation, SyncPayload } from './syncEngine';

/** Stable text of a value: Postgres reorders the keys of what it stores. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a < b ? -1 : 1).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const undated = (note: Note) => ({ ...note, updatedAt: 0 });
export const starterNote = (note: Note) => { const original = seedWorkspace.notes[note.id]; return Boolean(original && same(undated(ensureTitleBlock(original)), undated(note))); };
export const starterItem = (list: 'projects' | 'folders' | 'exercises', item: { id: string }) => (seedWorkspace[list] as { id: string }[]).some((original) => same(original, item));

function union<T extends { id: string }>(cloud: T[], local: T[], skip: (item: T) => boolean = () => false): T[] {
  const ids = new Set(cloud.map((item) => item.id));
  return [...cloud, ...local.filter((item) => !ids.has(item.id) && !skip(item))];
}

const lines = (text = '') => text.split('\n').map((line) => line.trim()).filter(Boolean);
/** Two versions of the memory in one: all of `kept`, plus every line that only `other` has. */
export function mergeProfiles(kept: PersonalProfile, other: PersonalProfile): PersonalProfile {
  const known = new Set([kept.notes, ...Object.values(kept.answers)].flatMap(lines));
  const isSetting = (line: string) => isSettingLine(line.replace(/^\/|\/$/g, ''));
  const hasSettings = [...known].some(isSetting);
  const joined = (text = '', extra = '') => {
    const missing = lines(extra).filter((line) => !known.has(line) && !(hasSettings && isSetting(line)));
    return missing.length ? [text.trimEnd(), ...missing].filter(Boolean).join('\n') : text;
  };
  const answers = { ...kept.answers };
  for (const [field, value] of Object.entries(other.answers) as [ProfileField, string][]) if (joined(answers[field], value)) answers[field] = joined(answers[field], value);
  const notes = joined(kept.notes, other.notes);
  if (notes === kept.notes && same(answers, kept.answers)) return kept;
  return { ...kept, answers, notes, updatedAt: Math.max(Date.now(), kept.updatedAt + 1, other.updatedAt + 1) };
}
export const memoryText = (profile: PersonalProfile) => ({ notes: lines(profile.notes), answers: Object.fromEntries(Object.entries(profile.answers).map(([field, value]) => [field, lines(value)]).filter(([, value]) => value.length)) });

/**
 * Signing in on a device that was used without an account: the account keeps everything it has
 * and gains what only existed here. Where both have the same item, the account's version stays.
 */
export function mergeWorkspaces(cloud: WorkspaceStateData, local: WorkspaceStateData): WorkspaceStateData {
  const withContext = <T extends { id: string; context: FolderContext[] }>(list: 'projects' | 'folders', items: T[], mine: T[]) => union(items, mine, (item) => starterItem(list, item)).map((item) => {
    const other = mine.find((candidate) => candidate.id === item.id);
    return other && other !== item && !starterItem(list, other) ? { ...item, context: union(item.context, other.context) } : item;
  });
  const projects = withContext('projects', cloud.projects, local.projects), folders = withContext('folders', cloud.folders, local.folders);
  const notes = { ...cloud.notes };
  for (const note of Object.values(local.notes)) {
    if (starterNote(note)) continue;
    const other = notes[note.id];
    if (!other) { notes[note.id] = note; continue; }
    const original = seedWorkspace.notes[note.id];
    notes[note.id] = { ...other,
      blocks: union(other.blocks, note.blocks, (block) => Boolean(block.isTitle) || Boolean(original?.blocks.some((item) => item.id === block.id))),
      strokes: union(other.strokes, note.strokes) };
  }
  // What is kept from this device also keeps the folder and project it was in.
  const addFolder = (id?: string) => {
    if (!id || folders.some((item) => item.id === id)) return;
    const folder = local.folders.find((item) => item.id === id);
    if (folder) { folders.push(folder); addFolder(folder.parentId); }
  };
  for (const note of Object.values(notes)) addFolder(note.folderId);
  for (const folder of [...folders]) addFolder(folder.parentId);
  for (const { projectId } of [...Object.values(notes), ...folders]) {
    const project = projects.some((item) => item.id === projectId) ? undefined : local.projects.find((item) => item.id === projectId);
    if (project) projects.push(project);
  }
  const chatThreads = { ...cloud.chatThreads };
  for (const [id, messages] of Object.entries(local.chatThreads)) chatThreads[id] = union(chatThreads[id] ?? [], messages).sort((a, b) => a.createdAt - b.createdAt);
  return {
    ...cloud, projects, folders, notes, chatThreads,
    syncReceipts: [...new Set([...(cloud.syncReceipts ?? []), ...(local.syncReceipts ?? [])])],
    calendarEvents: union(cloud.calendarEvents, local.calendarEvents), tasks: union(cloud.tasks, local.tasks),
    reminderTemplates: union(cloud.reminderTemplates, local.reminderTemplates),
    exercises: union(cloud.exercises, local.exercises, (item) => starterItem('exercises', item)),
    routines: union(cloud.routines, local.routines), workouts: union(cloud.workouts, local.workouts),
    chatSessions: { ...local.chatSessions, ...cloud.chatSessions },
    pendingProposals: union(cloud.pendingProposals, local.pendingProposals),
    personalProfile: mergeProfiles(cloud.personalProfile, local.personalProfile),
    trash: union(cloud.trash ?? [], local.trash ?? []),
  };
}

const objects = ['project', 'folder', 'note', 'block', 'stroke', 'item', 'event', 'task', 'workout', 'routine', 'exercise', 'message', 'session', 'proposal'] as const;
const fields = ['kind', 'noteId', 'projectId', 'folderId', 'blockId', 'strokeId', 'itemId', 'eventId', 'taskId', 'workoutId', 'routineId', 'threadId', 'sessionId'] as const;
/** Which item each operation is about, without downloading its content. */
export const historyColumns = ['id', 'operation_id', ...fields.map((name) => `${name}:payload->>${name}`), 'messageIds:payload->messageIds', ...objects.map((name) => `${name}_id:payload->${name}->>id`)].join(', ');
export type HistoryRow = { id: number; operation_id: string; kind: string; messageIds?: string[] | null } & { [name: string]: unknown };

interface Entry { removed: boolean; rows: { id: number; opId: string }[] }
export class HistoryIndex {
  private entries = new Map<string, Entry>();
  private touched = new Set<string>();
  add(row: HistoryRow) {
    const [type, action] = [row.kind.slice(0, row.kind.lastIndexOf('.')), row.kind.slice(row.kind.lastIndexOf('.') + 1)];
    const of = (object: string, field: string) => (row[`${object}_id`] ?? row[field]) as string;
    const noteId = row.noteId as string | undefined;
    if (noteId) this.touched.add(noteId);
    if (row.kind === 'chat.messages.remove') { row.messageIds?.forEach((id) => this.mark(`message:${row.threadId}/${id}`, row, true)); return; }
    if (row.kind === 'chat.message') { this.mark(`message:${row.threadId}/${row.message_id}`, row, false); return; }
    if (row.kind === 'stroke.clear') { for (const [key, entry] of this.entries) if (key.startsWith(`stroke:${noteId}/`)) entry.removed = true; return; }
    if (action !== 'upsert' && action !== 'remove' && row.kind !== 'stroke.add') return;
    const removed = action === 'remove';
    if (type === 'block' || type === 'stroke') this.mark(`${type}:${noteId}/${of(type, `${type}Id`)}`, row, removed);
    else if (type === 'context') this.mark(`context:${row.projectId}/${of('item', 'itemId')}`, row, removed);
    else if (type === 'folder-context') this.mark(`context:${row.folderId}/${of('item', 'itemId')}`, row, removed);
    else if (type === 'chat.session') this.mark(`session:${of('session', 'sessionId')}`, row, removed);
    else if (type === 'profile') this.mark('profile:me', row, false);
    else this.mark(`${type}:${of(type, `${type}Id`)}`, row, removed);
  }
  private mark(key: string, row: HistoryRow, removed: boolean) {
    const entry = this.entries.get(key) ?? { removed: false, rows: [] };
    entry.removed = removed;
    if (!removed) entry.rows.push({ id: row.id, opId: row.operation_id });
    this.entries.set(key, entry);
  }
  get(key: string) { return this.entries.get(key); }
  removed(key: string) { return Boolean(this.entries.get(key)?.removed); }
  /** The blocks and strokes that the account still has in this note. */
  parts(type: 'block' | 'stroke', noteId: string) { const start = `${type}:${noteId}/`; return [...this.entries].filter(([key, entry]) => key.startsWith(start) && !entry.removed).map(([key]) => key.slice(start.length)); }
  touches(noteId: string) { return this.touched.has(noteId); }
}

// Position is shared through its own operations; only what the block says is compared.
const blockText = ({ id, type, content, language, tableColumnWidths, tableColumnCount }: CanvasBlock & { language?: string }) => ({ id, type, content, language, tableColumnWidths, tableColumnCount });

export interface UnsentWork {
  /** Edits of items the account already has. Queued before catching up, so an older version cannot replace them. */
  edits: SyncPayload[];
  /** Items the account has never received, read again once this device is up to date. */
  additions: (current: WorkspaceStateData) => SyncPayload[];
}

/**
 * Finds what exists on this device but was never sent, such as anything created in an app built
 * without the cloud settings, which kept no queue.
 */
export async function findUnsentWork(local: WorkspaceStateData, cloud: WorkspaceStateData | null, history: HistoryIndex, payloads: (ids: number[]) => Promise<SyncOperation[]>, includeEdits: boolean): Promise<UnsentWork> {
  const edits: SyncPayload[] = [], first: SyncPayload[] = [], last: SyncPayload[] = [];
  const receipts = new Set(local.syncReceipts ?? []);
  const candidates: { key: string; value: unknown; version: (operation: SyncOperation) => unknown; payload: SyncPayload; noteId?: string }[] = [];
  const check = (key: string, payload: SyncPayload, value: unknown, version: (operation: SyncOperation) => unknown) => {
    const entry = history.get(key);
    if (entry?.removed) return;
    if (!entry) first.push(payload); else candidates.push({ key, value, version, payload });
  };

  for (const project of local.projects) {
    if (!history.get(`project:${project.id}`) && !starterItem('projects', project)) first.push({ kind: 'project.upsert', project });
    else if (!history.removed(`project:${project.id}`) && !starterItem('projects', project)) for (const item of project.context) check(`context:${project.id}/${item.id}`, { kind: 'context.upsert', projectId: project.id, item }, item, (operation) => (operation as { item?: unknown }).item);
  }
  for (const folder of local.folders) {
    if (!history.get(`folder:${folder.id}`) && !starterItem('folders', folder)) first.push({ kind: 'folder.upsert', folder });
    else if (!history.removed(`folder:${folder.id}`) && !starterItem('folders', folder)) for (const item of folder.context) check(`context:${folder.id}/${item.id}`, { kind: 'folder-context.upsert', folderId: folder.id, item }, item, (operation) => (operation as { item?: unknown }).item);
  }
  for (const exercise of local.exercises) if (!starterItem('exercises', exercise)) check(`exercise:${exercise.id}`, { kind: 'exercise.upsert', exercise }, exercise, (operation) => (operation as { exercise?: unknown }).exercise);
  for (const routine of local.routines) check(`routine:${routine.id}`, { kind: 'routine.upsert', routine }, routine, (operation) => (operation as { routine?: unknown }).routine);
  for (const workout of local.workouts) check(`workout:${workout.id}`, { kind: 'workout.upsert', workout }, workout, (operation) => (operation as { workout?: unknown }).workout);
  for (const event of local.calendarEvents) check(`event:${event.id}`, { kind: 'event.upsert', event }, event, (operation) => (operation as { event?: unknown }).event);
  for (const task of local.tasks) check(`task:${task.id}`, { kind: 'task.upsert', task }, task, (operation) => (operation as { task?: unknown }).task);

  for (const session of Object.values(local.chatSessions)) {
    if (history.removed(`session:${session.id}`)) continue;
    const messages = (local.chatThreads[session.id] ?? []).filter((message) => !history.get(`message:${session.id}/${message.id}`));
    if (messages.length || !history.get(`session:${session.id}`)) last.push({ kind: 'chat.session.upsert', session });
    for (const message of messages) last.push({ kind: 'chat.message', threadId: session.id, message });
  }
  for (const proposal of local.pendingProposals) if (!history.removed(`session:${proposal.threadId}`)) check(`proposal:${proposal.id}`, { kind: 'proposal.upsert', proposal }, proposal, (operation) => (operation as { proposal?: unknown }).proposal);

  // Payloads of whole notes, needed to know which of their blocks and strokes were already sent.
  const noteVersions = new Map<string, Note[]>();
  const wholeNotes: string[] = [], parts: { noteId: string; blocks: string[]; strokes: string[] }[] = [];
  for (const note of Object.values(local.notes)) {
    const sent = history.get(`note:${note.id}`);
    if (sent?.removed || starterNote(note)) continue;
    // Later changes to a note the others never received are of no use to them without the note itself.
    const complete = () => history.parts('block', note.id).every((id) => note.blocks.some((block) => block.id === id)) && history.parts('stroke', note.id).every((id) => note.strokes.some((stroke) => stroke.id === id));
    if (!sent && (!history.touches(note.id) || !cloud?.notes[note.id] || includeEdits && complete())) { wholeNotes.push(note.id); continue; }
    const versions = sent ? (await payloads(sent.rows.map((row) => row.id))).flatMap((operation) => operation.kind === 'note.upsert' ? [operation.note] : []) : [];
    noteVersions.set(note.id, versions);
    const blocks: string[] = [];
    for (const block of note.blocks) {
      const key = `block:${note.id}/${block.id}`;
      if (history.removed(key)) continue;
      if (!history.get(key) && !versions.some((version) => version.blocks.some((item) => item.id === block.id))) blocks.push(block.id);
      else candidates.push({ key, noteId: note.id, value: blockText(block), payload: { kind: 'block.upsert', noteId: note.id, block }, version: (operation) => operation.kind === 'block.upsert' ? blockText(operation.block) : undefined });
    }
    const strokes = note.strokes.filter((stroke) => !history.get(`stroke:${note.id}/${stroke.id}`) && !versions.some((version) => version.strokes?.some((item) => item.id === stroke.id))).map((stroke) => stroke.id);
    if (blocks.length || strokes.length) parts.push({ noteId: note.id, blocks, strokes });
  }

  if (includeEdits && candidates.length) {
    const rowsOf = (key: string) => history.get(key)?.rows ?? [];
    const newest = candidates.flatMap(({ key }) => rowsOf(key).slice(-1).map((row) => row.id));
    const loaded = new Map<number, SyncOperation>();
    const load = async (ids: number[]) => { const wanted = ids.filter((id) => !loaded.has(id)); (await payloads(wanted)).forEach((operation, index) => loaded.set(wanted[index], operation)); };
    const matches = ({ key, noteId, value, version }: typeof candidates[number]) => rowsOf(key).some((row) => loaded.has(row.id) && same(version(loaded.get(row.id)!), value))
      || Boolean(noteId && noteVersions.get(noteId)?.some((note) => note.blocks.some((block) => same(blockText(block), value))));
    await load(newest);
    const different = candidates.filter((candidate) => !matches(candidate));
    // Matching an earlier version only means that this device has not caught up yet.
    await load(different.flatMap(({ key }) => rowsOf(key).map((row) => row.id)));
    for (const candidate of different) {
      const rows = rowsOf(candidate.key);
      // Without having seen any change to it, an unknown version may simply be the original one.
      const seen = rows.some((row) => receipts.has(row.opId)) || Boolean(candidate.noteId && history.get(`note:${candidate.noteId}`)?.rows.some((row) => receipts.has(row.opId)));
      if (seen && !matches(candidate)) edits.push(candidate.payload);
    }
  }

  const profile = local.personalProfile;
  if (profile.updatedAt) {
    const rows = history.get('profile:me')?.rows ?? [];
    if (!rows.length) edits.push({ kind: 'profile.upsert', profile });
    else if (includeEdits || local.syncCheck === 'merged') {
      const sent = (await payloads(rows.map((row) => row.id))).flatMap((operation) => operation.kind === 'profile.upsert' ? [operation.profile] : []);
      // Written here and never sent. Replacing either version would lose what the other one says, so both are kept.
      if (sent.length && !sent.some((version) => same(memoryText(version), memoryText(profile)))) edits.push({ kind: 'profile.upsert', profile: mergeProfiles({ ...sent.at(-1)!, updatedAt: Math.max(sent.at(-1)!.updatedAt, profile.updatedAt) + 1 }, profile) });
    }
  }

  return {
    edits,
    additions(current) {
      const notes: SyncPayload[] = [], parents = new Map<string, SyncPayload>();
      for (const id of wholeNotes) {
        const note = current.notes[id] ?? local.notes[id];
        // The folder or project may have been deleted elsewhere while this note was being written here.
        const project = local.projects.find((item) => item.id === note.projectId);
        if (project && history.removed(`project:${project.id}`)) parents.set(`project:${project.id}`, { kind: 'project.upsert', project });
        const chain: SyncPayload[] = [];
        for (let folder = local.folders.find((item) => item.id === note.folderId); folder; folder = local.folders.find((item) => item.id === folder!.parentId)) {
          if (history.removed(`folder:${folder.id}`) || project && history.removed(`project:${project.id}`)) chain.unshift({ kind: 'folder.upsert', folder });
          if (chain.length > local.folders.length) break;
        }
        chain.forEach((payload) => { if (payload.kind === 'folder.upsert') parents.set(`folder:${payload.folder.id}`, payload); });
        notes.push({ kind: 'note.upsert', note });
      }
      for (const { noteId, blocks, strokes } of parts) {
        const note = current.notes[noteId];
        if (!note) continue;
        note.blocks.forEach((block, index) => { if (blocks.includes(block.id)) notes.push({ kind: 'block.upsert', noteId, block, ...(index ? { afterBlockId: note.blocks[index - 1].id } : {}) }); });
        note.strokes.forEach((stroke) => { if (strokes.includes(stroke.id)) notes.push({ kind: 'stroke.add', noteId, stroke }); });
      }
      return [...parents.values(), ...first, ...notes, ...last];
    },
  };
}
