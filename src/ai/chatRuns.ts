import { create } from 'zustand';

export interface ChatRunError { threadId: string; message: string; settings?: boolean; quota?: boolean; retryContent?: string; proposalId?: string }
interface ChatRun { running: boolean; progress: string[]; error?: ChatRunError }
// Lives outside panels: navigating or closing a panel does not cancel its active request.
export const useChatRuns = create<{ runs: Record<string, ChatRun> }>(() => ({ runs: {} }));
const controllers = new Map<string, AbortController>();
export const chatRunSignal = (threadId: string) => controllers.get(threadId)?.signal;
/** Drops the connection, which makes the server stop the model too. */
export function stopChatRun(threadId: string) { controllers.get(threadId)?.abort(); }
export function startChatRun(threadId: string): boolean {
  if (useChatRuns.getState().runs[threadId]?.running) return false;
  controllers.set(threadId, new AbortController());
  useChatRuns.setState((state) => ({ runs: { ...state.runs, [threadId]: { running: true, progress: [] } } }));
  return true;
}
export function chatProgress(threadId: string, message: string) {
  useChatRuns.setState((state) => {
    const run = state.runs[threadId];
    if (!run?.running || !message.trim() || run.progress.at(-1) === message.trim()) return state;
    return { runs: { ...state.runs, [threadId]: { ...run, progress: [message.trim().slice(0, 2000)] } } };
  });
}
export function setChatRunError(threadId: string, error?: ChatRunError) {
  useChatRuns.setState((state) => ({ runs: { ...state.runs, [threadId]: { ...(state.runs[threadId] ?? { running: false, progress: [] }), error } } }));
}
export function finishChatRun(threadId: string) {
  controllers.delete(threadId);
  useChatRuns.setState((state) => ({ runs: { ...state.runs, [threadId]: { ...state.runs[threadId], running: false } } }));
}
