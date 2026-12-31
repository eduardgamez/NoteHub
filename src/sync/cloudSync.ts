import { createClient, type EmailOtpType, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { get, set } from 'idb-keyval';
import type { SyncOperation, SyncPayload } from './syncEngine';
import type { SyncCursor, WorkspaceStateData } from '../types';
import { isStarterWorkspace } from '../lib/starterWorkspace';
import { isNativeIOS } from '../native/bridge';
import { deviceAuthStorage } from './authDevice';
import { findUnsentWork, HistoryIndex, historyColumns, type HistoryRow, type UnsentWork } from './reconcile';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const publishableKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined;
const QUEUE_KEY = 'notehub-cloud-operation-queue-v1';
let client: SupabaseClient | null = url && publishableKey ? createClient(url, publishableKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, ...(isNativeIOS() ? { storage: deviceAuthStorage } : {}) },
}) : null;
let channel: RealtimeChannel | null = null;
let receiver: ((operation: SyncOperation) => void) | null = null;
let replayHistory: ((operations: SyncOperation[], cursor?: SyncCursor) => void) | null = null;
let checked: (() => void) | null = null;
let localReplay: ((operation: SyncOperation) => void) | null = null;
let snapshotTimer: number | undefined;
let snapshotSource: (() => WorkspaceStateData) | undefined;

export interface CloudSyncStatus { configured: boolean; connected: boolean; email?: string }

/** `waiting`: there are changes to send or receive, and it is retried without the user doing anything. */
export type SyncActivity = 'syncing' | 'synced' | 'waiting';
let activity: SyncActivity = 'syncing';
const activityListeners = new Set<() => void>();
function setActivity(next: SyncActivity) { if (activity === next) return; activity = next; activityListeners.forEach((listener) => listener()); }

let queueWrites = Promise.resolve();
function updateQueue(update: (pending: SyncOperation[]) => SyncOperation[]) {
  const write = queueWrites.catch(() => {}).then(async () => set(QUEUE_KEY, update(await get<SyncOperation[]>(QUEUE_KEY) ?? [])));
  queueWrites = write;
  return write;
}
async function queue(operations: SyncOperation[]) {
  await updateQueue((pending) => { const known = new Set(pending.map((item) => item.opId)); return [...pending, ...operations.filter((item) => !known.has(item.opId))]; });
}
let flushing: Promise<void> | null = null;
async function flush() {
  if (flushing) { await flushing; return flush(); }
  flushing = flushPending();
  try { await flushing; } finally { flushing = null; }
}
async function flushPending() {
  if (!client) return;
  // Row-level security checks the token; asking the server who we are would only add a round trip.
  const userId = await cloudSync.sessionUserId();
  if (!userId) return;
  await queueWrites;
  const pending = await get<SyncOperation[]>(QUEUE_KEY) ?? [];
  if (!pending.length) return;
  const sent = new Set<string>();
  for (const operation of pending.filter((item) => !item.userId || item.userId === userId)) {
    const { error } = await client.from('workspace_operations').insert({ user_id: userId, operation_id: operation.opId, client_id: operation.source, payload: operation });
    if (!error || error.code === '23505') sent.add(operation.opId);
    else break;
  }
  await updateQueue((items) => items.filter((item) => !sent.has(item.opId)));
  const waiting = (await get<SyncOperation[]>(QUEUE_KEY) ?? []).some((item) => !item.userId || item.userId === userId);
  if (waiting) retryLater(60_000);
  else if (!syncing) setActivity('synced');
}

const PAGE = 500;
const PAYLOADS = 300;
// Rows become visible when they commit, not in timestamp order. Looking back again
// catches one that was still being written when the previous catch-up read the list.
const OVERLAP = 60 * 60_000;

/** Downloads only what this workspace has not received, in server order. */
async function missingOperations(userId: string): Promise<{ operations: SyncOperation[]; cursor?: SyncCursor }> {
  const snapshot = snapshotSource?.();
  const known = new Set(snapshot?.syncReceipts ?? []);
  const previous = snapshot?.syncHistoryReady && snapshot.syncCursor?.userId === userId ? snapshot.syncCursor : undefined;
  const missing: number[] = [];
  let at = previous?.at;
  for (let offset = 0; ; offset += PAGE) {
    let query = client!.from('workspace_operations').select('id, operation_id, created_at').eq('user_id', userId);
    if (previous) query = query.gte('created_at', new Date(Date.parse(previous.at) - OVERLAP).toISOString());
    const { data, error } = await query.order('created_at', { ascending: true }).order('id', { ascending: true }).range(offset, offset + PAGE - 1);
    if (error) throw error;
    for (const row of data ?? []) if (!known.has(row.operation_id)) { known.add(row.operation_id); missing.push(row.id); }
    if (data?.length) at = data[data.length - 1].created_at;
    if (!data || data.length < PAGE) break;
  }
  const operations: SyncOperation[] = [];
  for (let offset = 0; offset < missing.length; offset += PAYLOADS) {
    const ids = missing.slice(offset, offset + PAYLOADS);
    const { data, error } = await client!.from('workspace_operations').select('payload').eq('user_id', userId).in('id', ids).order('created_at', { ascending: true }).order('id', { ascending: true });
    if (error) throw error;
    // Never move the cursor past a change that did not arrive.
    if (data?.length !== ids.length) throw new Error('Some changes could not be downloaded.');
    operations.push(...data.map((row) => row.payload as SyncOperation));
  }
  return { operations, cursor: at ? { userId, at } : undefined };
}

// Live changes wait here until the changes before them have been applied.
let recovering = false;
let buffered: SyncOperation[] = [];
let replayedQueue = false;

async function syncUserId() {
  const userId = await cloudSync.sessionUserId();
  const owner = snapshotSource?.()?.syncUserId;
  // Until the workspace has an owner, signing in still has to combine it with the account (see hydrate).
  return userId && (!snapshotSource || owner === userId) ? userId : undefined;
}

async function downloadPayloads(userId: string, ids: number[]): Promise<SyncOperation[]> {
  const found = new Map<number, SyncOperation>();
  for (let offset = 0; offset < ids.length; offset += PAYLOADS) {
    const { data, error } = await client!.from('workspace_operations').select('id, payload').eq('user_id', userId).in('id', ids.slice(offset, offset + PAYLOADS));
    if (error) throw error;
    for (const row of data ?? []) found.set(row.id, row.payload as SyncOperation);
  }
  return ids.map((id) => { const payload = found.get(id); if (!payload) throw new Error('Some changes could not be downloaded.'); return payload; });
}
async function enqueue(userId: string, payloads: SyncPayload[]) {
  const source = crypto.randomUUID();
  const operations = payloads.map((payload) => ({ ...payload, source, timestamp: Date.now(), opId: crypto.randomUUID(), userId }) as SyncOperation);
  if (operations.length) await updateQueue((pending) => [...pending, ...operations]);
  return operations;
}
/** Compares this device with the account once, in case something here was never queued. */
async function unsentWork(userId: string): Promise<UnsentWork | undefined> {
  const local = snapshotSource?.();
  if (!local || !checked || local.syncCheck === 'done') return undefined;
  if (isStarterWorkspace(local)) return { edits: [], additions: () => [] };
  await queueWrites;
  const history = new HistoryIndex();
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await client!.from('workspace_operations').select(historyColumns).eq('user_id', userId).order('created_at', { ascending: true }).order('id', { ascending: true }).range(offset, offset + PAGE - 1);
    if (error) throw error;
    (data as unknown as HistoryRow[] | null)?.forEach((row) => history.add(row));
    if (!data || data.length < PAGE) break;
  }
  // Only the app for iPhone could be built without the cloud settings, so only there can an edit be missing.
  const includeEdits = local.syncCheck === 'unsent' || !local.syncCheck && isNativeIOS();
  const work = await findUnsentWork(local, await cloudSync.loadSnapshot(), history, (ids) => downloadPayloads(userId, ids), includeEdits);
  // Catching up replays the queue over older versions, and a closed app keeps it.
  if ((await enqueue(userId, work.edits)).length) replayedQueue = false;
  return work;
}
async function connect(userId: string) {
  if (channel) await client!.removeChannel(channel);
  const current = client!.channel(`workspace:${userId}`);
  channel = current;
  current.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'workspace_operations', filter: `user_id=eq.${userId}` }, (message) => {
    const operation = (message.new as { payload: SyncOperation }).payload;
    if (recovering) buffered.push(operation); else receiver?.(operation);
  }).subscribe((status) => {
    // Changes made before joining, or while the connection was down, are not delivered live.
    if (status === 'SUBSCRIBED' && channel === current) requestSync(false);
  });
}
async function catchUp(userId: string) {
  const { operations, cursor } = await missingOperations(userId);
  if (replayHistory) replayHistory(operations, cursor);
  else operations.forEach((operation) => receiver?.(operation));
  // If another catch-up was requested meanwhile, live changes wait for that one too.
  const live = wanted ? [] : buffered;
  if (!wanted) { buffered = []; recovering = false; }
  live.forEach((operation) => receiver?.(operation));
  if (!replayedQueue || operations.length || live.length) {
    await queueWrites;
    // Unsynchronized local edits are newer than the server history and must remain visible.
    (await get<SyncOperation[]>(QUEUE_KEY) ?? []).filter((operation) => !operation.userId || operation.userId === userId).forEach((operation) => (localReplay ?? receiver)?.(operation));
    replayedQueue = true;
  }
}

let syncing: Promise<void> | null = null;
let wanted: 'catch-up' | 'reconnect' | null = null;
let retryTimer: number | undefined;
let failures = 0;
function retryLater(delay: number) {
  setActivity('waiting');
  window.clearTimeout(retryTimer);
  retryTimer = window.setTimeout(() => void requestSync(true), delay);
}
/** Runs one synchronization at a time; requests made meanwhile share the next one. */
function requestSync(reconnect: boolean): Promise<void> {
  if (!client || !receiver) return Promise.resolve();
  wanted = reconnect || wanted === 'reconnect' ? 'reconnect' : 'catch-up';
  recovering = true;
  window.clearTimeout(retryTimer);
  syncing ??= (async () => {
    setActivity('syncing');
    try {
      while (wanted) {
        const task = wanted;
        wanted = null;
        recovering = true;
        const userId = await syncUserId();
        if (!userId) { buffered = []; recovering = false; setActivity('waiting'); continue; }
        if (task === 'reconnect') await connect(userId);
        const unsent = await unsentWork(userId);
        await catchUp(userId);
        if (unsent) {
          (await enqueue(userId, unsent.additions(snapshotSource!()))).forEach((operation) => localReplay?.(operation));
          checked?.();
        }
        failures = 0;
        if (snapshotSource) cloudSync.scheduleSnapshot(snapshotSource());
        setActivity('synced');
        await flush();
      }
    } catch (error) {
      console.warn('Workspace recovery is waiting for a connection.', error);
      retryLater(Math.min(60_000, 2000 * 2 ** failures++));
    } finally { syncing = null; }
  })();
  return syncing;
}

const sameContent = (a: WorkspaceStateData, b: WorkspaceStateData) => (Object.keys({ ...a, ...b }) as (keyof WorkspaceStateData)[])
  .every((key) => key === 'syncCursor' || key === 'syncHistoryReady' || key === 'syncCheck' || a[key] === b[key]);
let uploaded: { userId: string; data: WorkspaceStateData } | undefined;

const linkError = (code: string) => Object.assign(new Error(code), { code });

async function savedUser(): Promise<{ id?: string; email?: string } | undefined> {
  // A sign-in link in the address may be about to change the account.
  if (!client || !url || /[?#&](access_token|code|token_hash)=/.test(window.location.href)) return undefined;
  const key = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;
  const saved = isNativeIOS() ? await deviceAuthStorage.peek(key) : localStorage.getItem(key);
  return saved ? (JSON.parse(saved) as { user?: { id?: string; email?: string } }).user : undefined;
}

export const cloudSync = {
  get configured() { return Boolean(client); },
  async start(onOperation: (operation: SyncOperation) => void, getSnapshot?: () => WorkspaceStateData, onLocalReplay?: (operation: SyncOperation) => void, onHistory?: (operations: SyncOperation[], cursor?: SyncCursor) => void, onChecked?: () => void) {
    snapshotSource = getSnapshot; checked = onChecked ?? null;
    receiver = onOperation; localReplay = onLocalReplay ?? null; replayHistory = onHistory ?? null;
    if (!client) return () => undefined;
    window.addEventListener('online', () => void requestSync(true));
    // The initial session is covered by the first synchronization below.
    client.auth.onAuthStateChange((event) => { if (event !== 'INITIAL_SESSION') window.setTimeout(() => void requestSync(true), 0); });
    await requestSync(true);
  },
  async publish(...operations: SyncOperation[]) {
    if (!client || !operations.length) return;
    // Queue before requesting authentication: an offline auth request must not lose the edit.
    const userId = operations.every((operation) => operation.userId) ? undefined : await cloudSync.sessionUserId();
    await queue(operations.map((operation) => ({ ...operation, userId: operation.userId ?? userId })));
    if (navigator.onLine) await flush().catch(() => retryLater(60_000)); else setActivity('waiting');
  },
  activity: () => activity,
  onActivity(listener: () => void) { activityListeners.add(listener); return () => { activityListeners.delete(listener); }; },
  async status(): Promise<CloudSyncStatus> {
    if (!client) return { configured: false, connected: false };
    const { data: { session } } = await client.auth.getSession();
    // Without a connection an expired session cannot be renewed, but the device is still signed in.
    const user = session?.user ?? await savedUser().catch(() => undefined);
    return { configured: true, connected: Boolean(user), email: user?.email };
  },
  async sessionUserId(): Promise<string | undefined> {
    if (!client) return undefined;
    const { data } = await client.auth.getSession();
    return data.session?.user.id;
  },
  /** Who the session saved on this device belongs to, without contacting the server. */
  async savedSessionUserId(): Promise<string | undefined> { return (await savedUser())?.id; },
  async accessToken(): Promise<string | undefined> {
    if (!client) return undefined;
    const { data } = await client.auth.getSession();
    return data.session?.access_token;
  },
  async sendEmailCode(email: string) {
    if (!client) throw new Error('Supabase is not configured.');
    const { error } = await client.auth.signInWithOtp({ email: email.trim() });
    if (error) throw error;
  },
  async verifyEmailCode(email: string, token: string) {
    if (!client) throw new Error('Supabase is not configured.');
    const { error } = await client.auth.verifyOtp({ email: email.trim(), token: token.trim(), type: 'email' });
    if (error) throw error;
  },
  async verifyEmailLink(link: string) {
    if (!client || !url) throw new Error('Supabase is not configured.');
    let confirmation: URL;
    try { confirmation = new URL(link.trim()); }
    catch { throw linkError('link_incomplete'); }
    if (confirmation.origin !== new URL(url).origin || confirmation.pathname !== '/auth/v1/verify') throw linkError('link_foreign');
    const token_hash = confirmation.searchParams.get('token_hash') ?? confirmation.searchParams.get('token');
    const type = confirmation.searchParams.get('type');
    if (!token_hash || !type || !['email', 'signup', 'magiclink'].includes(type)) throw linkError('link_incomplete');
    const { error } = await client.auth.verifyOtp({ token_hash, type: type as EmailOtpType });
    if (error) throw error;
  },
  async setPassword(password: string) {
    if (!client) throw new Error('Supabase is not configured.');
    const { error } = await client.auth.updateUser({ password });
    if (error) throw error;
  },
  async signInWithPassword(email: string, password: string) {
    if (!client) throw new Error('Supabase is not configured.');
    const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  },
  async signOut() {
    if (!client) return;
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) throw error;
    window.clearTimeout(snapshotTimer);
    if (channel) { await client.removeChannel(channel); channel = null; }
  },
  async loadSnapshot(): Promise<WorkspaceStateData | null> {
    if (!client) return null;
    const userId = await cloudSync.sessionUserId(); if (!userId) return null;
    const { data, error } = await client.from('workspace_snapshots').select('data').eq('user_id', userId).maybeSingle();
    // Having no cloud copy and failing to read it are different: only the first may start from scratch.
    if (error) throw error;
    return (data?.data as WorkspaceStateData | undefined) ?? null;
  },
  scheduleSnapshot(data: WorkspaceStateData) {
    if (!client) return;
    window.clearTimeout(snapshotTimer);
    if (isStarterWorkspace(data)) return;
    snapshotTimer = window.setTimeout(async () => {
      if (!client) return;
      const userId = await cloudSync.sessionUserId(); if (!userId) return;
      // A workspace without an owner has not been combined with the account yet and must not replace its copy.
      if (data.syncUserId !== userId) return;
      if (uploaded?.userId === userId && sameContent(uploaded.data, data)) return;
      const { error } = await client.from('workspace_snapshots').upsert({ user_id: userId, data, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
      if (!error) uploaded = { userId, data };
    }, 10000);
  },
  _setClientForTests(value: SupabaseClient | null) { client = value; },
};
