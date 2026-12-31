import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CalendarEvent, CanvasBlock, InkStroke, Note, Workout, WorkspaceStateData } from '../types';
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
  /** False for an app built without the Supabase address and key. */
  configured = true;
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
        if (columns.includes('payload->')) return { error: null, data: rows.map((row) => Object.fromEntries(columns.split(', ').map((column) => {
          const [alias, path = alias] = column.split(/:(.*)/);
          const value = path.split(/->>?/).reduce<unknown>((item, key) => (item as Record<string, unknown> | undefined)?.[key], row);
          return [alias, structuredClone(value) ?? null];
        }))) };
        if (columns === 'id, payload') return this.failPayloads ? offline : { data: structuredClone(rows.map(({ id, payload }) => ({ id, payload }))), error: null };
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
      auth: { getSession: async () => ({ data: { session: this.user ? { user: { id: this.user } } : null } }), onAuthStateChange: () => ({}) },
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
    cloudSync._setClientForTests(this.configured ? this.client() : null);
    const store = useWorkspace;
    await store.getState().hydrate();
    // As in App: synchronization starts only once the workspace is open.
    const start = () => syncEngine.subscribe(store.getState().applyRemote, () => workspaceDataFrom(store.getState()), (cursor) => store.getState().finishSyncRecovery(cursor), () => store.getState().finishSyncCheck());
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

const workout = (id: string, title = id): Workout => ({ id, title, startedAt: '2026-12-30T18:00:00Z', endedAt: '2026-12-30T19:00:00Z', exercises: [] });
const event = (id: string, title = id): CalendarEvent => ({ id, title, start: '2026-12-30T10:00:00Z', end: '2026-12-30T11:00:00Z', color: 'green' });
const titles = (state: WorkspaceStateData) => ({ workouts: state.workouts.map((item) => item.title).sort(), events: state.calendarEvents.map((item) => item.title).sort() });

it.each([[false], [true]])('sends what was created in an app built without the cloud settings (already reopened by the previous version: %s)', async (reopened) => {
  const web = new Device(server), phone = new Device(server);
  const start = await history(web, 3);
  start.state().addEvent(event('meeting')); start.state().addEvent(event('dinner')); await start.save();
  await (await phone.open()).save();
  phone.configured = false;
  const offline = await phone.open();
  offline.state().addWorkout(workout('phone')); offline.state().addEvent(event('phone')); offline.state().updateEvent(event('meeting', 'meeting moved'));
  offline.state().addNote(note('written')); offline.state().upsertBlock('written', block('w', 'only on the phone'));
  offline.state().upsertBlock('n', block('extra', 'added offline')); offline.state().addStroke('n', stroke('offline-ink', 4));
  await offline.save();
  const online = await web.open();
  online.state().addWorkout(workout('web')); online.state().updateEvent(event('dinner', 'dinner moved')); online.state().upsertBlock('n', block('b', 'web text')); await online.save(); await online.upload();
  phone.configured = true;
  if (reopened) {
    // The previous version never asked for the comparison, and replaced the cloud copy with its own.
    const before = await phone.open();
    before.state().upsertBlock('written', block('w', 'edited after reopening')); await before.save(); await before.upload();
    (phone.disk.get('notehub-workspace-v1') as WorkspaceStateData).syncCheck = 'unsent';
    server.rows = server.rows.filter((row) => !['phone', 'written', 'extra', 'offline-ink'].some((id) => JSON.stringify(row.payload).includes(`"${id}"`)) || row.payload.kind === 'block.upsert' && row.payload.block.content === 'edited after reopening');
  }
  const app = await phone.open(); await app.save();
  const rows = server.rows.length;
  const other = await web.open(); await other.save();
  const fresh = await new Device(server).open();
  for (const { state } of [app, other, fresh]) {
    expect(titles(state())).toEqual({ workouts: ['phone', 'web'], events: ['dinner moved', 'meeting moved', 'phone'] });
    expect(state().notes.written.blocks.at(-1)?.content).toBe(reopened ? 'edited after reopening' : 'only on the phone');
    expect(state().notes.n.blocks.filter((item) => !item.isTitle).map((item) => item.content).sort()).toEqual(['added offline', 'web text']);
    expect(state().notes.n.strokes.map((item) => item.id).sort()).toEqual(['ink', 'offline-ink']);
  }
  await (await phone.open()).save(); await (await web.open()).save();
  expect(server.rows.length).toBe(rows);
});

it('does not bring back what another device deleted, nor send an older version', async () => {
  const web = new Device(server), phone = new Device(server);
  const start = await history(web, 3);
  start.state().addEvent(event('deleted')); start.state().addEvent(event('old')); await start.save();
  await (await phone.open()).save();
  const online = await web.open();
  online.state().removeEvent('deleted'); online.state().updateEvent(event('old', 'new')); online.state().removeProject('p'); await online.save();
  phone.configured = false; await (await phone.open()).save(); phone.configured = true;
  const app = await phone.open(); await app.save();
  for (const { state } of [app, await web.open()]) { expect(titles(state()).events).toEqual(['new']); expect(state().notes.n).toBeUndefined(); }
});

it.each([[true], [false]])('combines a device used without an account when it signs in (cloud settings: %s)', async (configured) => {
  const web = new Device(server), phone = new Device(server);
  const start = await history(web, 3);
  start.state().addWorkout(workout('web')); start.state().setProfileField('notes', 'From the web'); await start.save(); await start.upload();
  start.state().upsertBlock('n', block('after', 'after the cloud copy')); await settle();
  phone.user = ''; phone.configured = configured;
  const alone = await phone.open();
  alone.state().addProject({ id: 'q', title: 'Q', emoji: '◇', context: [] }); alone.state().addNote({ ...note('mine'), projectId: 'q' });
  alone.state().addWorkout(workout('phone')); alone.state().setProfileField('notes', 'From the phone'); await alone.save();
  phone.user = 'edu'; phone.configured = true;
  // Signing in, before the page reloads: nothing may be replaced yet.
  await alone.reconnect(); await alone.upload();
  expect(server.snapshots.get('edu')?.notes.n).toBeDefined(); expect(titles(server.snapshots.get('edu')!).workouts).toEqual(['web']);
  const app = await phone.open(); await app.save(); await app.upload();
  const other = await web.open(); await other.save();
  for (const { state } of [app, other, await new Device(server).open()]) {
    expect(titles(state()).workouts).toEqual(['phone', 'web']);
    expect(Object.keys(state().notes)).toEqual(expect.arrayContaining(['n', 'mine']));
    expect(state().projects.map((item) => item.id)).toEqual(expect.arrayContaining(['p', 'q']));
    expect(state().notes.n.blocks.map((item) => item.content)).toEqual(expect.arrayContaining(['v2', 'after the cloud copy']));
    expect(state().personalProfile.notes).toContain('From the web'); expect(state().personalProfile.notes).toContain('From the phone');
  }
});

it('keeps this device’s data untouched while the account cannot be read, and combines it later', async () => {
  const web = new Device(server), phone = new Device(server);
  await history(web, 3);
  phone.user = ''; const alone = await phone.open(); alone.state().addWorkout(workout('phone')); await alone.save();
  const saved = structuredClone(phone.disk.get('notehub-workspace-v1'));
  phone.user = 'edu'; phone.failSnapshot = true;
  const app = await phone.open(); await app.upload();
  expect(app.state().hydrated).toBe(false);
  expect(phone.disk.get('notehub-workspace-v1')).toEqual(saved);
  phone.failSnapshot = false; await vi.advanceTimersByTimeAsync(5100);
  expect(titles(app.state()).workouts).toEqual(['phone']); expect(app.state().notes.n).toBeDefined();
});

it.each([['phone'], ['web']])('keeps both memories when they were changed apart (last change on the %s)', async (last) => {
  const web = new Device(server), phone = new Device(server);
  const start = await history(web, 3);
  start.state().setProfileField('notes', 'Shared'); await start.save();
  await (await phone.open()).save();
  const onPhone = async () => { phone.configured = false; const app = await phone.open(); app.state().setProfileField('notes', 'Shared\nFrom the phone'); app.state().setProfileField('style', 'Short answers'); await app.save(); phone.configured = true; };
  const onWeb = async () => { const app = await web.open(); app.state().setProfileField('notes', 'Shared\nFrom the web'); await app.save(); };
  if (last === 'phone') { await onWeb(); await onPhone(); } else { await onPhone(); await onWeb(); }
  const app = await phone.open(); await app.save();
  const other = await web.open(); await other.save();
  for (const { state } of [app, other]) {
    expect(state().personalProfile.notes.split('\n').sort()).toEqual(['From the phone', 'From the web', 'Shared']);
    expect(state().personalProfile.answers.style).toBe('Short answers');
  }
});

it('shares the trash through the deletions, and restoring reaches every device', async () => {
  const { visibleTrash } = await import('../store/trash');
  server.clock = Date.now();
  const mac = await new Device(server).open();
  mac.state().addProject({ id: 'p', title: 'P', emoji: '◇', context: [] }); mac.state().addNote(note('n')); mac.state().upsertBlock('n', block('b', 'Written'));
  await mac.save(); await mac.upload();
  const phoneDevice = new Device(server), phone = await phoneDevice.open();
  expect(phone.state().notes.n.blocks.some((item) => item.content === 'Written')).toBe(true);
  mac.state().removeProject('p'); await settle(); await phone.save();
  expect(phone.state().notes.n).toBeUndefined();
  expect(visibleTrash(phone.state()).map((entry) => entry.id)).toEqual(['project:p']);
  // Restored without a connection, closed and opened again.
  phoneDevice.online = false;
  phone.state().restoreTrash('project:p'); await phone.save();
  const again = await phoneDevice.open();
  expect(again.state().notes.n).toBeDefined();
  phoneDevice.online = true; await again.reconnect(); await settle();
  expect(mac.state().notes.n.blocks.some((item) => item.content === 'Written')).toBe(true);
  expect(visibleTrash(mac.state())).toEqual([]);
});
