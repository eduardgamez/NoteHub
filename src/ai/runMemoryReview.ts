import { t } from '../i18n';
import { useWorkspace } from '../store/useWorkspace';
import { aiProvider } from './provider';
import { currentTimeContext } from './currentTime';
import { assistantContext, weeksAhead, withSuggestion } from './assistantSettings';
import { getAIPermissions } from './permissions';
import { eventTime, hasStandingRequests, missingEvents, standingRequestContext } from './standingRequests';
import { REVIEW_MESSAGE_PREFIX, applyMemoryChanges, memoryReviewContext } from './memoryReview';

/** What a proposal to delete a line shows as its result. */
export const REMOVED_LINE = t('Eliminar esta línea');
const RETRY_AFTER = 10 * 60_000;
let failedAt = 0;
/** A failed daily review is tried again later, not with every message. */
export const mayRetryReview = () => Date.now() - failedAt > RETRY_AFTER;

/** Reviews the whole memory and tells the user in the chat what changed. Returns false when it could not be done. */
export async function runMemoryReview(threadId: string, options: { model?: string; effort?: string; signal?: AbortSignal }): Promise<boolean> {
  try {
    const { personalProfile, chatThreads, calendarEvents } = useWorkspace.getState();
    const now = new Date();
    // The calendar only travels when the memory holds a request that needs it.
    const mayReadCalendar = getAIPermissions().inspectCalendar;
    const checksCalendar = hasStandingRequests(personalProfile) && mayReadCalendar;
    const weeks = weeksAhead(personalProfile.assistant);
    const response = await aiProvider.complete([{ role: 'user', content: 'Review the personal memory.' }], [
      currentTimeContext(now), ...(mayReadCalendar ? [assistantContext(personalProfile.assistant, now)] : []), ...memoryReviewContext(personalProfile, chatThreads, now), ...(checksCalendar ? standingRequestContext(calendarEvents, now, weeks) : []),
    ], {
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
    state.updateAssistant({ ...withSuggestion(profile.assistant, response.suggested), ...(response.text.includes('?') ? { lastQuestionAt: now.getTime() } : {}) });
    // A correction that was already suggested, even if rejected, is not suggested again.
    const suggestions = userLines.filter(({ line }) => !state.pendingProposals.some((item) => item.kind === 'profile.update' && item.payload.line === line));
    if (!state.chatSessions[threadId]) return true;
    const events = checksCalendar ? missingEvents(response.proposals ?? [], state.calendarEvents, state.pendingProposals, now, weeks) : [];
    const text = [response.text.trim(), events.length ? t`${events.length === 1 ? t('Falta 1 evento') : t`Faltan ${events.length} eventos`} de lo que me encargaste. ${events.length === 1 ? t('Lo tienes') : t('Los tienes')} aquí para aprobar.` : ''].filter(Boolean).join('\n\n');
    if (text) state.appendChatMessage(threadId, { id: `${REVIEW_MESSAGE_PREFIX}${crypto.randomUUID()}`, role: 'assistant', content: t`**Memoria personal**\n\n${text}`, createdAt: Date.now() });
    if (suggestions.length) state.enqueueProposals(suggestions.map((change) => ({
      id: crypto.randomUUID(), threadId, kind: 'profile.update' as const, title: t('Actualizar tu memoria personal'), description: t('Este texto lo escribiste tú, así que solo cambia si lo apruebas.'),
      before: change.line, after: change.value || REMOVED_LINE, payload: { ...change }, status: 'pending' as const, createdAt: Date.now(),
    })));
    if (events.length) state.enqueueProposals(events.map((event) => ({
      id: crypto.randomUUID(), threadId, kind: 'calendar.create' as const, title: `${event.title} · ${eventTime(event.start, event.end)}`, description: t('Crear evento de un encargo guardado en tu memoria personal.'),
      after: event.title, payload: { ...event }, status: 'pending' as const, createdAt: Date.now(),
    })));
    return true;
  } catch {
    failedAt = Date.now();
    return false;
  }
}
