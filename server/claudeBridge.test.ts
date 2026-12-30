import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ClaudeBridge, computerOffline, computerSignedOut, parseJobEvent } from './claudeBridge';

const token = 'a-long-private-token';
const request = { system: 'S', prompt: 'Hola', images: [] };
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const id = hash(token);
const create = () => new ClaudeBridge(id);
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('accepts only the paired computer and stays off without a pairing', () => {
  expect(create().identify(`Bearer ${token}`)).toBe(id);
  expect(create().identify('Bearer other')).toBeNull();
  expect(create().identify(undefined)).toBeNull();
  const off = new ClaudeBridge(undefined);
  expect(off.enabled).toBe(false);
  expect(off.identify('Bearer ')).toBeNull();
});
it('says the computer is unavailable, or signed out, before sending anything', async () => {
  const bridge = create();
  await expect(bridge.run(request)).rejects.toThrow(computerOffline);
  void bridge.poll(id, false, () => {});
  await expect(bridge.run(request)).rejects.toThrow(computerSignedOut);
});
it('delivers a job to the waiting computer and returns progress and result', async () => {
  const bridge = create();
  const poll = bridge.poll(id, true, () => {});
  const progress = vi.fn();
  const answer = bridge.run(request, progress);
  const job = (await poll)!;
  expect(job.prompt).toBe('Hola');
  expect(bridge.receive(id, job.id, { type: 'accepted' })).toBe(true);
  bridge.receive(id, job.id, { type: 'progress', text: 'Buscando' });
  bridge.receive(id, job.id, { type: 'result', text: '{}', model: 'sonnet' });
  await expect(answer).resolves.toEqual({ text: '{}', model: 'sonnet' });
  expect(progress).toHaveBeenCalledWith('Buscando');
  expect(bridge.receive(id, job.id, { type: 'accepted' })).toBe(false);
});
it('fails quickly when the computer fell asleep with its connection open', async () => {
  const bridge = create();
  void bridge.poll(id, true, () => {});
  const answer = expect(bridge.run(request)).rejects.toThrow(computerOffline);
  await vi.advanceTimersByTimeAsync(8_000);
  await answer;
  expect(bridge.problem).toBe(computerOffline);
});
it('queues a job that arrives between two polls', async () => {
  const bridge = create();
  const first = bridge.poll(id, true, () => {});
  await vi.advanceTimersByTimeAsync(25_000);
  expect(await first).toBeNull();
  const answer = bridge.run(request);
  const job = await bridge.poll(id, true, () => {});
  bridge.receive(id, job!.id, { type: 'error', error: 'Límite de uso' });
  await expect(answer).rejects.toThrow('Límite de uso');
});
it('forgets a stopped job so the computer stops working on it', async () => {
  const bridge = create();
  const poll = bridge.poll(id, true, () => {});
  const stop = new AbortController();
  const answer = bridge.run(request, undefined, stop.signal);
  const job = (await poll)!;
  bridge.receive(id, job.id, { type: 'accepted' });
  stop.abort();
  await expect(answer).rejects.toThrow('detenida');
  expect(bridge.receive(id, job.id, { type: 'accepted' })).toBe(false);
});
it('ignores malformed events', () => {
  expect(parseJobEvent({ type: 'result', text: 1 })).toBeNull();
  expect(parseJobEvent(undefined)).toBeNull();
});
it('hands the job to another computer when the first one does not answer', async () => {
  const other = hash('other');
  const bridge = new ClaudeBridge(`${id},${other}`);
  void bridge.poll(id, true, () => {});
  const answer = bridge.run(request);
  const second = bridge.poll(other, true, () => {});
  await vi.advanceTimersByTimeAsync(8_000);
  const job = (await second)!;
  expect(bridge.receive(id, job.id, { type: 'accepted' })).toBe(false);
  bridge.receive(other, job.id, { type: 'result', text: '{}', model: 'opus' });
  await expect(answer).resolves.toEqual({ text: '{}', model: 'opus' });
});
it('works while one of the computers is signed out', () => {
  const other = hash('other');
  const bridge = new ClaudeBridge(`${id},${other}`);
  void bridge.poll(id, false, () => {});
  expect(bridge.problem).toBe(computerSignedOut);
  void bridge.poll(other, true, () => {});
  expect(bridge.problem).toBeNull();
});
it('pairs a computer once with the code from the app and remembers it', () => {
  const folder = mkdtempSync(join(tmpdir(), 'notehub-pairing-'));
  try {
    const store = join(folder, 'computers.json');
    const bridge = new ClaudeBridge('', store);
    expect(bridge.enabled).toBe(false);
    expect(bridge.pair('AAAA-AAAA', id)).toBe(false);
    const { code } = bridge.startPairing();
    expect(bridge.pair('0000-0000', id)).toBe(false);
    expect(bridge.pair(code, 'not a hash')).toBe(false);
    expect(bridge.pair(code.toLowerCase(), id)).toBe(true);
    expect(bridge.pair(code, hash('other'))).toBe(false);
    expect(new ClaudeBridge('', store).identify(`Bearer ${token}`)).toBe(id);
    expect(readFileSync(store, 'utf8')).not.toContain(token);
  } finally { rmSync(folder, { recursive: true }); }
});
it('stops accepting a pairing code after ten minutes or ten wrong attempts', () => {
  const bridge = new ClaudeBridge('', join(tmpdir(), 'notehub-never-written.json'));
  const late = bridge.startPairing().code;
  vi.advanceTimersByTime(601_000);
  expect(bridge.pair(late, id)).toBe(false);
  const { code } = bridge.startPairing();
  for (let attempt = 0; attempt < 10; attempt++) bridge.pair('0000-0000', id);
  expect(bridge.pair(code, id)).toBe(false);
});
