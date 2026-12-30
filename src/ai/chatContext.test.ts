import { beforeEach, expect, it, vi } from 'vitest';
import type { ChatMessageRecord, ChatSession } from '../types';
import { aiProvider } from './provider';
import { chatWindow, needsSummary, summarizeChat } from './chatContext';

vi.mock('./provider', () => ({ aiProvider: { complete: vi.fn() } }));
const complete = vi.mocked(aiProvider.complete);
beforeEach(() => complete.mockReset());
const chat = (count: number, length = 10): ChatMessageRecord[] => Array.from({ length: count }, (_, index) => ({ id: `m${index}`, role: index % 2 ? 'assistant' : 'user', content: `${index} `.padEnd(length, 'x'), createdAt: 1 }));
const session = (extra: Partial<ChatSession> = {}): ChatSession => ({ id: 's', scope: 'global', title: '', createdAt: 1, updatedAt: 1, ...extra });

it('sends an ordinary chat complete, also past the former 20 messages', () => {
  const messages = chat(40);
  expect(chatWindow(messages, session())).toEqual({ messages, context: [] });
  expect(needsSummary(messages, session())).toBe(false);
});
it('condenses only the older part of a very long chat and keeps the recent part word for word', async () => {
  const messages = chat(42);
  expect(needsSummary(messages, session())).toBe(true);
  // Until the summary exists nothing is lost.
  expect(chatWindow(messages, session()).messages).toHaveLength(42);
  complete.mockResolvedValueOnce({ text: ' Resumen ' });
  const condensed = await summarizeChat(messages, session(), {});
  expect(condensed).toEqual({ summary: 'Resumen', summaryUntil: 'm21' });
  const next = chatWindow([...messages, ...chat(1).map((message) => ({ ...message, id: 'new' }))], session(condensed!));
  expect(next.messages[0].id).toBe('m22');
  expect(next.messages).toHaveLength(21);
  expect(next.context[0].content).toContain('Resumen');
});
it('merges the previous summary the next time and survives a failure', async () => {
  const messages = chat(70);
  const previous = session({ summary: 'Antes', summaryUntil: 'm21' });
  complete.mockResolvedValueOnce({ text: 'Todo' });
  expect(await summarizeChat(messages, previous, {})).toEqual({ summary: 'Todo', summaryUntil: 'm49' });
  const [, context, options] = complete.mock.calls[0];
  expect(context[0].content).toBe('Antes');
  expect(context[1].content).not.toContain('USER: 20 ');
  expect(options?.purpose).toBe('summarize');
  complete.mockRejectedValueOnce(new Error('offline'));
  expect(await summarizeChat(messages, previous, {})).toBeNull();
});
it('says so when messages had to be left out', () => {
  const { messages, context } = chatWindow(chat(100), session());
  expect(messages).toHaveLength(20);
  expect(context[0].content).toContain('80 older messages');
});
it('counts length too, but always keeps the last messages', () => {
  const messages = chat(12, 10_000);
  expect(needsSummary(messages, session())).toBe(true);
  expect(chatWindow(chat(3, 90_000), session()).messages).toHaveLength(3);
});
