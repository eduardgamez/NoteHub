import type { ChatMessageRecord, ChatSession } from '../types';
import { aiProvider, type AIContextItem } from './provider';

/** Chats are sent word for word until they pass one of these limits; only then is the older part condensed. */
export const LONG_CHAT_MESSAGES = 40;
export const LONG_CHAT_CHARACTERS = 80_000;
/** The recent part always stays word for word. */
const KEPT_MESSAGES = 20;
const KEPT_CHARACTERS = 40_000;
const MIN_KEPT_MESSAGES = 6;

const characters = (messages: ChatMessageRecord[]) => messages.reduce((total, message) => total + message.content.length, 0);

function recentPart(messages: ChatMessageRecord[]): ChatMessageRecord[] {
  let size = 0;
  let start = messages.length;
  while (start > 0 && messages.length - start < KEPT_MESSAGES) {
    size += messages[start - 1].content.length;
    if (size > KEPT_CHARACTERS && messages.length - start >= MIN_KEPT_MESSAGES) break;
    start--;
  }
  return messages.slice(start);
}

function afterSummary(messages: ChatMessageRecord[], session?: ChatSession) {
  const index = session?.summary ? messages.findIndex((message) => message.id === session.summaryUntil) : -1;
  return { summary: index >= 0 ? session!.summary! : '', rest: messages.slice(index + 1) };
}

const isLong = (messages: ChatMessageRecord[]) => messages.length > LONG_CHAT_MESSAGES || characters(messages) > LONG_CHAT_CHARACTERS;

/** What the model gets of a chat: everything, or a summary of the older part and the rest word for word. */
export function chatWindow(messages: ChatMessageRecord[], session?: ChatSession): { messages: ChatMessageRecord[]; context: AIContextItem[] } {
  const { summary, rest } = afterSummary(messages, session);
  const context: AIContextItem[] = summary ? [{ id: 'conversation-summary', type: 'conversation-summary', content: `Summary of the older part of this same chat, which came before the messages supplied:\n${summary}` }] : [];
  // A summary is prepared after each answer. If it failed, twice the limit is still sent before anything is left out.
  if (rest.length <= LONG_CHAT_MESSAGES * 2 && characters(rest) <= LONG_CHAT_CHARACTERS * 2) return { messages: rest, context };
  const recent = recentPart(rest);
  context.push({ id: 'conversation-omitted', type: 'tool-status', content: `${rest.length - recent.length} older messages of this chat are not supplied. If the request depends on them, say so instead of guessing.` });
  return { messages: recent, context };
}

export function needsSummary(messages: ChatMessageRecord[], session?: ChatSession): boolean {
  const { rest } = afterSummary(messages, session);
  return isLong(rest) && recentPart(rest).length < rest.length;
}

/** Condenses the older part, together with the previous summary. Returns null if it could not be done; the chat keeps working. */
export async function summarizeChat(messages: ChatMessageRecord[], session: ChatSession | undefined, options: { model?: string; effort?: string; signal?: AbortSignal }): Promise<{ summary: string; summaryUntil: string } | null> {
  const { summary, rest } = afterSummary(messages, session);
  const older = rest.slice(0, rest.length - recentPart(rest).length);
  if (!older.length) return null;
  try {
    const response = await aiProvider.complete([{ role: 'user', content: 'Summarize the older part of the chat.' }], [
      ...(summary ? [{ id: 'previous-summary', type: 'previous-summary', content: summary }] : []),
      { id: 'older-messages', type: 'older-messages', content: older.map((message) => `[${new Date(message.createdAt).toLocaleDateString('sv')}] ${message.role === 'user' ? 'USER' : 'ASSISTANT'}${message.attachments?.length ? ` (attached: ${message.attachments.map((item) => item.name).join(', ')})` : ''}: ${message.content}`).join('\n\n') },
    ], { ...options, purpose: 'summarize', onProgress: () => {} });
    const text = response.text.trim();
    return text ? { summary: text, summaryUntil: older.at(-1)!.id } : null;
  } catch { return null; }
}
