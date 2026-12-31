import { canonical, memoryText, starterItem, starterNote } from '../sync/reconcile';
import type { Note, WorkspaceStateData } from '../types';
import type { RestoredItems } from './trash';
import { migrate } from './useWorkspace';

const empty = { projects: [], folders: [], notes: {}, activeNoteId: '', calendarEvents: [], tasks: [], reminderTemplates: [], exercises: [], routines: [], workouts: [], chatThreads: {}, chatSessions: {}, pendingProposals: [], personalProfile: { answers: {}, notes: '', updatedAt: 0 } };
const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Reads a file made with «Descargar datos actuales». Null when it is anything else. */
export function readCopy(text: string): WorkspaceStateData | null {
  try {
    const data: unknown = JSON.parse(text);
    if (!record(data) || !Array.isArray(data.projects) || !record(data.notes)) return null;
    const copy = migrate({ ...empty, ...data } as Partial<WorkspaceStateData>);
    const items = [copy.projects, copy.folders, Object.values(copy.notes), copy.calendarEvents, copy.tasks, copy.exercises, copy.routines, copy.workouts].flat() as unknown[];
    return items.every((item) => record(item) && typeof item.id === 'string') && copy.calendarEvents.every((event) => event.start && event.end) ? copy : null;
  } catch { return null; }
}

export interface CopyDifference { /** In the copy and not here. */ missing: RestoredItems; /** Here with another content, as the copy has it. */ changed: RestoredItems }

export function compareCopy(current: WorkspaceStateData, copy: WorkspaceStateData): CopyDifference {
  const missing: RestoredItems = {}, changed: RestoredItems = {};
  const compare = <K extends 'projects' | 'folders' | 'notes' | 'calendarEvents' | 'tasks' | 'exercises' | 'routines' | 'workouts'>(list: K, now: { id: string }[], items: { id: string }[], starter: (item: never) => boolean = () => false, content: (item: never) => unknown = (item) => item) => {
    const byId = new Map(now.map((item) => [item.id, item]));
    const other = items.filter((item) => !starter(item as never));
    Object.assign(missing, { [list]: other.filter((item) => !byId.has(item.id)) });
    Object.assign(changed, { [list]: other.filter((item) => byId.has(item.id) && canonical(content(byId.get(item.id) as never)) !== canonical(content(item as never))) });
  };
  compare('projects', current.projects, copy.projects, (item) => starterItem('projects', item));
  compare('folders', current.folders, copy.folders, (item) => starterItem('folders', item));
  compare('notes', Object.values(current.notes), Object.values(copy.notes), starterNote, (note: Note) => ({ ...note, updatedAt: 0 }));
  compare('calendarEvents', current.calendarEvents, copy.calendarEvents); compare('tasks', current.tasks, copy.tasks);
  compare('exercises', current.exercises, copy.exercises, (item) => starterItem('exercises', item));
  compare('routines', current.routines, copy.routines); compare('workouts', current.workouts, copy.workouts);
  // A starter project or folder that was deleted still comes back when something restored was in it.
  for (const { projectId, folderId } of [...missing.notes!, ...missing.folders!.map((folder) => ({ projectId: folder.projectId, folderId: folder.parentId }))]) {
    for (let folder = copy.folders.find((item) => item.id === folderId); folder; folder = copy.folders.find((item) => item.id === folder!.parentId)) {
      if ([...current.folders, ...missing.folders!].some((item) => item.id === folder!.id)) break;
      missing.folders!.push(folder);
    }
    const project = copy.projects.find((item) => item.id === projectId);
    if (project && ![...current.projects, ...missing.projects!].some((item) => item.id === projectId)) missing.projects!.push(project);
  }
  missing.chats = Object.values(copy.chatSessions).filter((session) => !current.chatSessions[session.id] && copy.chatThreads[session.id]?.length).map((session) => ({ session, messages: copy.chatThreads[session.id] }));
  const mine = canonical(memoryText(current.personalProfile)), theirs = canonical(memoryText(copy.personalProfile)), none = canonical(memoryText(empty.personalProfile));
  if (theirs !== none && theirs !== mine) (mine === none ? missing : changed).profile = { ...copy.personalProfile, updatedAt: Math.max(Date.now(), current.personalProfile.updatedAt + 1) };
  return { missing, changed };
}

export const joinItems = (a: RestoredItems, b: RestoredItems): RestoredItems => ({
  projects: [...a.projects ?? [], ...b.projects ?? []], folders: [...a.folders ?? [], ...b.folders ?? []], notes: [...a.notes ?? [], ...b.notes ?? []],
  calendarEvents: [...a.calendarEvents ?? [], ...b.calendarEvents ?? []], tasks: [...a.tasks ?? [], ...b.tasks ?? []], exercises: [...a.exercises ?? [], ...b.exercises ?? []],
  routines: [...a.routines ?? [], ...b.routines ?? []], workouts: [...a.workouts ?? [], ...b.workouts ?? []], chats: [...a.chats ?? [], ...b.chats ?? []], profile: a.profile ?? b.profile,
});
