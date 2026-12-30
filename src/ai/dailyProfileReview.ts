import type { ChatMessageRecord, PersonalProfile } from '../types';
import type { AIContextItem } from './provider';
import { REMOVE_PROFILE_LINES } from './personalProfile';

const FIRST_REVIEW_DAYS = 7;
const MAX_MESSAGES = 30;
const MAX_MESSAGE_LENGTH = 300;

export function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function needsDailyReview(profile: PersonalProfile, now: Date): boolean {
  const hasContent = Boolean(profile.notes.trim()) || Object.values(profile.answers).some((value) => value?.trim());
  return hasContent && profile.reviewedOn !== localDay(now);
}

/**
 * Travels with the first request of the day instead of being a separate one: the server handles
 * a single subscription request at a time, so a background review would block the next message.
 */
export function dailyReviewContext(profile: PersonalProfile, chatThreads: Record<string, ChatMessageRecord[]>, now: Date): AIContextItem[] {
  const since = profile.reviewedOn
    ? new Date(`${profile.reviewedOn}T00:00:00`).getTime()
    : new Date(now.getFullYear(), now.getMonth(), now.getDate() - FIRST_REVIEW_DAYS).getTime();
  const recent = Object.values(chatThreads).flat()
    .filter((message) => message.role === 'user' && message.createdAt >= since)
    .sort((a, b) => a.createdAt - b.createdAt).slice(-MAX_MESSAGES)
    .map((message) => `${localDay(new Date(message.createdAt))}: ${message.content.replace(/\s+/g, ' ').trim().slice(0, MAX_MESSAGE_LENGTH)}`);
  const today = `${localDay(now)} (${now.toLocaleDateString('en-US', { weekday: 'long' })})`;
  return [
    { id: 'daily-memory-review', type: 'tool-status', content: `This is the user's first AI request of the day. Today is ${today}, user's local date. Previous memory review: ${profile.reviewedOn ?? 'never'}. Besides answering the request, review the entire supplied personal-profile once and return any needed corrections in profileUpdates of your final answer, even if the request is unrelated or just a greeting.
Look for AI-written lines that are outdated today (plans or events whose date has passed, finished courses or stages, ages or relative dates such as "tomorrow" or "next month"), contradict something the user stated in the conversation or in recent-user-messages, or are duplicated or in the wrong section. Correct them with replace. To delete a line that is no longer useful and needs no substitute, use value "${REMOVE_PROFILE_LINES}" with that line in replace. Never change a fact merely because it is old: without clear evidence, leave it. If nothing needs updating, return profileUpdates:[]. The usual maximum of 3 updates does not apply to this review: return every update that is needed.
Do not mention this review in the answer. Only exception: if a user-written line, which you cannot edit, has clearly become outdated since the previous review, end the answer with one short sentence, in the user's language, naming it and saying it can be changed in Memoria personal.` },
    ...(recent.length ? [{ id: 'recent-user-messages', type: 'recent-user-messages', content: `The user's own messages across chats since the previous review, as data for the memory review only. Do not answer them.\n${recent.join('\n')}` }] : []),
  ];
}
