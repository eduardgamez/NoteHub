import { t } from '../i18n';
import { apiUrl } from '../native/bridge';
import { readProgressStream } from './progressStream';
import type { AssistantState, ProfileUpdate, ProposalKind } from '../types';
import type { MemoryChange } from './memoryReview';
import { cloudSync } from '../sync/cloudSync';
import { getProviderKey } from './keyVault';

export type ProviderId = 'openai' | 'anthropic' | 'gemini' | 'codex' | 'claude';
// Codex and Claude Code run on the server with the owner's subscription instead of an API key.
export type SubscriptionProvider = 'codex' | 'claude';
export const isSubscriptionProvider = (provider: ProviderId): provider is SubscriptionProvider => provider === 'codex' || provider === 'claude';
export interface AIContextItem { id: string; type: string; content: string }
export interface AIMessage { role: 'user' | 'assistant'; content: string }
export interface ProviderProposal {
  kind: ProposalKind;
  title: string;
  description: string;
  before?: string;
  after: string;
  payload: Record<string, unknown>;
}
export interface AIResponse { text: string; progress?: string; proposals?: ProviderProposal[]; profileUpdates?: ProfileUpdate[]; readFiles?: string[]; readBlocks?: string[]; readInk?: string[]; readWorkspace?: Array<'calendar' | 'calendar-past' | 'tasks' | 'tasks-past' | 'gym' | 'context' | 'profile'>; readAttachments?: string[]; searchNotes?: string[]; gymQueries?: Array<Record<string, unknown>>; searchWeb?: boolean; reviewMemory?: boolean; memoryChanges?: MemoryChange[]; settings?: Pick<AssistantState, 'weeksAhead' | 'cleanupEveryDays'>; suggested?: string; model?: string; sources?: Array<{ title: string; url: string }> }
export interface GeminiModelOption { id: string; label: string; profile: 'fast' | 'reasoning' }
export interface CodexModelOption { id: string; label: string; default: boolean; defaultReasoningEffort: string; supportedReasoningEfforts: Array<{ reasoningEffort: string; description: string }> }
export interface ProviderStatus { openai: boolean; anthropic: boolean; gemini: boolean; codex: boolean; claude: boolean; codexInstalled?: boolean; claudeInstalled?: boolean; claudeProblem?: string | null; claudeCanPair?: boolean; models?: Record<ProviderId, string> }
export interface CodexLoginState { status: 'idle' | 'pending' | 'complete' | 'failed'; verificationUrl?: string; userCode?: string; message?: string }

export interface AIProvider {
  id: string;
  name: string;
  complete(messages: AIMessage[], context: AIContextItem[], options?: { global?: boolean; web?: boolean; purpose?: 'transcribe' | 'memory-review' | 'summarize'; model?: string; thinking?: 'standard' | 'extended'; effort?: string; onProgress?: (text: string) => void; signal?: AbortSignal }): Promise<AIResponse>;
}

/** What this version of the app can carry out; the server only offers the model what the app understands. */
export const AI_FEATURES = ['calendar-update', 'note-search', 'gym-move'];

export class AIConfigurationError extends Error {}
export class AIUnavailableError extends Error {}
export class AIQuotaError extends Error {}

export class ServerAIProvider implements AIProvider {
  id = 'notehub-server';
  name = 'NoteHub secure server';

  async complete(messages: AIMessage[], context: AIContextItem[], options?: { global?: boolean; web?: boolean; purpose?: 'transcribe' | 'memory-review' | 'summarize'; model?: string; thinking?: 'standard' | 'extended'; effort?: string; onProgress?: (text: string) => void; signal?: AbortSignal }): Promise<AIResponse> {
    const accessToken = await cloudSync.accessToken();
    const provider = getActiveProvider();
    const providerKey = isSubscriptionProvider(provider) ? undefined : await getProviderKey(provider);
    const response = await fetch(apiUrl('/api/ai/complete'), {
      signal: options?.signal, method: 'POST', headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
      body: JSON.stringify({ provider, providerKey, messages, context, global: options?.global, permissions: { web: options?.web }, features: AI_FEATURES, purpose: options?.purpose, model: options?.model, thinking: options?.thinking, effort: options?.effort, stream: isSubscriptionProvider(provider) && Boolean(options?.onProgress) }),
    });
    if (response.ok && response.headers.get('content-type')?.includes('text/event-stream')) return readProgressStream(response, options?.onProgress);
    const result = await response.json().catch(() => ({ error: 'The AI server returned an invalid response.' }));
    if (!response.ok) {
      const message = typeof result.error === 'string' ? t(result.error) : t('La solicitud de IA ha fallado.');
      if (provider === 'gemini' && (response.status === 429 || /"code"\s*:\s*429|current quota|RESOURCE_EXHAUSTED/i.test(message))) throw new AIQuotaError(message);
      if (response.status === 503 && result.code === 'MODEL_BUSY') throw new AIUnavailableError(message);
      if (result.code === 'CLAUDE_UNAVAILABLE') throw new Error(message);
      if (response.status === 503) throw new AIConfigurationError(message);
      throw new Error(message);
    }
    return result as AIResponse;
  }
}

export async function getGeminiModels(): Promise<GeminiModelOption[]> {
  const providerKey = await getProviderKey('gemini');
  const accessToken = await cloudSync.accessToken();
  const response = await fetch(apiUrl('/api/ai/models'), {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
    body: JSON.stringify({ provider: 'gemini', providerKey }),
  });
  if (!response.ok) throw new Error('Could not load Gemini models.');
  const result = await response.json();
  return Array.isArray(result.models) ? result.models.filter((item: GeminiModelOption) => typeof item.id === 'string' && (item.profile === 'fast' || item.profile === 'reasoning')) : [];
}

export async function getCodexModels(provider: SubscriptionProvider = 'codex'): Promise<CodexModelOption[]> {
  const accessToken = await cloudSync.accessToken();
  const response = await fetch(apiUrl(`/api/ai/${provider}/models`), { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} });
  if (!response.ok) throw new Error('Could not load subscription models.');
  const result = await response.json();
  return Array.isArray(result.models) ? result.models.filter((item: CodexModelOption) => typeof item.id === 'string') : [];
}

export async function getProviderStatus(check?: ProviderId): Promise<ProviderStatus | null> {
  try {
    const subscription = check && isSubscriptionProvider(check) ? check : undefined;
    const accessToken = subscription ? await cloudSync.accessToken() : undefined;
    const response = await fetch(apiUrl(subscription ? `/api/ai/status?${subscription}=1` : '/api/ai/status'), { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} });
    if (!response.ok) return null;
    const result = await response.json();
    return { ...result.providers, codexInstalled: result.codexInstalled, claudeInstalled: result.claudeInstalled, claudeProblem: result.claudeProblem, claudeCanPair: result.claudeCanPair, models: result.models } as ProviderStatus;
  } catch { return null; }
}

/** A one-time code that connects another of the owner's computers. */
export async function getClaudePairingCode(): Promise<{ code: string; minutes: number }> {
  const accessToken = await cloudSync.accessToken();
  const response = await fetch(apiUrl('/api/ai/claude/pair'), { method: 'POST', headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || typeof result.code !== 'string') throw new Error(t('No se ha podido crear el código. Vuelve a intentarlo.'));
  return result;
}

export async function beginCodexLogin(): Promise<CodexLoginState> {
  const accessToken = await cloudSync.accessToken();
  const response = await fetch(apiUrl('/api/ai/codex/login'), { method: 'POST', headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Could not start sign-in.');
  return result as CodexLoginState;
}

export async function getCodexLoginStatus(): Promise<CodexLoginState> {
  const accessToken = await cloudSync.accessToken();
  const response = await fetch(apiUrl('/api/ai/codex/login'), { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} });
  if (!response.ok) throw new Error('Could not check sign-in.');
  return response.json() as Promise<CodexLoginState>;
}

export function getActiveProvider(): ProviderId {
  const saved = localStorage.getItem('notehub-ai-provider');
  return saved === 'openai' || saved === 'anthropic' || saved === 'gemini' || saved === 'codex' || saved === 'claude' ? saved : 'codex';
}

export function setActiveProvider(provider: ProviderId) { localStorage.setItem('notehub-ai-provider', provider); }
export const aiProvider: AIProvider = new ServerAIProvider();
