import type { BlockPlacement } from '../lib/blockLayout';
import type { CalendarEvent, CanvasBlock, ChatMessageRecord, ChatSession, Exercise, Folder, FolderContext, InkStroke, Note, PendingProposal, PersonalProfile, Project, Routine, SyncCursor, Task, Workout, WorkspaceStateData } from '../types';
import { cloudSync } from './cloudSync';
import { isStarterWorkspace } from '../lib/starterWorkspace';

export type SyncPayload =
  | { kind: 'project.upsert'; project: Project }
  | { kind: 'project.remove'; projectId: string }
  | { kind: 'folder.upsert'; folder: Folder }
  | { kind: 'folder.remove'; folderId: string }
  | { kind: 'note.upsert'; note: Note }
  | { kind: 'note.remove'; noteId: string }
  | { kind: 'block.upsert'; noteId: string; block: CanvasBlock; afterBlockId?: string }
  | { kind: 'block.reorder'; noteId: string; blockId: string; targetId: string; before: boolean; side?: boolean; row?: boolean; layout?: BlockPlacement[] }
  | { kind: 'block.remove'; noteId: string; blockId: string }
  | { kind: 'stroke.add'; noteId: string; stroke: InkStroke }
  | { kind: 'stroke.move'; noteId: string; strokeIds: string[]; dx: number; dy: number }
  | { kind: 'stroke.remove'; noteId: string; strokeId: string }
  | { kind: 'stroke.clear'; noteId: string }
  | { kind: 'context.upsert'; projectId: string; item: FolderContext }
  | { kind: 'context.remove'; projectId: string; itemId: string }
  | { kind: 'folder-context.upsert'; folderId: string; item: FolderContext }
  | { kind: 'folder-context.remove'; folderId: string; itemId: string }
  | { kind: 'event.upsert'; event: CalendarEvent }
  | { kind: 'event.remove'; eventId: string }
  | { kind: 'task.upsert'; task: Task }
  | { kind: 'task.remove'; taskId: string }
  | { kind: 'workout.upsert'; workout: Workout }
  | { kind: 'workout.remove'; workoutId: string }
  | { kind: 'routine.upsert'; routine: Routine }
  | { kind: 'routine.remove'; routineId: string }
  | { kind: 'exercise.upsert'; exercise: Exercise }
  | { kind: 'chat.messages.remove'; threadId: string; messageIds: string[] }
  | { kind: 'chat.message'; threadId: string; message: ChatMessageRecord }
  | { kind: 'chat.session.upsert'; session: ChatSession }
  | { kind: 'chat.session.remove'; sessionId: string }
  | { kind: 'proposal.upsert'; proposal: PendingProposal }
  | { kind: 'profile.upsert'; profile: PersonalProfile };

export type SyncOperation = SyncPayload & { source: string; timestamp: number; opId: string; userId?: string };
const source = crypto.randomUUID();
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('notehub-sync-v2');
const seen = new Set<string>();
const listeners = new Set<(operation: SyncOperation, rememberOnly?: boolean, force?: boolean) => void>();
let remoteStarted = false;
let snapshotSource: (() => WorkspaceStateData) | undefined;

function deliver(operation: SyncOperation) {
  const owner = snapshotSource?.()?.syncUserId;
  if (operation.userId && owner && operation.userId !== owner) return;
  if (operation.source === source || seen.has(operation.opId)) return;
  seen.add(operation.opId);
  if (seen.size > 4000) seen.delete(seen.values().next().value!);
  listeners.forEach((listener) => listener(operation));
}

channel?.addEventListener('message', (event: MessageEvent<SyncOperation>) => deliver(event.data));

export const syncEngine = {
  source,
  /** Several changes at once are queued together. */
  publish(...payloads: SyncPayload[]) {
    const userId = snapshotSource?.()?.syncUserId;
    const operations = payloads.map((payload) => ({ ...payload, source, timestamp: Date.now(), opId: crypto.randomUUID(), userId }) as SyncOperation);
    for (const operation of operations) {
      seen.add(operation.opId);
      listeners.forEach((listener) => listener(operation, true));
      channel?.postMessage(operation);
    }
    void cloudSync.publish(...operations);
  },
  subscribe(listener: (operation: SyncOperation, rememberOnly?: boolean, force?: boolean) => void, getSnapshot?: () => WorkspaceStateData, onHistoryApplied?: (cursor?: SyncCursor) => void, onChecked?: () => void) {
    listeners.add(listener);
    snapshotSource = getSnapshot;
    if (!remoteStarted) { remoteStarted = true; void cloudSync.start(deliver, getSnapshot,
      (operation) => listeners.forEach((listener) => listener(operation, false, !['stroke.move', 'block.reorder'].includes(operation.kind))),
      (operations, cursor) => {
        const snapshot = getSnapshot?.();
        const receipts = snapshot?.syncReceipts;
        const known = new Set(receipts ?? []);
        // Older workspaces have no receipts. Recover calendar/chat with idempotent operations;
        // do not move existing drawings or reorder blocks a second time during migration.
        // Starter content has nothing to repeat, so there everything is applied.
        const ready = snapshot?.syncHistoryReady || Boolean(snapshot && isStarterWorkspace(snapshot));
        const safeToRecover = /^(event\.|task\.|chat\.|proposal\.|profile\.|routine\.|workout\.|exercise\.)/;
        for (const operation of operations) {
          if (known.has(operation.opId)) continue;
          listeners.forEach((item) => item(operation, !ready && !safeToRecover.test(operation.kind)));
          seen.add(operation.opId);
        }
        onHistoryApplied?.(cursor);
      }, onChecked).catch((error) => console.warn('Workspace sync will retry when reconnected.', error)); }
    return () => { listeners.delete(listener); };
  },
};
