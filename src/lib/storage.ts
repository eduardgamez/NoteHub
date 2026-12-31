import { createStore, get, set } from 'idb-keyval';
import type { WorkspaceStateData } from '../types';
import { cloudSync } from '../sync/cloudSync';

const STORAGE_KEY = 'notehub-workspace-v1';
const BACKUPS_KEY = 'notehub-workspace-backups-v1';
export interface WorkspaceBackup { savedAt: number; data: WorkspaceStateData }
let writes = Promise.resolve();

export async function loadWorkspace(): Promise<WorkspaceStateData | undefined> {
  return get<WorkspaceStateData>(STORAGE_KEY);
}
export async function workspaceBackups(): Promise<WorkspaceBackup[]> { return (await get<WorkspaceBackup[]>(BACKUPS_KEY)) ?? []; }
export async function preserveWorkspace(data: WorkspaceStateData): Promise<void> {
  const backups = await workspaceBackups();
  if (backups[0] && JSON.stringify(backups[0].data) === JSON.stringify(data)) return;
  await set(BACKUPS_KEY, [{ savedAt: Date.now(), data }, ...backups].slice(0, 8));
}
/** Backs up before any later save, without making the caller wait for it. */
export function preserveInBackground(data: WorkspaceStateData): void {
  writes = writes.catch(() => {}).then(() => preserveWorkspace(data)).catch(() => {});
}
/** Backs up before replacing data on purpose. Rejects when the copy could not be kept. */
export function preserveFirst(data: WorkspaceStateData): Promise<void> {
  const write = writes.catch(() => {}).then(() => preserveWorkspace(data));
  writes = write.catch(() => {});
  return write;
}
export function saveWorkspace(data: WorkspaceStateData): Promise<void> {
  const write = writes.catch(() => {}).then(async () => {
    const previous = await loadWorkspace();
    const backups = await workspaceBackups().catch(() => []);
    if (previous && (!backups[0] || Date.now() - backups[0].savedAt > 5 * 60000)) {
      try { await preserveWorkspace(previous); } catch { /* Saving current data takes priority if the backup quota is full. */ }
    }
    await set(STORAGE_KEY, data);
  });
  writes = write;
  return write;
}
let saveTimer: number | undefined;
let waiting: WorkspaceStateData | undefined;
/** The same place `set` writes to, opened beforehand: a page being closed has no time to open it. */
let direct: ReturnType<typeof createStore> | undefined;
function savePending() {
  window.clearTimeout(saveTimer);
  const data = waiting;
  waiting = undefined;
  if (data) void saveWorkspace(data);
}
/** Saves at once what was about to be saved. A page being closed has no time for the usual turn and backup, so it is also written directly. */
export function flushSave(): void {
  const data = waiting;
  // Committed without waiting for the page to answer, because it may be gone by then.
  if (data) void direct?.('readwrite', (store) => { store.put(data, STORAGE_KEY); store.transaction.commit?.(); }).catch(() => {});
  savePending();
}
export function scheduleSave(data: WorkspaceStateData): void {
  window.clearTimeout(saveTimer);
  waiting = data;
  if (!direct && typeof indexedDB !== 'undefined') { direct = createStore('keyval-store', 'keyval'); void direct('readonly', () => {}).catch(() => {}); }
  saveTimer = window.setTimeout(savePending, 350);
  cloudSync.scheduleSnapshot(data);
}
