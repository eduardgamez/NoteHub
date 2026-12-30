import { useWorkspace } from '../store/useWorkspace';
import { aiProvider } from './provider';
import { REVIEW_MESSAGE_PREFIX, applyMemoryChanges, memoryReviewContext } from './memoryReview';

/** What a proposal to delete a line shows as its result. */
export const REMOVED_LINE = 'Eliminar esta línea';
const RETRY_AFTER = 10 * 60_000;
let failedAt = 0;
/** A failed daily review is tried again later, not with every message. */
export const mayRetryReview = () => Date.now() - failedAt > RETRY_AFTER;

/** Reviews the whole memory and tells the user in the chat what changed. Returns false when it could not be done. */
export async function runMemoryReview(threadId: string, options: { model?: string; effort?: string; signal?: AbortSignal }): Promise<boolean> {
  try {
    const { personalProfile, chatThreads } = useWorkspace.getState();
    const response = await aiProvider.complete([{ role: 'user', content: 'Review the personal memory.' }], memoryReviewContext(personalProfile, chatThreads, new Date()), {
      ...options, purpose: 'memory-review',
      // Asking for progress keeps the connection alive during a long review.
      onProgress: () => {},
    });
    if (!response.memoryChanges) throw new Error('The memory review returned no result.');
    const state = useWorkspace.getState();
    // The memory was edited meanwhile: discard this result instead of overwriting the edit.
    if (state.personalProfile.updatedAt !== personalProfile.updatedAt) return false;
    const { profile, userLines } = applyMemoryChanges(personalProfile, response.memoryChanges);
    state.finishMemoryReview(profile);
    // A correction that was already suggested, even if rejected, is not suggested again.
    const suggestions = userLines.filter(({ line }) => !state.pendingProposals.some((item) => item.kind === 'profile.update' && item.payload.line === line));
    if (!state.chatSessions[threadId]) return true;
    if (response.text.trim()) state.appendChatMessage(threadId, { id: `${REVIEW_MESSAGE_PREFIX}${crypto.randomUUID()}`, role: 'assistant', content: `**Memoria personal**\n\n${response.text.trim()}`, createdAt: Date.now() });
    if (suggestions.length) state.enqueueProposals(suggestions.map((change) => ({
      id: crypto.randomUUID(), threadId, kind: 'profile.update' as const, title: 'Actualizar tu memoria personal', description: 'Este texto lo escribiste tú, así que solo cambia si lo apruebas.',
      before: change.line, after: change.value || REMOVED_LINE, payload: { ...change }, status: 'pending' as const, createdAt: Date.now(),
    })));
    return true;
  } catch {
    failedAt = Date.now();
    return false;
  }
}
