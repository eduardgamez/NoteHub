import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CanvasBlock, InkStroke, Note, WorkspaceStateData } from '../types';
import type { SyncOperation } from './syncEngine';

// Whole devices (store, storage and sync) against one invented server.
type Row = { id: number; user_id: string; operation_id: string; payload: SyncOperation; created_at: string };
class Server {
  rows: Row[] = [];
  /** Rows already numbered and dated whose transaction has not committed yet. */
  uncommitted = new Set<number>();
  snapshots = new Map<string, WorkspaceStateData>();
  sockets = new Set<{ device: Device; receive: (row: Row) => void }>();
  clock = Date.parse('2026-01-01T00:00:00Z');
  insert(row: Omit<Row, 'id' | 'created_at'>, commit = true) {
    if (this.rows.some((item) => item.operation_id === row.operation_id)) return { error: { code: '23505' } };
    const saved = structuredClone({ ...row, id: this.rows.length + 1, created_at: new Date(this.clock += 1000).toISOString().replace('Z', '123+00:00') });
    this.rows.push(saved);
    if (commit) this.sockets.forEach((socket) => { if (socket.device.online && socket.device.live) socket.receive(structuredClone(saved)); });
    else this.uncommitted.add(saved.id);
    return { error: null };
  }
}
class Device {
  disk = new Map<string, unknown>();
  online = true;
  live = true;
  failPayloads = false;
  failSnapshot = false;
  payloads = 0;
  listed = 0;
  snapshotReads = 0;
  user = 'edu';
  joined: ((status: string) => void) | null = null;
  constructor(public server: Server) {}
  client() {
    const { server } = this;
    const offline = { data: null, error: new Error('Offline') };
    const table = (name: string) => {
      let columns = '', from = 0, to = Infinity;
      const filters: ((row: Row) => boolean)[] = [];
      const run = () => {
        if (!this.online) return offline;
        const rows = server.rows.filter((row) => !server.uncommitted.has(row.id) && filters.every((filter) => filter(row)))
          .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id).slice(from, to + 1);
        if (columns === 'payload') {
          if (this.failPayloads) return offline;
          this.payloads += rows.length;
          return { data: structuredClone(rows.map(({ payload }) => ({ payload }))), error: null };
        }
        this.listed += rows.length;
        return { data: rows.map(({ id, operation_id, created_at }) => ({ id, operation_id, created_at })), error: null };
      };
      const query = {
        select: (value: string) => { columns = value; return query; },
        eq: (key: 'user_id', value: string) => { filters.push((row) => row[key] === value); return query; },
        gte: (_key: string, value: string) => { filters.push((row) => Date.parse(row.created_at) >= Date.parse(value)); return query; },
        in: (_key: string, ids: number[]) => { filters.push((row) => ids.includes(row.id)); return query; },
        order: () => query,
        range: (a: number, b: number) => { from = a; to = b; return query; },
        then: (done: (value: unknown) => void) => Promise.resolve().then(run).then(done),
        maybeSingle: async () => { this.snapshotReads++; return this.online && !this.failSnapshot ? { data: server.snapshots.has(this.user) ? { data: structuredClone(server.snapshots.get(this.user)) } : null } : offline; },
        insert: async (row: Row) => this.online ? server.insert(row) : offline,
        upsert: async (row: { user_id: string; data: WorkspaceStateData }) => { if (!this.online) return offline; server.snapshots.set(row.user_id, structuredClone(row.data)); return { error: null }; },
      };
      void name;
      return query;
    };
    return {
      from: table,
      auth: { getSession: async () => ({ data: { session: { user: { id: this.user } } } }), onAuthStateChange: () => ({}) },
      channel: () => {
        const socket = { device: this as Device, receive: (() => {}) as (row: Row) => void };
        const channel = {
          socket,
          on: (_type: string, _filter: unknown, listener: (message: { new: Row }) => void) => { socket.receive = (row) => listener({ new: row }); return channel; },
          subscribe: (status: (value: string) => void) => { this.joined = status; server.sockets.add(socket); if (this.online) queueMicrotask(() => status('SUBSCRIBED')); return channel; },
        };
        return channel;
      },
      removeChannel: async (channel: { socket: { device: Device; receive: (row: Row) => void } }) => { server.sockets.delete(channel.socket); },
    } as unknown as SupabaseClient;
  }
  /** Starts the app from what is on this device's disk, as a fresh launch does. */
  async open() {
    this.server.sockets.forEach((socket) => { if (socket.device === this) this.server.sockets.delete(socket); });
    this.payloads = this.listed = this.snapshotReads = 0;
    vi.resetModules();
    const { disk } = this;
    vi.doMock('idb-keyval', () => ({
      get: async (key: string) => structuredClone(disk.get(key)),
      set: async (key: string, value: unknown) => { disk.set(key, structuredClone(value)); },
    }));
    const { cloudSync } = await import('./cloudSync');
    const { syncEngine } = await import('./syncEngine');
    const { useWorkspace, workspaceDataFrom } = await import('../store/useWorkspace');
    cloudSync._setClientForTests(this.client());
    const store = useWorkspace;
    await store.getState().hydrate();
    // As in App: synchronization starts only once the workspace is open.
    const start = () => syncEngine.subscribe(store.getState().applyRemote, () => workspaceDataFrom(store.getState()), (cursor) => store.getState().finishSyncRecovery(cursor));
    if (store.getState().hydrated) start();
    else { const stop = store.subscribe((state) => { if (state.hydrated) { stop(); start(); } }); }
    await settle();
    return {
      store,
      state: () => store.getState(),
      /** Lets the delayed save and cloud copy happen. */
      save: async () => { await vi.advanceTimersByTimeAsync(400); await settle(); },
      upload: async () => { await vi.advanceTimersByTimeAsync(10_500); await settle(); },
      reconnect: async () => { window.dispatchEvent(new Event('online')); await settle(); },
    };
  }
}
const settle = () => vi.advanceTimersByTimeAsync(50);
const block = (id: string, content: string): CanvasBlock => ({ id, type: 'text', x: 0, y: 0, width: 100, height: 40, content });
const stroke = (id: string, x: number): InkStroke => ({ id, color: '#000', width: 2, points: [{ x, y: 0 }], bounds: { x, y: 0, width: 1, height: 1 } });
const note = (id: string): Note => ({ id, title: id, emoji: '◇', projectId: 'p', updatedAt: 1, blocks: [], strokes: [] });
const inkX = (state: WorkspaceStateData, id: string, ink: string) => state.notes[id].strokes.filter((item) => item.id === ink).map((item) => item.points[0].x);
const shape = (state: WorkspaceStateData) => Object.fromEntries(Object.entries(state.notes).map(([id, item]) => [id, {
  blocks: item.blocks.map(({ id: blockId, content }) => [blockId, content]), strokes: item.strokes.map((ink) => [ink.id, ink.points[0].x]),
}]));
const history = async (device: Device, edits = 700) => {
  const app = await device.open();
  app.state().addProject({ id: 'p', title: 'P', emoji: '◇', context: [] });
  app.state().addNote(note('n'));
  app.state().addStroke('n', stroke('ink', 0));
  app.state().moveStrokes('n', ['ink'], 10, 0);
  for (let index = 0; index < edits; index++) app.state().upsertBlock('n', block('b', `v${index}`));
  await vi.waitFor(() => expect(device.disk.get('notehub-cloud-operation-queue-v1')).toEqual([]));
  await app.save(); await app.upload();
  return app;
};

let server: Server;
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('BroadcastChannel', undefined); vi.spyOn(console, 'warn').mockImplementation(() => {}); server = new Server(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.doUnmock('idb-keyval'); });

it('opens again without downloading the history or the cloud copy', async () => {
  const mac = new Device(server);
  const before = shape((await history(mac)).state());
  server.clock += 86_400_000;
  server.insert({ user_id: 'edu', operation_id: 'new', payload: { kind: 'block.upsert', noteId: 'n', block: block('c', 'from phone'), opId: 'new', source: 'phone', timestamp: 1 } });
  const app = await (async () => { const opened = await mac.open(); await opened.save(); return opened; })();
  expect(mac.payloads).toBeLessThanOrEqual(1);
  expect(mac.snapshotReads).toBe(0);
  expect(app.state().notes.n.blocks.find((item) => item.id === 'c')?.content).toBe('from phone');
  expect(shape(app.state()).n.strokes).toEqual(before.n.strokes);
  server.clock += 86_400_000;
  await mac.open();
  expect(mac.payloads).toBe(0);
  expect(mac.listed).toBeLessThanOrEqual(2);
});

it('upgrades from the current version without repeating or losing a change', async () => {
  const mac = new Device(server);
  await history(mac);
  const saved = mac.disk.get('notehub-workspace-v1') as WorkspaceStateData;
  delete saved.syncCursor;
  server.insert({ user_id: 'edu', operation_id: 'move', payload: { kind: 'stroke.move', noteId: 'n', strokeIds: ['ink'], dx: 5, dy: 0, opId: 'move', source: 'phone', timestamp: 1 } });
  const app = await mac.open(); await app.save();
  expect(mac.payloads).toBe(1);
  expect(inkX(app.state(), 'n', 'ink')).toEqual([15]);
  expect(inkX((await mac.open()).state(), 'n', 'ink')).toEqual([15]);
  expect((mac.disk.get('notehub-workspace-v1') as WorkspaceStateData).syncCursor?.userId).toBe('edu');
});

it('gives a new device everything, including changes after the cloud copy', async () => {
  const mac = new Device(server), phone = new Device(server);
  const app = await history(mac);
  app.state().addStroke('n', stroke('late', 1)); app.state().moveStrokes('n', ['late'], 2, 0);
  await settle();
  const other = await phone.open();
  expect(shape(other.state())).toEqual(shape(app.state()));
  expect(phone.payloads).toBe(2);
});

it('merges offline edits from two devices once each', async () => {
  const mac = new Device(server), phone = new Device(server);
  await history(mac, 5); await (await phone.open()).save();
  mac.online = false; phone.online = false;
  const a = await mac.open();
  a.state().addStroke('n', stroke('a', 1)); a.state().moveStrokes('n', ['a', 'ink'], 100, 0); await a.save();
  const b = await phone.open();
  b.state().addStroke('n', stroke('b', 1)); b.state().moveStrokes('n', ['b', 'ink'], 1000, 0); await b.save();
  mac.online = true; const a2 = await mac.open(); await a2.save();
  phone.online = true; const b2 = await phone.open(); await b2.save();
  await settle();
  for (const app of [a2, b2]) {
    expect(inkX(app.state(), 'n', 'ink')).toEqual([1110]);
    expect(inkX(app.state(), 'n', 'a')).toEqual([101]);
    expect(inkX(app.state(), 'n', 'b')).toEqual([1001]);
  }
  expect(new Set(server.rows.map((row) => row.operation_id)).size).toBe(server.rows.length);
});

it('receives a change that was still being written during the previous catch-up', async () => {
  const mac = new Device(server);
  await history(mac, 3);
  const add = (opId: string, commit: boolean) => server.insert({ user_id: 'edu', operation_id: opId, payload: { kind: 'stroke.add', noteId: 'n', stroke: stroke(opId, 1), opId, source: 'phone', timestamp: 1 } }, commit);
  mac.live = false;
  add('slow', false); add('fast', true);
  const first = await mac.open(); await first.save();
  expect(first.state().notes.n.strokes.map((item) => item.id)).toEqual(['ink', 'fast']);
  server.uncommitted.clear();
  expect((await mac.open()).state().notes.n.strokes.map((item) => item.id)).toEqual(['ink', 'fast', 'slow']);
});

it('downloads again what was received but not saved before the app closed', async () => {
  const mac = new Device(server);
  await history(mac, 3);
  server.clock += 86_400_000;
  server.insert({ user_id: 'edu', operation_id: 'x', payload: { kind: 'stroke.add', noteId: 'n', stroke: stroke('x', 1), opId: 'x', source: 'phone', timestamp: 1 } });
  const disk = structuredClone(mac.disk);
  expect(inkX((await mac.open()).state(), 'n', 'x')).toEqual([1]);
  mac.disk = disk; // closed before the save
  expect(inkX((await mac.open()).state(), 'n', 'x')).toEqual([1]);
});

it('does not move past changes that failed to download, and retries by itself in order', async () => {
  const mac = new Device(server);
  await history(mac, 3);
  const edit = (opId: string) => server.insert({ user_id: 'edu', operation_id: opId, payload: { kind: 'block.upsert', noteId: 'n', block: block('b', opId), opId, source: 'phone', timestamp: 1 } });
  edit('older');
  mac.failPayloads = true;
  const app = await mac.open();
  edit('newer');
  await settle();
  expect(app.state().notes.n.blocks.find((item) => item.id === 'b')?.content).toBe('v2');
  mac.failPayloads = false;
  await vi.advanceTimersByTimeAsync(3000);
  expect(app.state().notes.n.blocks.find((item) => item.id === 'b')?.content).toBe('newer');
});

it('recovers what it missed when the live connection comes back', async () => {
  const mac = new Device(server);
  const app = await history(mac, 3);
  mac.live = false;
  server.insert({ user_id: 'edu', operation_id: 'missed', payload: { kind: 'stroke.move', noteId: 'n', strokeIds: ['ink'], dx: 1, dy: 0, opId: 'missed', source: 'phone', timestamp: 1 } });
  await settle();
  expect(inkX(app.state(), 'n', 'ink')).toEqual([10]);
  mac.live = true;
  mac.joined!('SUBSCRIBED'); await settle();
  expect(inkX(app.state(), 'n', 'ink')).toEqual([11]);
});

it('uploads the cloud copy again only when something changed', async () => {
  const mac = new Device(server);
  const app = await history(mac, 3);
  server.snapshots.clear();
  await app.reconnect(); await app.upload();
  expect(server.snapshots.size).toBe(0);
  app.state().upsertBlock('n', block('b', 'changed'));
  await app.upload();
  expect(server.snapshots.get('edu')?.notes.n.blocks.find((item) => item.id === 'b')?.content).toBe('changed');
});

it('waits for the cloud copy on a new device instead of opening and uploading an incomplete one', async () => {
  const mac = new Device(server), phone = new Device(server);
  const app = await history(mac, 3);
  const cloud = structuredClone(server.snapshots.get('edu'));
  phone.failSnapshot = true;
  const other = await phone.open();
  expect(other.state().hydrated).toBe(false);
  expect(other.state().cloudUnavailable).toBe(true);
  await other.upload();
  expect(phone.disk.has('notehub-workspace-v1')).toBe(false);
  expect(server.snapshots.get('edu')).toEqual(cloud);
  phone.failSnapshot = false;
  await vi.advanceTimersByTimeAsync(5100);
  expect(other.state().hydrated).toBe(true);
  expect(shape(other.state())).toEqual(shape(app.state()));
});

it('rebuilds a new device from the history when there is no cloud copy yet', async () => {
  const mac = new Device(server), phone = new Device(server);
  const app = await history(mac, 3);
  server.snapshots.clear();
  const other = await phone.open();
  expect(shape(other.state())).toEqual(shape(app.state()));
  await other.save();
  expect(shape((await phone.open()).state())).toEqual(shape(app.state()));
});
