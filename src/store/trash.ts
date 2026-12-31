import type { ChatMessageRecord, ChatSession, Exercise, Folder, PersonalProfile, TrashEntry, TrashItems, TrashKind, WorkspaceStateData } from '../types';
import type { SyncPayload } from '../sync/syncEngine';

export const TRASH_DAYS = 30;
const DAY = 86_400_000;
const lists = ['projects', 'folders', 'notes', 'calendarEvents', 'tasks', 'routines', 'workouts'] as const;
type List = typeof lists[number];
type Live = Pick<WorkspaceStateData, List | 'trash'>;

export function folderTreeIds(folders: Folder[], rootId: string) {
  const ids = new Set([rootId]);
  let size = 0;
  while (size !== ids.size) {
    size = ids.size;
    folders.forEach((folder) => { if (folder.parentId && ids.has(folder.parentId)) ids.add(folder.id); });
  }
  return ids;
}

export const recentTrash = (trash: TrashEntry[] = [], now = Date.now()) => trash.filter((entry) => entry.deletedAt > now - TRASH_DAYS * DAY);
export const daysLeft = (entry: TrashEntry, now = Date.now()) => Math.max(1, Math.ceil((entry.deletedAt + TRASH_DAYS * DAY - now) / DAY));

/** The entries without the items that `gone` names. An entry left with nothing disappears. */
function without(trash: TrashEntry[], gone: (list: List, id: string) => boolean): TrashEntry[] {
  return trash.flatMap((entry) => {
    const next = { ...entry };
    for (const list of lists) {
      const items: { id: string }[] | undefined = entry[list];
      if (items?.some((item) => gone(list, item.id))) Object.assign(next, { [list]: items.filter((item) => !gone(list, item.id)) });
    }
    return lists.some((list) => next[list]?.length) ? [next] : [];
  });
}
const has = (items: TrashItems, list: List, id: string) => Boolean((items[list] as { id: string }[] | undefined)?.some((item) => item.id === id));
export const withoutItems = (trash: TrashEntry[] = [], items: TrashItems) => without(trash, (list, id) => has(items, list, id));

/** What can be restored now, newest first. Anything that exists again, for example because another device restored it, is not in the trash. */
export function visibleTrash(state: Live, now = Date.now()): TrashEntry[] {
  const live = Object.fromEntries(lists.map((list) => [list, new Set(list === 'notes' ? Object.keys(state.notes) : state[list].map((item) => item.id))])) as Record<List, Set<string>>;
  return without(recentTrash(state.trash, now), (list, id) => live[list].has(id)).sort((a, b) => b.deletedAt - a.deletedAt);
}

/** The trash once this item is deleted, with everything that goes with it. Every device does it for itself on each deletion it makes or receives. */
export function throwAway(state: Live, kind: TrashKind, id: string, deletedAt = Date.now()): TrashEntry[] {
  const trash = state.trash ?? [];
  if (deletedAt <= Date.now() - TRASH_DAYS * DAY) return trash;
  const notes = Object.values(state.notes);
  let items: TrashItems, title: string | undefined;
  if (kind === 'project') {
    items = { projects: state.projects.filter((item) => item.id === id), folders: state.folders.filter((item) => item.projectId === id), notes: notes.filter((item) => item.projectId === id) };
    title = items.projects![0]?.title;
  } else if (kind === 'folder') {
    const ids = folderTreeIds(state.folders, id);
    items = { folders: state.folders.filter((item) => ids.has(item.id)), notes: notes.filter((item) => item.folderId && ids.has(item.folderId)) };
    title = state.folders.find((item) => item.id === id)?.title;
  } else if (kind === 'note') { items = { notes: notes.filter((item) => item.id === id) }; title = items.notes![0]?.title; }
  else if (kind === 'event') { items = { calendarEvents: state.calendarEvents.filter((item) => item.id === id) }; title = items.calendarEvents![0]?.title; }
  else if (kind === 'task') { items = { tasks: state.tasks.filter((item) => item.id === id) }; title = items.tasks![0]?.title; }
  else if (kind === 'routine') { items = { routines: state.routines.filter((item) => item.id === id) }; title = items.routines![0]?.name; }
  else { items = { workouts: state.workouts.filter((item) => item.id === id) }; title = items.workouts![0]?.title; }
  // Already deleted here: what the trash keeps is still the last version.
  if (!lists.some((list) => items[list]?.length)) return trash;
  return [...withoutItems(recentTrash(trash), items), { ...items, id: `${kind}:${id}`, kind, title: title ?? '', deletedAt }];
}

/** What an entry brings back, with the folders and the project it was in if they were deleted too. `lostProject` names one that no longer exists anywhere. */
export function restorable(state: Live, entry: TrashEntry, lostProject: string): TrashItems {
  const trashed = recentTrash(state.trash);
  const { projects = [], folders = [], notes = [], calendarEvents, tasks, routines, workouts } = entry;
  const items = { projects: [...projects], folders: [...folders], notes, calendarEvents, tasks, routines, workouts };
  const addFolder = (id?: string) => {
    if (!id || has(items, 'folders', id) || state.folders.some((item) => item.id === id)) return;
    const folder = trashed.flatMap((item) => item.folders ?? []).find((item) => item.id === id);
    if (folder) { items.folders.push(folder); addFolder(folder.parentId); }
  };
  for (const note of notes) addFolder(note.folderId);
  for (const folder of folders) addFolder(folder.parentId);
  for (const { projectId } of [...notes, ...items.folders]) {
    if (has(items, 'projects', projectId) || state.projects.some((item) => item.id === projectId)) continue;
    items.projects.push(trashed.flatMap((item) => item.projects ?? []).find((item) => item.id === projectId) ?? { id: projectId, title: lostProject, emoji: '📁', context: [] });
  }
  return items;
}

/** Items put back in the workspace, from the trash or from a backup. */
export interface RestoredItems extends TrashItems { exercises?: Exercise[]; chats?: { session: ChatSession; messages: ChatMessageRecord[] }[]; profile?: PersonalProfile }

export function restorePayloads({ projects = [], folders = [], notes = [], calendarEvents = [], tasks = [], routines = [], workouts = [], exercises = [], chats = [], profile }: RestoredItems): SyncPayload[] {
  return [
    ...projects.map((project) => ({ kind: 'project.upsert' as const, project })), ...folders.map((folder) => ({ kind: 'folder.upsert' as const, folder })),
    ...notes.map((note) => ({ kind: 'note.upsert' as const, note })), ...calendarEvents.map((event) => ({ kind: 'event.upsert' as const, event })),
    ...tasks.map((task) => ({ kind: 'task.upsert' as const, task })), ...exercises.map((exercise) => ({ kind: 'exercise.upsert' as const, exercise })),
    ...routines.map((routine) => ({ kind: 'routine.upsert' as const, routine })), ...workouts.map((workout) => ({ kind: 'workout.upsert' as const, workout })),
    ...chats.flatMap(({ session, messages }) => [{ kind: 'chat.session.upsert' as const, session }, ...messages.map((message) => ({ kind: 'chat.message' as const, threadId: session.id, message }))]),
    ...(profile ? [{ kind: 'profile.upsert' as const, profile }] : []),
  ];
}

const upserted = <T extends { id: string }>(current: T[], items: T[] = []) => {
  if (!items.length) return current;
  const changed = new Map(items.map((item) => [item.id, item])), ids = new Set(current.map((item) => item.id));
  return [...current.map((item) => changed.get(item.id) ?? item), ...items.filter((item) => !ids.has(item.id))];
};
export function withRestored(state: WorkspaceStateData, items: RestoredItems) {
  return {
    projects: upserted(state.projects, items.projects), folders: upserted(state.folders, items.folders),
    notes: { ...state.notes, ...Object.fromEntries((items.notes ?? []).map((note) => [note.id, note])) },
    calendarEvents: upserted(state.calendarEvents, items.calendarEvents), tasks: upserted(state.tasks, items.tasks),
    exercises: upserted(state.exercises, items.exercises), routines: upserted(state.routines, items.routines), workouts: upserted(state.workouts, items.workouts),
    chatSessions: { ...state.chatSessions, ...Object.fromEntries((items.chats ?? []).map(({ session }) => [session.id, session])) },
    chatThreads: { ...state.chatThreads, ...Object.fromEntries((items.chats ?? []).map(({ session, messages }) => [session.id, messages])) },
    personalProfile: items.profile ?? state.personalProfile,
    trash: withoutItems(state.trash, items),
  };
}
