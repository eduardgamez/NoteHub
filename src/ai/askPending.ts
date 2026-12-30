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

/** Asks what is waiting for the user, one thing a day. These questions need no request to the model. */
export function askPending(threadId: string, now = new Date()) {
  const state = useWorkspace.getState();
  const assistant = state.personalProfile.assistant;
  if (!state.chatSessions[threadId] || !mayAskToday(assistant, now) || !getAIPermissions().inspectCalendar) return;
  const say = (content: string) => state.appendChatMessage(threadId, { id: `${REVIEW_MESSAGE_PREFIX}${crypto.randomUUID()}`, role: 'assistant', content, createdAt: Date.now() });

  if (hasStandingRequests(state.personalProfile) && assistant?.weeksAhead === undefined && !assistant?.askedWeeksAhead) {
    say(t`¿Con cuántas semanas de antelación quieres que te prepare los eventos que se repiten? Si no me dices nada, serán ${DEFAULT_WEEKS_AHEAD}.`);
    state.updateAssistant({ askedWeeksAhead: true, lastQuestionAt: now.getTime() });
    return;
  }

  if (!cleanupDue(assistant, now) || state.pendingProposals.some((item) => item.kind === CLEANUP && item.status === 'pending')) return;
  const old = oldItems(state.calendarEvents, state.tasks, now.getTime());
  const total = old.events.length + old.tasks.length;
  if (!total) return;
  const summary = [...count(old.events.length, t('evento'), t('eventos')), ...count(old.tasks.length, t('recordatorio'), t('recordatorios'))].join(t(' y '));
  const asksHowOften = assistant?.cleanupEveryDays === undefined && !assistant?.askedCleanup;
  say(t`Tienes ${summary} de hace más de una semana. ¿${total === 1 ? t('Lo') : t('Los')} borro? Solo se ${total === 1 ? t('borrará') : t('borrarán')} si lo apruebas.${asksHowOften ? t(' Lo miraré una vez por semana; si prefieres otra frecuencia, dímela.') : ''}`);
  state.enqueueProposals([{
    id: crypto.randomUUID(), threadId, kind: CLEANUP, title: t`Borrar ${summary}`, description: t('Terminaron hace más de una semana.'),
    before: [...old.events.map((event) => `${event.title} · ${day(event.start)}`), ...old.tasks.map((task) => `${task.title} · ${day(task.due!)}`)].join('\n'),
    after: t('Eliminar del calendario'), payload: { eventIds: old.events.map((event) => event.id), taskIds: old.tasks.map((task) => task.id) }, status: 'pending', createdAt: now.getTime(),
  }]);
  state.updateAssistant({ askedCleanup: true, lastCleanupAt: now.getTime(), lastQuestionAt: now.getTime() });
}
