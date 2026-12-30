import { t } from '../i18n';
import type { ProposalKind } from '../types';
import { useWorkspace } from '../store/useWorkspace';
import { DEFAULT_WEEKS_AHEAD, cleanupDue, mayAskToday, oldItems } from './assistantSettings';
import { getAIPermissions } from './permissions';
import { REVIEW_MESSAGE_PREFIX } from './memoryReview';
import { hasStandingRequests } from './standingRequests';

const CLEANUP: ProposalKind = 'calendar.cleanup.delete';
const count = (amount: number, one: string, many: string) => amount ? [`${amount} ${amount === 1 ? one : many}`] : [];
const day = (value: string) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });

function say(threadId: string, content: string) {
  useWorkspace.getState().appendChatMessage(threadId, { id: `${REVIEW_MESSAGE_PREFIX}${crypto.randomUUID()}`, role: 'assistant', content, createdAt: Date.now() });
}

const mayAsk = (threadId: string, now: Date) => {
  const state = useWorkspace.getState();
  return Boolean(state.chatSessions[threadId]) && mayAskToday(state.personalProfile.assistant, now) && getAIPermissions().inspectCalendar;
};

const weeksQuestionPending = () => {
  const { assistant } = useWorkspace.getState().personalProfile;
  return assistant?.weeksAhead === undefined && !assistant?.askedWeeksAhead;
};

/** An offer to prepare a routine, wherever the AI learned of it, also asks how far ahead; only the first one does. */
export function withWeeksQuestion(text: string, suggested?: string): string {
  if (!suggested?.trim() || !text || !weeksQuestionPending()) return text;
  useWorkspace.getState().updateAssistant({ askedWeeksAhead: true });
  return `${text}\n\n${t`Si quieres, dime también con cuántas semanas de antelación los preparo. Si no me dices nada, serán ${DEFAULT_WEEKS_AHEAD}.`}`;
}

/** Part of the memory review: asked once, when the memory holds something that repeats. The answer is saved in the memory. */
export function askWeeksAhead(threadId: string, now: Date) {
  const { personalProfile, updateAssistant } = useWorkspace.getState();
  if (!mayAsk(threadId, now) || !hasStandingRequests(personalProfile) || !weeksQuestionPending()) return;
  say(threadId, t`¿Con cuántas semanas de antelación quieres que te prepare los eventos que se repiten? Si no me dices nada, serán ${DEFAULT_WEEKS_AHEAD}.`);
  updateAssistant({ askedWeeksAhead: true, lastQuestionAt: now.getTime() });
}

/** Offers to delete what is long past, as often as the memory says. It needs no request to the model. */
export function askCleanup(threadId: string, now = new Date()) {
  if (!mayAsk(threadId, now)) return;
  const state = useWorkspace.getState();
  const assistant = state.personalProfile.assistant;
  if (!cleanupDue(assistant, now) || state.pendingProposals.some((item) => item.kind === CLEANUP && item.status === 'pending')) return;
  const old = oldItems(state.calendarEvents, state.tasks, now.getTime());
  const total = old.events.length + old.tasks.length;
  if (!total) return;
  const summary = [...count(old.events.length, t('evento'), t('eventos')), ...count(old.tasks.length, t('recordatorio'), t('recordatorios'))].join(t(' y '));
  const asksHowOften = assistant?.cleanupEveryDays === undefined && !assistant?.askedCleanup;
  say(threadId, t`Tienes ${summary} de hace más de una semana. ¿${total === 1 ? t('Lo') : t('Los')} borro? Solo se ${total === 1 ? t('borrará') : t('borrarán')} si lo apruebas.${asksHowOften ? t(' Lo miraré una vez por semana; si prefieres otra frecuencia, dímela.') : ''}`);
  state.enqueueProposals([{
    id: crypto.randomUUID(), threadId, kind: CLEANUP, title: t`Borrar ${summary}`, description: t('Terminaron hace más de una semana.'),
    before: [...old.events.map((event) => `${event.title} · ${day(event.start)}`), ...old.tasks.map((task) => `${task.title} · ${day(task.due!)}`)].join('\n'),
    after: t('Eliminar del calendario'), payload: { eventIds: old.events.map((event) => event.id), taskIds: old.tasks.map((task) => task.id) }, status: 'pending', createdAt: now.getTime(),
  }]);
  state.updateAssistant({ askedCleanup: true, lastCleanupAt: now.getTime(), lastQuestionAt: now.getTime() });
}
