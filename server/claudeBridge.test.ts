import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ClaudeBridge, macOffline, macSignedOut, parseJobEvent } from './claudeBridge';

const token = 'a-long-private-token';
const request = { system: 'S', prompt: 'Hola', images: [] };
const create = () => new ClaudeBridge(createHash('sha256').update(token).digest('hex'));
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('accepts only the paired Mac and stays off without a pairing', () => {
  expect(create().authorized(`Bearer ${token}`)).toBe(true);
  expect(create().authorized('Bearer other')).toBe(false);
  expect(create().authorized(undefined)).toBe(false);
  const off = new ClaudeBridge(undefined);
  expect(off.enabled).toBe(false);
  expect(off.authorized('Bearer ')).toBe(false);
});
it('says the Mac is unavailable, or signed out, before sending anything', async () => {
  const bridge = create();
  await expect(bridge.run(request)).rejects.toThrow(macOffline);
  void bridge.poll(false, () => {});
  await expect(bridge.run(request)).rejects.toThrow(macSignedOut);
});
it('delivers a job to the waiting Mac and returns progress and result', async () => {
  const bridge = create();
  const poll = bridge.poll(true, () => {});
  const progress = vi.fn();
  const answer = bridge.run(request, progress);
  const job = (await poll)!;
  expect(job.prompt).toBe('Hola');
  expect(bridge.receive(job.id, { type: 'accepted' })).toBe(true);
  bridge.receive(job.id, { type: 'progress', text: 'Buscando' });
  bridge.receive(job.id, { type: 'result', text: '{}', model: 'sonnet' });
  await expect(answer).resolves.toEqual({ text: '{}', model: 'sonnet' });
  expect(progress).toHaveBeenCalledWith('Buscando');
  expect(bridge.receive(job.id, { type: 'accepted' })).toBe(false);
});
it('fails quickly when the Mac fell asleep with its connection open', async () => {
  const bridge = create();
  void bridge.poll(true, () => {});
  const answer = expect(bridge.run(request)).rejects.toThrow(macOffline);
  await vi.advanceTimersByTimeAsync(8_000);
  await answer;
  expect(bridge.problem).toBe(macOffline);
});
it('queues a job that arrives between two polls', async () => {
  const bridge = create();
  const first = bridge.poll(true, () => {});
  await vi.advanceTimersByTimeAsync(25_000);
  expect(await first).toBeNull();
  const answer = bridge.run(request);
  const job = await bridge.poll(true, () => {});
  bridge.receive(job!.id, { type: 'error', error: 'Límite de uso' });
  await expect(answer).rejects.toThrow('Límite de uso');
});
it('forgets a stopped job so the Mac stops working on it', async () => {
  const bridge = create();
  const poll = bridge.poll(true, () => {});
  const stop = new AbortController();
  const answer = bridge.run(request, undefined, stop.signal);
  const job = (await poll)!;
  bridge.receive(job.id, { type: 'accepted' });
  stop.abort();
  await expect(answer).rejects.toThrow('detenida');
  expect(bridge.receive(job.id, { type: 'accepted' })).toBe(false);
});
it('ignores malformed events', () => {
  expect(parseJobEvent({ type: 'result', text: 1 })).toBeNull();
  expect(parseJobEvent(undefined)).toBeNull();
});
