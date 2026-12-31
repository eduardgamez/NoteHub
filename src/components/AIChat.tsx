import { locale, t } from '../i18n';
import { watchChatScroll } from '../lib/chatScroll';
import { deletionPreview } from '../ai/deletionProposal';
import { useChatRuns, chatRunSignal, startChatRun, stopChatRun, chatProgress, setChatRunError, finishChatRun, type ChatRunError } from '../ai/chatRuns';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Check, CheckCheck, ChevronDown, CircleCheck, Clock3, FileText, Lightbulb, Paperclip, Pencil, Plus, RotateCcw, Settings, Square, Trash2, X } from 'lucide-react';
import { AIMark } from './AIMark';
import { textDiff } from '../lib/textDiff';
import { useChatMessageMenu } from './ChatMessageMenu';
import { AIConfigurationError, AIQuotaError, AIUnavailableError, aiProvider, getActiveProvider, getCodexModels, getGeminiModels, getProviderStatus, isSubscriptionProvider } from '../ai/provider';
import { ATTACHMENT_ACCEPT, MAX_ATTACHMENT_BYTES, attachmentContext, attachmentSize, prepareAttachment } from '../ai/attachments';
import { hasProviderKey } from '../ai/keyVault';
import { readWorkspaceBlocks, readWorkspaceFiles, readWorkspaceSection, renderWorkspaceBlockVisual, renderWorkspaceInk, workspaceFileMap } from '../ai/retrieval';
import { readDocumentLayout } from '../lib/documentInk';
import { isPhone, useTouch } from '../lib/responsive';
import { keyboardIsUp, restoreKeyboard } from '../native/keyboard';
import { useWorkspace } from '../store/useWorkspace';
import type { AIContextItem, AIMessage, AIResponse, CodexModelOption, GeminiModelOption } from '../ai/provider';
import type { ChatAttachment, ChatMessageRecord, PendingProposal, ProfileUpdate, WorkspaceStateData } from '../types';
import { getAIPermissions } from '../ai/permissions';
import { currentTimeContext } from '../ai/currentTime';
import { updatedEvent, updatedTask } from '../ai/calendarUpdate';
import { noteSearchContext } from '../ai/noteSearchContext';
import { chatWindow, needsSummary, summarizeChat } from '../ai/chatContext';
import { validBlockContent } from '../ai/blockContent';
import { getInkTranscript } from '../ai/inkTranscript';
import { isUserLine, needsDailyReview } from '../ai/memoryReview';
import { askCleanup, withWeeksQuestion } from '../ai/askPending';
import { assistantContext, validSettings, weeksAhead, withSuggestion } from '../ai/assistantSettings';
import { GymProposalError, isGymKind, prepareGymProposal, queryGym } from '../ai/gymAccess';
import { useGymDraft } from '../gym/draft';
import { gymIsOn, useGymOn } from '../gym/section';
import { eventTime, repeatingContext, repeatingEvents } from '../ai/standingRequests';
import { settingSuggestions } from '../ai/memorySettings';
import { REMOVED_LINE, mayRetryReview, runMemoryReview, userLineProposal } from '../ai/runMemoryReview';
import { profileDetails, profileSummary, validProfileUpdates } from '../ai/personalProfile';

interface AIChatProps { global?: boolean; compact?: boolean }
const AIMessageContent = lazy(() => import('./AIMessageContent').then((module) => ({ default: module.AIMessageContent })));

function formatModelLabel(providerName: string, modelName: string) {
  if (/^gemini(?:[\s-]|$)/i.test(modelName)) {
    const name = modelName.replace(/^(?:gemini[\s-]+)+/i, '').replaceAll('-', ' ');
    return `Gemini ${name.replace(/\b[a-z]/g, (letter) => letter.toUpperCase())}`.trim();
  }
  if (/^(?:OpenAI|Anthropic)\s/i.test(modelName)) return modelName;
  return modelName.toLowerCase().startsWith(providerName.toLowerCase()) ? modelName : `${providerName} ${modelName}`.trim();
}

function effortLabel(effort: string) {
  return ({ minimal: t('Mínimo'), low: t('Bajo'), medium: t('Medio'), high: t('Alto'), xhigh: t('Muy alto'), max: t('Máximo'), ultra: t('Ultra') } as Record<string, string>)[effort] ?? effort;
}

const chatTitle = (title: string) => title === 'New chat' ? t('Chat nuevo') : title;

/** A change to the person's memory: only what changes and a little around it, with the changed words marked. */
function MemoryChange({ before, after }: { before: string; after: string }) {
  const diff = useMemo(() => textDiff(before, after), [before, after]);
  return <>{(['before', 'after'] as const).map((side) => <span className="diff-row memory" key={side}><small>{side === 'before' ? t('Antes') : t('Después')}</small>{diff[side].map((part, index) => part.changed ? <mark key={index}>{part.text}</mark> : part.text)}</span>)}</>;
}

function newChatMessage(role: ChatMessageRecord['role'], content: string, sources?: ChatMessageRecord['sources']): ChatMessageRecord {
  return { id: crypto.randomUUID(), role, content, sources, createdAt: Date.now() };
}

function cachedTranscripts(data: WorkspaceStateData, visuals: AIContextItem[]): AIContextItem[] {
  const transcripts: AIContextItem[] = [];
  for (const visual of visuals) {
    const regionId = visual.id.endsWith(':visual') ? `${visual.id.slice(0, -7)}:ink` : visual.id;
    const sourceNote = Object.values(data.notes).find((item) => regionId.startsWith(`${item.id}:`));
    if (!sourceNote) continue;
    const transcript = getInkTranscript(sourceNote, regionId);
    if (transcript) transcripts.push({ id: regionId, type: 'handwriting-transcript', content: transcript });
  }
  return transcripts;
}

const CALENDAR_TARGET_KINDS = ['calendar.update', 'calendar.delete', 'task.update', 'task.delete'];
const CHANGED_TARGET_MESSAGE = t('Este elemento cambió desde que la IA lo consultó. Revisa sus datos actuales antes de aprobar.');

const withoutGym = <T extends Pick<WorkspaceStateData, 'projects' | 'folders' | 'notes'>>(data: T): T => ({ ...data, projects: data.projects.filter((project) => project.id !== 'gym'), folders: data.folders.filter((folder) => folder.projectId !== 'gym'), notes: Object.fromEntries(Object.entries(data.notes).filter(([, note]) => note.projectId !== 'gym')) });

export function AIChat({ global = false, compact = false }: AIChatProps) {
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const typingRef = useRef(false);
  const [attachments, setAttachments] = useState<Record<string, ChatAttachment[]>>({});
  const [preparing, setPreparing] = useState(false);
  const [attachmentError, setAttachmentError] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const contextHelpRef = useRef<HTMLButtonElement>(null);
  const runs = useChatRuns((state) => state.runs);
  const [historyOpen, setHistoryOpen] = useState(false);
  // The message being edited, and what was being written before, which comes back on cancelling.
  const [editing, setEditing] = useState<{ id: string; draft: string } | null>(null);
  const touch = useTouch();
  const [contextTipOpen, setContextTipOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelOptions, setModelOptions] = useState<GeminiModelOption[]>([]);
  const [codexModels, setCodexModels] = useState<CodexModelOption[]>([]);
  const [selectedModel, setSelectedModel] = useState('');
  const [selectedCodexModel, setSelectedCodexModel] = useState(() => { const provider = getActiveProvider(); return localStorage.getItem(`notehub-${provider}-model`) ?? (provider === 'claude' ? 'sonnet' : 'gpt-6-sol'); });
  const [selectedCodexEffort, setSelectedCodexEffort] = useState('');
  const [extendedReasoning, setExtendedReasoning] = useState(() => localStorage.getItem('notehub-gemini-extended-reasoning') === 'true');
  const [providerConnected, setProviderConnected] = useState<boolean | null>(null);
  const [computerOffline, setComputerOffline] = useState(false);
  const [modelName, setModelName] = useState('');
  const state = useWorkspace();
  const note = state.notes[state.activeNoteId] ?? Object.values(state.notes)[0];
  const project = state.projects.find((item) => item.id === state.activeProjectId) ?? state.projects.find((item) => item.id === note?.projectId);
  const scope = global ? 'global' : `project:${project?.id ?? 'unknown'}`;
  const sessions = Object.values(state.chatSessions).filter((item) => item.scope === scope).sort((a, b) => b.updatedAt - a.updatedAt);
  const threadId = state.chatSessions[state.activeChatIds[scope]]?.scope === scope ? state.activeChatIds[scope] : '';
  useEffect(() => {
    setHistoryOpen(false);
    setModelMenuOpen(false);
    setEditing(null);
    if (inputRef.current) { inputRef.current.value = ''; inputRef.current.style.height = ''; }
  }, [scope, threadId]);
  const draftKey = editing ? `edit:${editing.id}` : `${scope}:${threadId}`;
  const draftAttachments = attachments[draftKey] ?? [];
  const session = state.chatSessions[threadId];
  const messages = state.chatThreads[threadId] ?? [];
  const lastAnswerIndex = messages.reduce((last, message, index) => message.role === 'assistant' ? index : last, -1);
  // Once answered, a run may still be summarizing the chat or reviewing the memory.
  const answered = messages.length > 0 && lastAnswerIndex === messages.length - 1;
  const unansweredCount = messages.length - lastAnswerIndex - 1;
  const gymOn = useGymOn();
  const pending = state.pendingProposals.filter((proposal) => proposal.threadId === threadId && proposal.status === 'pending' && (gymOn || !isGymKind(proposal.kind)));
  const run = runs[threadId];
  const thinking = run?.running ?? false;
  const error = run?.error;
  const thought = run?.progress.at(-1);
  const setError = (value: ChatRunError | null) => setChatRunError(value?.threadId ?? threadId, value ?? undefined);
  const providerId = getActiveProvider();
  const subscription = isSubscriptionProvider(providerId);
  const providerName = { openai: 'OpenAI', anthropic: 'Anthropic', gemini: 'Gemini', codex: 'Codex', claude: 'Claude' }[providerId];
  const currentModelLabel = subscription ? codexModels.find((item) => item.id === selectedCodexModel)?.label ?? modelName : formatModelLabel(providerName, providerId === 'gemini' ? selectedModel || modelName : modelName);
  const codexModel = codexModels.find((item) => item.id === selectedCodexModel);
  const codexEfforts = codexModel?.supportedReasoningEfforts ?? [];
  const codexEffort = codexEfforts.some((item) => item.reasoningEffort === selectedCodexEffort) ? selectedCodexEffort : selectedCodexModel === 'gpt-6-sol' && (!codexModel || codexEfforts.some((item) => item.reasoningEffort === 'low')) ? 'low' : codexModel?.defaultReasoningEffort || codexEfforts[0]?.reasoningEffort || '';
  const codexEffortText = codexEffort ? effortLabel(codexEffort) : '';

  async function attachFiles(files: File[]) {
    if (!files.length || preparing) return;
    const key = draftKey;
    const existing = attachments[key] ?? [];
    if (existing.length + files.length > 6) { setAttachmentError(t('Puedes adjuntar hasta 6 archivos por mensaje.')); return; }
    setPreparing(true); setAttachmentError('');
    const ready = [...existing];
    const errors: string[] = [];
    for (const file of files) {
      try {
        const attachment = await prepareAttachment(file);
        if (attachmentSize([...ready, attachment]) > MAX_ATTACHMENT_BYTES) throw new Error(t('Los adjuntos preparados superan 8 MB. Envía menos archivos por mensaje.'));
        ready.push(attachment);
      } catch (error) { errors.push(error instanceof Error ? error.message : t`No se pudo leer ${file.name}.`); }
    }
    setAttachments((current) => ({ ...current, [key]: ready }));
    setAttachmentError(errors.join(' ')); setPreparing(false);
  }

  // The file picker may take the keyboard down: it comes back if it was up, whether a file was chosen or not.
  function resumeTyping() {
    if (typingRef.current && inputRef.current) restoreKeyboard(inputRef.current);
    typingRef.current = false;
  }

  // React has no cancel event for file fields.
  useEffect(() => {
    const picker = attachmentInputRef.current;
    picker?.addEventListener('cancel', resumeTyping);
    return () => picker?.removeEventListener('cancel', resumeTyping);
  }, []);

  function resizeComposer() {
    const textarea = inputRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    const style = getComputedStyle(textarea);
    const maxHeight = parseFloat(style.lineHeight) * 3 + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    textarea.style.height = `${Math.min(textarea.scrollHeight, maxHeight)}px`;
    textarea.style.overflowY = textarea.scrollHeight > maxHeight + 1 ? 'auto' : 'hidden';
  }

  useEffect(() => {
    let current = true;
    const check = () => void Promise.all([subscription ? Promise.resolve(false) : hasProviderKey(providerId), getProviderStatus(providerId)]).then(([local, server]) => {
      if (!current) return;
      const connected = local || Boolean(server?.[providerId]);
      setProviderConnected(connected);
      setComputerOffline(Boolean(server?.claudeProblem));
      setModelName(server?.models?.[providerId] ?? { openai: 'gpt-5-mini', anthropic: 'Claude Sonnet', gemini: 'Gemini Flash', codex: 'Codex', claude: 'Claude' }[providerId]);
      // The computer can wake up, or the server restart, while the chat is open.
      if (!connected && providerId === 'claude') timer = setTimeout(check, 5000);
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    check();
    return () => { current = false; clearTimeout(timer); };
  }, [providerId, subscription]);

  useEffect(() => {
    if (!isSubscriptionProvider(providerId)) return;
    let current = true;
    void getCodexModels(providerId).then((options) => {
      if (!current) return;
      const visibleModels = options.filter((option) => {
        const tier = option.id.match(/^gpt-5\.6-(sol|luna)$/)?.[1];
        return !tier || !options.some((candidate) => candidate.id === `gpt-6-${tier}`);
      });
      setCodexModels(visibleModels);
      const saved = localStorage.getItem(`notehub-${providerId}-model`);
      const selected = visibleModels.find((option) => option.id === saved) ?? visibleModels.find((option) => option.id === 'gpt-6-sol') ?? visibleModels.find((option) => option.default) ?? visibleModels[0];
      setSelectedCodexModel(selected?.id ?? '');
      setSelectedCodexEffort(selected ? localStorage.getItem(`notehub-${providerId}-effort:${selected.id}`) ?? '' : '');
    }).catch(() => { if (current) setCodexModels([]); });
    return () => { current = false; };
  }, [providerId]);

  useEffect(() => {
    if (providerId !== 'gemini') return;
    let current = true;
    void getGeminiModels().then((options) => {
      if (!current) return;
      setModelOptions(options);
      const saved = localStorage.getItem('notehub-gemini-model');
      setSelectedModel(options.find((option) => option.id === saved)?.id ?? options.find((option) => option.profile === 'fast')?.id ?? options[0]?.id ?? '');
    }).catch(() => { if (current) setModelOptions([]); });
    return () => { current = false; };
  }, [providerId]);

  useEffect(() => {
    if (!historyOpen && !modelMenuOpen) return;
    const close = (event: PointerEvent) => { if (event.target instanceof Node && !toolbarRef.current?.contains(event.target)) { setHistoryOpen(false); setModelMenuOpen(false); } };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [historyOpen, modelMenuOpen]);

  useEffect(() => {
    if (!contextTipOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && contextHelpRef.current?.contains(event.target)) return;
      setContextTipOpen(false);
      contextHelpRef.current?.blur();
    };
    document.addEventListener('pointerdown', closeOutside, true);
    return () => document.removeEventListener('pointerdown', closeOutside, true);
  }, [contextTipOpen]);

  useLayoutEffect(() => {
    const thread = threadRef.current;
    if (thread) return watchChatScroll(thread);
  }, [scope, threadId]);

  const allData = useMemo<WorkspaceStateData>(() => ({
    version: state.version, projects: state.projects, folders: state.folders, notes: state.notes, activeNoteId: state.activeNoteId,
    calendarEvents: state.calendarEvents, tasks: state.tasks, reminderTemplates: state.reminderTemplates, exercises: state.exercises,
    routines: state.routines, workouts: state.workouts, chatThreads: state.chatThreads, chatSessions: state.chatSessions, activeChatIds: state.activeChatIds, pendingProposals: state.pendingProposals, personalProfile: state.personalProfile,
  }), [state.version, state.projects, state.folders, state.notes, state.activeNoteId, state.calendarEvents, state.tasks, state.reminderTemplates, state.exercises, state.routines, state.workouts, state.chatThreads, state.chatSessions, state.activeChatIds, state.pendingProposals, state.personalProfile]);
  const data = useMemo(() => gymOn ? allData : withoutGym(allData), [gymOn, allData]);

  async function send(prefill?: string, retry = false) {
    let sendingMessages = useWorkspace.getState().chatThreads[threadId] ?? [];
    const content = (prefill ?? inputRef.current?.value ?? '').trim() || (!retry && draftAttachments.length ? t('Lee los archivos adjuntos.') : '');
    if (preparing) return;
    const greetingOnly = /^(?:hola+|hello|hi|hey|buenas|buenos d[ií]as|buenas tardes|buenas noches)[!¡?.\s]*$/i.test(content) && !state.aiTextSelection && !draftAttachments.length && !(retry && sendingMessages.at(-1)?.attachments?.length);
    if (!content || (threadId && useChatRuns.getState().runs[threadId]?.running)) return;
    if (editing && !retry) {
      // The conversation starts again from the edited message: what came after it goes, with the proposals still waiting.
      const index = sendingMessages.findIndex((message) => message.id === editing.id);
      if (index >= 0) {
        const since = sendingMessages[index].createdAt;
        state.removeChatMessages(threadId, sendingMessages.slice(index).map((message) => message.id));
        useWorkspace.getState().pendingProposals.filter((proposal) => proposal.threadId === threadId && proposal.status === 'pending' && proposal.createdAt >= since).forEach((proposal) => state.resolveProposal(proposal.id, 'rejected'));
        sendingMessages = sendingMessages.slice(0, index);
      }
      setEditing(null);
    }
    const reuseLastMessage = retry && sendingMessages.at(-1)?.role === 'user' && sendingMessages.at(-1)?.content === content;
    if (!retry && inputRef.current) { inputRef.current.value = ''; resizeComposer(); }
    const sendingThreadId = threadId || state.createChatSession(scope);
    const profileAtSend = useWorkspace.getState().personalProfile;
    const priorProfileReadAt = useWorkspace.getState().chatSessions[sendingThreadId]?.profileReadAt;
    const profileChanged = priorProfileReadAt !== undefined && priorProfileReadAt !== profileAtSend.updatedAt;
    const personalSummary = profileChanged ? profileSummary(profileAtSend) : state.readProfileForChat(sendingThreadId);
    if (modelName) state.setChatSessionModel(sendingThreadId, currentModelLabel);
    setError(null);
    const userMessage = reuseLastMessage ? sendingMessages.at(-1)! : { ...newChatMessage('user', content), ...(draftAttachments.length ? { attachments: draftAttachments } : {}) };
    if (!retry) setAttachments((current) => ({ ...current, [draftKey]: [] }));
    if (!reuseLastMessage) state.appendChatMessage(sendingThreadId, userMessage);
    if (!startChatRun(sendingThreadId)) return;
    const progress = (message: string) => chatProgress(sendingThreadId, message);
    const signal = chatRunSignal(sendingThreadId);
    try {
      const allMessages = reuseLastMessage ? sendingMessages : [...sendingMessages, userMessage];
      const { messages: conversation, context: olderConversation } = chatWindow(allMessages, useWorkspace.getState().chatSessions[sendingThreadId]);
      const gymOff = !gymIsOn();
      const permissions = { ...getAIPermissions(), ...(gymOff ? { inspectGym: false } : {}) };
      const access = global ? { permissions } : { projectId: project?.id, currentNoteId: note?.id, selectedBlockIds: state.selectedIds, permissions };
      const context: AIContextItem[] = [
        currentTimeContext(new Date()),
        ...olderConversation,
        ...attachmentContext(allMessages),
        // The complete profile already contains the summary, so only one of them is sent.
        ...(greetingOnly ? [{ id: 'personal-profile-summary', type: 'personal-profile-summary', content: personalSummary || '(empty profile)' }] : [{ id: 'personal-profile', type: 'personal-profile', content: profileDetails(profileAtSend) }]),
        ...(!greetingOnly && permissions.inspectCalendar ? [assistantContext(profileAtSend.assistant, new Date())] : []),
        ...(gymOff ? [{ id: 'gym-off', type: 'tool-status', content: 'The user has turned off the gym section of the app. Do not offer it, mention it, request it or propose gym changes. Answer questions about training like any other topic, without workspace gym data. Only if the user asks for that data or section, say that it is kept and can be turned on again in Settings.' }] : []),
        ...(!greetingOnly ? [workspaceFileMap(data, access), ...(!global && note ? [{ id: note.id, type: 'current-file', content: `Open file: ${note.title}; project: ${project?.title ?? note.projectId}` }] : [])] : []),
      ];
      const page = document.querySelector<HTMLElement>('.document-page');
      const textSelection = !global && note && state.aiTextSelection?.noteId === note.id ? state.aiTextSelection : null;
      const selectedBlockIds = !global && note ? note.blocks.filter((block) => state.selectedIds.includes(block.id) || textSelection?.blockIds.includes(block.id)).map((block) => `${note.id}:${block.id}`) : [];
      if (textSelection) context.push({ id: 'selected-text', type: 'selected-text', content: `Exact selected text from file ${note.id}, blocks ${textSelection.blockIds.join(', ')}:\n${textSelection.text}` });
      if (!greetingOnly && selectedBlockIds.length) {
        const selectedAccess = { ...access, permissions: { ...permissions, readCurrentFile: true } };
        const selectedBlocks = readWorkspaceBlocks(data, selectedBlockIds, selectedAccess);
        const selectedVisuals = (await Promise.all(selectedBlockIds.map((id) => renderWorkspaceBlockVisual(data, id, selectedAccess, page ? readDocumentLayout(page) : undefined)))).filter((item): item is NonNullable<typeof item> => item !== null);
        context.push({ id: 'selected-blocks', type: 'selection', content: selectedBlockIds.join(', ') }, ...selectedBlocks, ...selectedVisuals, ...cachedTranscripts(data, selectedVisuals));
      }
      const history: AIMessage[] = conversation.map(({ role, content: messageContent }) => ({ role, content: messageContent }));
      const readIds = new Set<string>();
      const attemptedFileReads = new Set<string>();
      const readBlockIds = new Set<string>();
      const readInkIds = new Set<string>();
      const searchedNotes = new Set<string>();
      const openedAttachments = new Set<string>();
      const foundBlockIds = new Set<string>();
      const readWorkspaceSections = new Set<string>(greetingOnly ? [] : ['profile']);
      const askedGymQueries = new Set<string>();
      const readWorkoutIds = new Set<string>();
      let readRecoveryAttempts = 0;
      const sourceLinks = new Map<string, { title: string; url: string }>();
      const profileUpdates: ProfileUpdate[] = [];
      // Claude and Gemini ask for web search when they need it; offering it from the start makes Claude search instead of reading the workspace.
      const searchOnRequest = providerId === 'gemini' || providerId === 'claude';
      let webEnabled = !searchOnRequest && !greetingOnly;
      if (providerId === 'claude' && !greetingOnly) context.push({ id: 'web-search-status', type: 'tool-status', content: 'Web search is off in this step. Only if the request needs current public information, return "searchWeb":true with an empty text and the next step will enable it.' });
      const prepareGym = (proposals: AIResponse['proposals']) => proposals?.map((proposal) => {
        if (!isGymKind(proposal.kind)) return proposal;
        if (!permissions.inspectGym) throw new GymProposalError('Gym access is disabled in Settings.');
        if (!readWorkspaceSections.has('gym')) throw new GymProposalError('Read the gym section first with readWorkspace:["gym"].');
        return prepareGymProposal(useWorkspace.getState(), proposal, { active: useGymDraft.getState().workout, readWorkoutIds });
      });
      let response: AIResponse | undefined;
      for (let round = 0; round < 6; round++) {
        signal?.throwIfAborted();
        response = await aiProvider.complete(history, context, { global, web: webEnabled, model: providerId === 'gemini' ? selectedModel || undefined : subscription ? selectedCodexModel || undefined : undefined, thinking: providerId === 'gemini' ? extendedReasoning ? 'extended' : 'standard' : undefined, effort: subscription ? codexEffort || undefined : undefined, onProgress: progress, signal });
        signal?.throwIfAborted();
        if (response.progress?.trim()) progress(response.progress);
        profileUpdates.splice(0, profileUpdates.length, ...validProfileUpdates(response.profileUpdates));
        response.sources?.forEach((source) => { if (/^https?:\/\//.test(source.url)) sourceLinks.set(source.url, source); });
        const searchRequested = searchOnRequest && !greetingOnly && !webEnabled && response.searchWeb === true;
        if (searchRequested) webEnabled = true;
        const noteForRegion = (id: string) => Object.values(data.notes).find((item) => id.startsWith(`${item.id}:`))?.id;
        const requiresOutline = [...(response.readBlocks ?? []), ...(response.readInk ?? [])].filter((id) => !foundBlockIds.has(id)).map(noteForRegion).filter((id): id is string => typeof id === 'string' && !readIds.has(id));
        const requestedFiles = [...new Set([...(response.readFiles ?? []), ...requiresOutline])].filter((id) => !attemptedFileReads.has(id) && Boolean(data.notes[id]));
        const selectedRegions = new Set(selectedBlockIds.flatMap((id) => [id, `${id}:ink`]));
        const mayReadRegion = (id: string) => { const noteId = noteForRegion(id); return selectedRegions.has(id) || foundBlockIds.has(id) || Boolean(noteId && readIds.has(noteId)); };
        const requestedBlocks = (response.readBlocks ?? []).filter((id) => !readBlockIds.has(id) && mayReadRegion(id));
        const requestedInk = (response.readInk ?? []).filter((id) => !readInkIds.has(id) && mayReadRegion(id));
        const requestedSections = (response.readWorkspace ?? []).filter((section) => !readWorkspaceSections.has(section));
        const attachmentIds = (response.readAttachments ?? []).filter((id) => !openedAttachments.has(id) && context.some((item) => item.id === id && item.type === 'attachment-closed'));
        const noteQueries = (response.searchNotes ?? []).filter((query) => !searchedNotes.has(query));
        const gymQueries = (response.gymQueries ?? []).filter((query) => !askedGymQueries.has(JSON.stringify(query)));
        if (gymQueries.length && !readWorkspaceSections.has('gym') && !requestedSections.includes('gym')) requestedSections.push('gym');
        if (!requestedFiles.length && !requestedBlocks.length && !requestedInk.length && !requestedSections.length && !gymQueries.length && !noteQueries.length && !attachmentIds.length && !searchRequested) {
          if ((response.readFiles?.length || response.readBlocks?.length || response.readInk?.length || response.readWorkspace?.length || response.gymQueries?.length || response.searchNotes?.length || response.readAttachments?.length) && !response.text?.trim()) {
            if (++readRecoveryAttempts > 2 || round === 5) throw new Error(t('La IA está repitiendo solicitudes de lectura. No ha completado la revisión; vuelve a intentarlo.'));
            context.push({ id: `read-status-${round}`, type: 'tool-status', content: `No new content was read by this request. Sections already supplied: ${[...readWorkspaceSections].join(', ')}. File outlines already supplied: ${[...readIds].join(', ')}. Block contents already supplied: ${[...readBlockIds].join(', ')}. Gym queries already answered: ${askedGymQueries.size}. Note searches already done: ${[...searchedNotes].join(', ')}. Inspect the context already provided instead of requesting it again. Any requested ID absent from the supplied accessible file map is unavailable; do not invent it. Now answer the user using the available evidence, noting any missing information, or request different accessible content if genuinely needed. Do not claim a complete review of unread content.` });
            continue;
          }
          try { response.proposals = prepareGym(response.proposals); }
          catch (problem) {
            if (!(problem instanceof GymProposalError)) throw problem;
            if (round === 5) throw new Error(t('La IA no ha podido preparar bien el cambio del gimnasio. Vuelve a intentarlo.'), { cause: problem });
            context.push({ id: `gym-proposal-${round}`, type: 'tool-status', content: `Your gym proposals were not accepted: ${problem.message} Nothing has been shown to the user. Correct this and return the full answer again with all its proposals, or ask the user for what is missing.` });
            continue;
          }
          break;
        }
        if (round === 5) throw new Error(t('La IA necesita leer demasiadas partes para terminar. Prueba con una pregunta más concreta.'));
        const files = readWorkspaceFiles(data, requestedFiles, access);
        const workspaceSections = requestedSections.flatMap((section) => section === 'profile'
          ? [{ id: 'personal-profile', type: 'personal-profile', content: profileDetails(useWorkspace.getState().personalProfile) }]
          : readWorkspaceSection(section === 'gym' ? useWorkspace.getState() : data, section, content, { ...access, activeWorkout: useGymDraft.getState().workout }));
        if (requestedSections.includes('calendar') && permissions.inspectCalendar) workspaceSections.push(...repeatingContext(data.calendarEvents, new Date(), weeksAhead(useWorkspace.getState().personalProfile.assistant)));
        if (gymQueries.length) {
          const answers = permissions.inspectGym ? queryGym(useWorkspace.getState(), gymQueries) : { items: [{ id: 'gym', type: 'tool-status', content: 'Gym access is disabled in Settings.' }], workoutIds: [] };
          workspaceSections.push(...answers.items);
          gymQueries.forEach((query) => askedGymQueries.add(JSON.stringify(query)));
          answers.workoutIds.forEach((id) => readWorkoutIds.add(id));
        }
        const linkedInkBlocks = requestedInk.map((id) => id.endsWith(':ink') ? id.slice(0, -4) : '').filter((id) => Object.values(data.notes).some((item) => item.blocks.some((block) => `${item.id}:${block.id}` === id)));
        const contentBlockIds = [...new Set([...requestedBlocks, ...linkedInkBlocks])];
        const blocks = readWorkspaceBlocks(data, contentBlockIds, access);
        const blockVisuals = (await Promise.all(contentBlockIds.map((id) => renderWorkspaceBlockVisual(data, id, access, note?.blocks.some((block) => `${note.id}:${block.id}` === id) && page ? readDocumentLayout(page) : undefined)))).filter((item): item is NonNullable<typeof item> => item !== null);
        const ink = requestedInk.map((id) => renderWorkspaceInk(data, id, access)).filter((item): item is NonNullable<typeof item> => item !== null);
        if (!files.length && !workspaceSections.length && !blocks.length && !blockVisuals.length && !ink.length && !noteQueries.length && !attachmentIds.length && !searchRequested) context.push({ id: `unavailable-read-${round}`, type: 'tool-status', content: 'The requested content is unavailable or access is disabled. Explain that limitation; use accessible context or request a different accessible section. Do not repeat this request or claim to have read it.' });
        const transcripts = cachedTranscripts(data, [...blockVisuals, ...ink.filter((item) => !linkedInkBlocks.includes(item.id.slice(0, -4)))]);
        requestedFiles.forEach((id) => attemptedFileReads.add(id));
        files.forEach((item) => readIds.add(item.id));
        blocks.forEach((item) => readBlockIds.add(item.id));
        requestedInk.forEach((id) => readInkIds.add(id));
        requestedSections.forEach((section) => readWorkspaceSections.add(section));
        if (attachmentIds.length) {
          attachmentIds.forEach((id) => openedAttachments.add(id));
          context.push(...attachmentContext(allMessages.map((message) => ({ ...message, attachments: message.attachments?.filter((item) => attachmentIds.includes(item.id)) })), openedAttachments));
        }
        if (noteQueries.length) {
          const { item, blockIds } = noteSearchContext(data, noteQueries, access);
          noteQueries.forEach((query) => searchedNotes.add(query));
          blockIds.forEach((id) => foundBlockIds.add(id));
          context.push(item);
        }
        // Calendar and tasks overlap: the same entry is sent once.
        const supplied = new Set(context.map((item) => `${item.type}:${item.id}`));
        context.push(...files, ...workspaceSections.filter((item) => { if (item.type !== 'calendar-event' && item.type !== 'task') return true; const key = `${item.type}:${item.id}`; if (supplied.has(key)) return false; supplied.add(key); return true; }), ...blocks, ...blockVisuals, ...ink, ...transcripts);
        if (searchRequested) context.push({ id: 'web-search-ready', type: 'tool-status', content: 'Web search is now available. Use it if current public information is needed.' });
      }
      if (!response) throw new Error(t('La IA no ha podido responder.'));
      const invalidDeletion = response.proposals?.some((proposal) => {
        if (!CALENDAR_TARGET_KINDS.includes(proposal.kind)) return false;
        const event = proposal.kind.startsWith('calendar.');
        const id = event ? proposal.payload.eventId : proposal.payload.taskId;
        return typeof id !== 'string' || !context.some((item) => item.id === id && item.type === (event ? 'calendar-event' : 'task'));
      });
      if (invalidDeletion) throw new Error(t('La IA debe consultar el evento o recordatorio exacto antes de proponer cambiarlo o eliminarlo.'));
      const uninspectedFileChange = response.proposals?.some((proposal) => {
        if (proposal.kind !== 'file.update' && proposal.kind !== 'file.block.create' && proposal.kind !== 'file.block.delete') return false;
        const noteId = proposal.payload.noteId;
        if (typeof noteId !== 'string' || !data.notes[noteId]) return true;
        if (proposal.kind === 'file.block.create') return !readIds.has(noteId) && !selectedBlockIds.some((id) => id.startsWith(`${noteId}:`));
        const blockId = proposal.payload.blockId;
        return typeof blockId !== 'string' || !data.notes[noteId].blocks.some((block) => block.id === blockId && (proposal.kind !== 'file.block.delete' || !block.isTitle)) || !readBlockIds.has(`${noteId}:${blockId}`) && !selectedBlockIds.includes(`${noteId}:${blockId}`);
      });
      if (uninspectedFileChange) throw new Error(t('La IA debe leer la nota antes de proponer un cambio. Vuelve a intentarlo.'));
      const invalidNewFile = response.proposals?.some((proposal) => {
        if (proposal.kind !== 'file.create') return false;
        const { projectId, folderId, title, content: fileContent } = proposal.payload;
        return typeof projectId !== 'string' || projectId === 'gym' || !data.projects.some((item) => item.id === projectId) || typeof title !== 'string' || !title.trim() || typeof fileContent !== 'string' || (folderId !== undefined && !data.folders.some((item) => item.id === folderId && item.projectId === projectId));
      });
      if (invalidNewFile) throw new Error(t('La IA no ha encontrado un proyecto o carpeta válidos para la nota nueva. Vuelve a intentarlo.'));
      const invalidProfileChange = response.proposals?.some((proposal) => proposal.kind === 'profile.update' && (typeof proposal.payload.value !== 'string' || !isUserLine(useWorkspace.getState().personalProfile, proposal.payload.field, proposal.payload.line)));
      if (invalidProfileChange) throw new Error(t('La IA no ha encontrado el texto exacto de tu memoria que quería cambiar. Vuelve a intentarlo.'));
      const invalidChange = response.proposals?.some(({ kind, payload }) => {
        const readable = (value: unknown) => typeof value === 'string' && !Number.isNaN(new Date(value).getTime());
        if (kind === 'calendar.create') return typeof payload.title !== 'string' || !payload.title.trim() || !readable(payload.start) || !readable(payload.end) || new Date(payload.end as string) <= new Date(payload.start as string);
        if (kind === 'task.create') return typeof payload.title !== 'string' || !payload.title.trim() || Boolean(payload.due) && !readable(payload.due);
        if (kind === 'calendar.update') { const target = data.calendarEvents.find((item) => item.id === payload.eventId); return !target || !updatedEvent(target, payload); }
        if (kind === 'task.update') { const target = data.tasks.find((item) => item.id === payload.taskId); return !target || !updatedTask(target, payload); }
        if (kind === 'file.update') return !validBlockContent(data.notes[payload.noteId as string].blocks.find((block) => block.id === payload.blockId)!.type, payload.content);
        return false;
      });
      if (invalidChange) throw new Error(t('La IA ha preparado un cambio con datos incorrectos (una fecha o un formato no válidos). Vuelve a intentarlo.'));
      if (useWorkspace.getState().chatSessions[sendingThreadId]) {
        if (profileChanged && !greetingOnly && useWorkspace.getState().personalProfile.updatedAt === profileAtSend.updatedAt) state.readProfileForChat(sendingThreadId);
        if (response.model) state.setChatSessionModel(sendingThreadId, subscription ? codexModels.find((item) => item.id === response.model)?.label ?? response.model : formatModelLabel(providerName, response.model));
        state.appendChatMessage(sendingThreadId, newChatMessage('assistant', withWeeksQuestion(response.text, response.suggested), [...sourceLinks.values()]));
        if (profileUpdates.length && useWorkspace.getState().personalProfile.updatedAt === profileAtSend.updatedAt) state.applyProfileUpdates(profileUpdates);
        const settingChanges = settingSuggestions(useWorkspace.getState().personalProfile, validSettings(response.settings));
        if (settingChanges.length) state.enqueueProposals(settingChanges.map((change) => userLineProposal(change, sendingThreadId)));
        state.updateAssistant({ ...validSettings(response.settings), ...withSuggestion(profileAtSend.assistant, response.suggested), ...(response.suggested ? { lastQuestionAt: Date.now() } : {}) });
        if (response.proposals?.length) state.enqueueProposals(response.proposals.map((proposal) => {
          if (proposal.kind === 'calendar.delete' || proposal.kind === 'task.delete') {
            const event = proposal.kind === 'calendar.delete';
            const target = event ? data.calendarEvents.find((item) => item.id === proposal.payload.eventId) : data.tasks.find((item) => item.id === proposal.payload.taskId);
            const date = target && ('start' in target ? target.start : target.due);
            return { ...proposal, before: `${target?.title ?? ''}${date ? ` · ${new Date(date).toLocaleString(locale)}` : ''}`, after: event ? t('Eliminar evento') : t('Eliminar recordatorio/tarea'), payload: { ...proposal.payload, expected: JSON.stringify(target) }, id: crypto.randomUUID(), threadId: sendingThreadId, status: 'pending' as const, createdAt: Date.now() };
          }
          if (proposal.kind === 'calendar.update' || proposal.kind === 'task.update') {
            const event = data.calendarEvents.find((item) => item.id === proposal.payload.eventId), task = data.tasks.find((item) => item.id === proposal.payload.taskId);
            const target = (proposal.kind === 'calendar.update' ? event : task)!;
            const next = (proposal.kind === 'calendar.update' ? updatedEvent(event!, proposal.payload) : updatedTask(task!, proposal.payload))!;
            return { ...proposal, before: deletionPreview(target), after: deletionPreview(next), payload: { ...proposal.payload, expected: JSON.stringify(target) }, id: crypto.randomUUID(), threadId: sendingThreadId, status: 'pending' as const, createdAt: Date.now() };
          }
          if (proposal.kind === 'calendar.create') return { ...proposal, title: `${proposal.payload.title} · ${eventTime(proposal.payload.start as string, proposal.payload.end as string)}`, description: t('Crear evento'), after: proposal.payload.title as string, id: crypto.randomUUID(), threadId: sendingThreadId, status: 'pending' as const, createdAt: Date.now() };
          if (proposal.kind === 'profile.update') return { ...proposal, title: t('Actualizar tu memoria personal'), before: proposal.payload.line as string, after: (proposal.payload.value as string).trim() || REMOVED_LINE, id: crypto.randomUUID(), threadId: sendingThreadId, status: 'pending' as const, createdAt: Date.now() };
          const block = proposal.kind === 'file.block.delete' ? data.notes[proposal.payload.noteId as string]?.blocks.find((item) => item.id === proposal.payload.blockId) : undefined;
          return { ...proposal, ...(block ? { before: block.type === 'image' ? `[Imagen] ${block.caption ?? ''}` : block.content.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) || `[${block.type} block]`, after: t('Bloque eliminado') } : {}), id: crypto.randomUUID(), threadId: sendingThreadId, status: 'pending' as const, createdAt: Date.now() };
        }));
        if (textSelection && useWorkspace.getState().aiTextSelection === textSelection) state.setAiTextSelection(null);
        const chat = useWorkspace.getState();
        if (needsSummary(chat.chatThreads[sendingThreadId] ?? [], chat.chatSessions[sendingThreadId])) {
          progress(t('Resumiendo la parte antigua del chat'));
          const condensed = await summarizeChat(chat.chatThreads[sendingThreadId], chat.chatSessions[sendingThreadId], { model: providerId === 'gemini' ? selectedModel || undefined : subscription ? selectedCodexModel || undefined : undefined, effort: subscription ? codexEffort || undefined : undefined, signal });
          signal?.throwIfAborted();
          if (condensed) state.setChatSummary(sendingThreadId, condensed.summary, condensed.summaryUntil);
        }
        // The answer is already on screen. The review is a request of its own because, mixed with the answer, a short
        // message or a low effort left it undone; the chat stays busy because the server may take one request at a time.
        const requested = response.reviewMemory === true;
        if (requested || needsDailyReview(useWorkspace.getState().personalProfile, new Date(), permissions.inspectCalendar && repeatingEvents(useWorkspace.getState().calendarEvents, new Date(), weeksAhead(useWorkspace.getState().personalProfile.assistant)).length > 0) && mayRetryReview()) {
          progress(t('Revisando la memoria personal…'));
          const reviewEffort = codexEfforts.some((item) => item.reasoningEffort === 'medium') ? 'medium' : codexEffort || undefined;
          const reviewed = await runMemoryReview(sendingThreadId, { model: providerId === 'gemini' ? selectedModel || undefined : subscription ? selectedCodexModel || undefined : undefined, effort: subscription ? reviewEffort : undefined, signal });
          if (!reviewed && requested && !signal?.aborted) setError({ threadId: sendingThreadId, message: t('No he podido revisar la memoria personal. Vuelve a pedírmelo en un momento.') });
        }
        if (!signal?.aborted) askCleanup(sendingThreadId);
      }
    } catch (caught) {
      // Stopped by the user: the message stays in the chat, ready to be resent.
      if (signal?.aborted) return;
      if (useWorkspace.getState().chatSessions[sendingThreadId]) setError({ threadId: sendingThreadId, message: caught instanceof AIQuotaError ? t('Has alcanzado un límite de Gemini API. Prueba otro modelo o consulta tu cuota.') : caught instanceof AIConfigurationError ? t('Este proveedor aún no tiene clave. Configúrala en Ajustes.') : caught instanceof AIUnavailableError ? t('Gemini está ocupado ahora. Vuelve a intentarlo en un momento.') : caught instanceof Error ? caught.message : t('La IA no ha podido responder.'), settings: caught instanceof AIConfigurationError, quota: caught instanceof AIQuotaError, retryContent: content });
    } finally { finishChatRun(sendingThreadId); }
  }

  function removeUnanswered(messageId: string) {
    if (useChatRuns.getState().runs[threadId]?.running) return;
    if (state.removeUnansweredChatMessages(threadId, [messageId])) setError(null);
  }

  function writeComposer(text: string) {
    const input = inputRef.current;
    if (!input) return;
    input.value = text; resizeComposer();
    input.focus(); input.setSelectionRange(text.length, text.length);
  }

  function editMessage(message: ChatMessageRecord) {
    setAttachments((current) => ({ ...current, [`edit:${message.id}`]: message.attachments ?? [] }));
    setAttachmentError('');
    setEditing({ id: message.id, draft: editing?.draft ?? inputRef.current?.value ?? '' });
    writeComposer(message.content);
  }

  function cancelEditing() {
    if (!editing) return;
    setEditing(null); setAttachmentError('');
    writeComposer(editing.draft);
  }

  function removeMessage(message: ChatMessageRecord) {
    if (useChatRuns.getState().runs[threadId]?.running) return;
    if (editing?.id === message.id) cancelEditing();
    state.removeChatMessages(threadId, [message.id]);
    setError(null);
  }
  const messageMenu = useChatMessageMenu({ messages, busy: thinking, onEdit: editMessage, onRemove: removeMessage });

  function retryMessage(messageId: string) {
    if (useChatRuns.getState().runs[threadId]?.running) return;
    if (editing) cancelEditing();
    const current = useWorkspace.getState().chatThreads[threadId] ?? [];
    const index = current.findIndex((message) => message.id === messageId);
    if (index < 0 || current[index].role !== 'user' || current.slice(index + 1).some((message) => message.role !== 'user')) return;
    const following = current.slice(index + 1).map((message) => message.id);
    if (following.length && !state.removeUnansweredChatMessages(threadId, following)) return;
    setError(null);
    void send(current[index].content, true);
  }

  function reviewChangedDeletion(proposalId: string) {
    const latest = useWorkspace.getState();
    const proposal = latest.pendingProposals.find((item) => item.id === proposalId && item.status === 'pending');
    if (!proposal || !CALENDAR_TARGET_KINDS.includes(proposal.kind)) return;
    const target = proposal.kind.startsWith('calendar.') ? latest.calendarEvents.find((item) => item.id === proposal.payload.eventId) : latest.tasks.find((item) => item.id === proposal.payload.taskId);
    const update = proposal.kind.endsWith('.update');
    if (!target) { latest.resolveProposal(proposalId, update ? 'rejected' : 'approved'); setError(null); return; }
    if (update) {
      const next = 'start' in target ? updatedEvent(target, proposal.payload) : updatedTask(target, proposal.payload);
      if (!next) { latest.resolveProposal(proposalId, 'rejected'); setError(null); return; }
      latest.updateProposal(proposalId, { before: deletionPreview(target), after: deletionPreview(next), payload: { ...proposal.payload, expected: JSON.stringify(target) } });
      setError(null);
      return;
    }
    latest.updateProposal(proposalId, { before: deletionPreview(target), description: t('Datos actuales del elemento que se eliminará. Revisa el contenido y vuelve a aprobar si quieres borrarlo.'), payload: { ...proposal.payload, expected: JSON.stringify(target) } });
    setError(null);
  }

  function changedTargetError(proposal: PendingProposal): ChatRunError {
    return { threadId, proposalId: proposal.id, message: isGymKind(proposal.kind) ? t('Esto ha cambiado en el gimnasio desde la propuesta. Recházala y vuelve a pedir el cambio.') : proposal.kind === 'profile.update' ? t('Ese texto de tu memoria personal ha cambiado desde la propuesta. Recházala y vuelve a pedir el cambio.') : CHANGED_TARGET_MESSAGE };
  }

  function resolveAll(resolution: 'approved' | 'rejected') {
    const deletions = pending.filter((proposal) => proposal.kind.endsWith('.delete')).length;
    if (resolution === 'approved' && deletions && !window.confirm(t`¿Aprobar las ${pending.length} propuestas? ${deletions === 1 ? t('Una elimina') : t`${deletions} eliminan`} contenido.`)) return;
    pending.forEach((proposal) => state.resolveProposal(proposal.id, resolution));
    // A deletion whose target changed stays pending until its current data is reviewed.
    const ids = new Set(pending.map((proposal) => proposal.id));
    const changed = useWorkspace.getState().pendingProposals.find((proposal) => ids.has(proposal.id) && proposal.status === 'pending');
    if (changed) setError(changedTargetError(changed));
    else if (error?.proposalId && ids.has(error.proposalId)) setError(null);
  }

  function modify(id: string, current: string) {
    const after = window.prompt(t('Cambia el resultado propuesto'), current);
    if (after?.trim()) {
      const proposal = state.pendingProposals.find((item) => item.id === id);
      const payload = proposal ? { ...proposal.payload } : {};
      if (proposal?.kind === 'context.update' || proposal?.kind === 'profile.update') payload.value = after.trim();
      if (proposal?.kind === 'task.create' || proposal?.kind === 'calendar.create') payload.title = after.trim();
      if (proposal?.kind === 'file.update' || proposal?.kind === 'file.block.create' || proposal?.kind === 'file.create') payload.content = after.trim();
      state.updateProposal(id, { after: after.trim(), payload });
    }
  }

  const headerModel = subscription ? currentModelLabel : formatModelLabel(providerName, providerId === 'gemini' ? selectedModel || session?.model || modelName : session?.model || modelName);
  const canChooseModel = providerId === 'gemini' || subscription;
  const titleContent = <><strong>{headerModel || providerName}</strong>{subscription && codexEffortText && <span>{codexEffortText}</span>}{canChooseModel && <ChevronDown size={16} aria-hidden="true" />}</>;
  const selectedCount = !global && note ? note.blocks.filter((block) => state.selectedIds.includes(block.id)).length : 0;
  const textSelection = !global && state.aiTextSelection?.noteId === note?.id ? state.aiTextSelection : null;
  const contextLabel = textSelection ? t`Texto seleccionado · ${textSelection.blockIds.length} ${textSelection.blockIds.length === 1 ? t('bloque') : t('bloques')}` : selectedCount ? `${note.title} · ${selectedCount} ${selectedCount === 1 ? t('bloque') : t('bloques')}` : state.activeView === 'note' ? note?.title ?? t('Nota') : project?.title ?? t('Proyecto');

  return <div className={`ai-chat ${compact ? 'compact' : ''} ${global && !compact ? 'global-chat' : ''}`} onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }} onDrop={(event) => { if (event.dataTransfer.files.length) { event.preventDefault(); void attachFiles(Array.from(event.dataTransfer.files)); } }}>
    {compact && <div className="ai-chat-toolbar" ref={toolbarRef}>
      {canChooseModel ? <button type="button" className="ai-chat-title ai-chat-model-trigger" title={headerModel} aria-label={t('Elegir modelo de IA')} aria-expanded={modelMenuOpen} onClick={() => { setModelMenuOpen(!modelMenuOpen); setHistoryOpen(false); }}>{titleContent}</button> : <div className="ai-chat-title">{titleContent}</div>}
        <div className="ai-chat-toolbar-actions">
        <button type="button" title={t('Chats anteriores')} aria-label={t('Chats anteriores')} aria-expanded={historyOpen} onClick={() => { setHistoryOpen(!historyOpen); setModelMenuOpen(false); }}><Clock3 size={17} /></button>
        <button type="button" title={t('Chat nuevo')} aria-label={t('Chat nuevo')} onClick={() => { if (!session || messages.length > 0) state.createChatSession(scope); state.setAiTextSelection(null); setHistoryOpen(false); setModelMenuOpen(false); setError(null); if (inputRef.current) { inputRef.current.value = ''; resizeComposer(); } inputRef.current?.focus(); }}><Plus size={18} /></button>
        <button type="button" className="ai-chat-close" title={t('Cerrar la IA')} aria-label={t('Cerrar la IA')} onClick={() => state.setAiOpen(false)}><X size={20} /></button>
      </div>
      {modelMenuOpen && <div className="ai-model-menu" role="dialog" aria-label={t('Modelos de IA')}>
        {subscription ? codexModels.length ? <>
          <div className="ai-model-group"><strong>{t('Razonamiento')}</strong>{codexEfforts.length ? codexEfforts.map((option) => <button type="button" key={option.reasoningEffort} className={option.reasoningEffort === codexEffort ? 'selected' : ''} title={option.description || undefined} onClick={() => { setSelectedCodexEffort(option.reasoningEffort); localStorage.setItem(`notehub-${providerId}-effort:${selectedCodexModel}`, option.reasoningEffort); setModelMenuOpen(false); }}><span>{effortLabel(option.reasoningEffort)}</span>{option.reasoningEffort === codexEffort && <Check size={13} />}</button>) : <p>{t('El normal de este modelo')}</p>}</div>
          <div className="ai-model-group"><strong>{t('Modelo')}</strong>{codexModels.map((option) => <button type="button" key={option.id} className={option.id === selectedCodexModel ? 'selected' : ''} onClick={() => { setSelectedCodexModel(option.id); setSelectedCodexEffort(localStorage.getItem(`notehub-${providerId}-effort:${option.id}`) ?? ''); localStorage.setItem(`notehub-${providerId}-model`, option.id); }}><span>{option.label}</span>{option.id === selectedCodexModel && <Check size={13} />}</button>)}</div>
        </> : <p>{t('Los modelos no están disponibles ahora')}</p> : modelOptions.length === 0 ? <p>{t('Los modelos no están disponibles ahora')}</p> : (['fast', 'reasoning'] as const).map((profile) => {
          const options = modelOptions.filter((option) => option.profile === profile);
          return options.length > 0 && <div className="ai-model-group" key={profile}><strong>{profile === 'fast' ? t('Rápido') : t('Con razonamiento')}</strong>{options.map((option) => {
            const duplicate = modelOptions.some((other) => other.id === option.id && other.profile !== profile);
            const active = option.id === selectedModel && (!duplicate || extendedReasoning === (profile === 'reasoning'));
            return <button type="button" key={`${profile}:${option.id}`} className={active ? 'selected' : ''} onClick={() => { const extended = profile === 'reasoning'; setSelectedModel(option.id); setExtendedReasoning(extended); localStorage.setItem('notehub-gemini-model', option.id); localStorage.setItem('notehub-gemini-extended-reasoning', String(extended)); setModelMenuOpen(false); }}><span>{formatModelLabel(providerName, option.id)}{duplicate && profile === 'reasoning' ? ' · Ampliado' : ''}</span>{active && <Check size={13} />}</button>;
          })}</div>;
        })}
      </div>}
      {historyOpen && <div className="ai-chat-history" role="dialog" aria-label={t('Chats anteriores')}>
        <strong>{t('Chats anteriores')}</strong>
        {sessions.length === 0 ? <p>{t('Aún no hay chats')}</p> : sessions.map((item) => <div className={`ai-chat-history-row ${item.id === threadId ? 'active' : ''}`} key={item.id}>
          <button type="button" className="ai-chat-history-open" onClick={() => { state.selectChatSession(scope, item.id); setHistoryOpen(false); setError(null); }} title={item.title}>{chatTitle(item.title)}</button>
          <button type="button" className="ai-chat-history-delete" aria-label={t`Eliminar ${chatTitle(item.title)}`} title={t('Eliminar chat')} onClick={() => { if (window.confirm(t`¿Eliminar «${chatTitle(item.title)}»?`)) state.deleteChatSession(item.id); }}><Trash2 size={14} /></button>
        </div>)}
      </div>}
    </div>}
    {messageMenu.layer}<div className="ai-thread" ref={threadRef} {...messageMenu.handlers}><div className="ai-thread-content">
      {compact && messages.length === 0 && providerConnected !== null && <div className="provider-empty">{providerConnected ? <><strong>{global ? t('¿En qué te ayudo?') : state.activeView === 'note' ? t('Pregunta sobre esta nota') : t('Pregunta sobre el proyecto')}</strong>{(global ? [t('¿Qué me queda hoy?'), ...(gymOn ? [t('¿Qué entrené la última vez?')] : [])] : state.activeView === 'note' ? [t('Resume esta nota'), t('Hazme tres preguntas')] : [t('Resume el proyecto')]).map((prompt) => <button type="button" key={prompt} onClick={() => void send(prompt)}>{prompt}</button>)}</> : <strong>{providerId === 'claude' && computerOffline ? t('Tu ordenador no está disponible') : t('La IA no está conectada')}</strong>}</div>}
      {messages.map((message, index) => <div key={message.id} data-message={message.id} className={`message ${message.role}${message.role === 'user' && index > lastAnswerIndex ? ' unanswered' : ''}${messageMenu.selecting === message.id ? ' selecting' : ''}${editing?.id === message.id ? ' editing' : ''}`}>{message.role === 'user' && index > lastAnswerIndex && !thinking && <div className="chat-message-actions">{unansweredCount > 1 && <button type="button" disabled={thinking} aria-label={t('Eliminar mensaje')} title={t('Eliminar este mensaje')} onClick={() => removeUnanswered(message.id)}><Trash2 size={14} /></button>}<button type="button" disabled={thinking} aria-label={t('Reintentar desde este mensaje')} title={t('Reenviar hasta este mensaje y eliminar los posteriores')} onClick={() => retryMessage(message.id)}><RotateCcw size={14} /></button></div>}{message.role === 'assistant' && !compact && <div className="ai-avatar"><AIMark size={12} /></div>}<div className="message-body">{message.role === 'assistant' ? <Suspense fallback={null}><AIMessageContent content={message.content} /></Suspense> : <>{message.content}{message.attachments?.length ? <div className="chat-message-attachments">{message.attachments.map((attachment) => <div key={attachment.id}><Paperclip size={13} /><span>{attachment.name}</span>{attachment.images[0] && <img src={attachment.images[0]} alt={attachment.name} />}</div>)}</div> : null}</>}{message.sources && message.sources.length > 0 && <div className="message-sources">{t('Fuentes:')} {message.sources.map((source, index) => <a key={`${source.url}:${index}`} href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a>)}</div>}</div></div>)}
      {thinking && !answered && <div className="message assistant">{!compact && <div className="ai-avatar"><AIMark size={12} /></div>}<div className="chat-progress" role="status" aria-live="polite">
        <div className="chat-status"><span className="typing"><i /><i /><i /></span>{t('Pensando')}</div>
        {thought && <div className="chat-thought"><p>{t(thought)}</p></div>}
      </div></div>}
      {error?.threadId === threadId && <div className="ai-error"><Settings size={16} /><span>{error.message}</span>{CALENDAR_TARGET_KINDS.includes(state.pendingProposals.find((item) => item.id === error.proposalId)?.kind ?? '') && <button onClick={() => reviewChangedDeletion(error.proposalId!)}>{t('Revisar datos actuales')}</button>}{error.retryContent && !error.settings && <button onClick={() => void send(error.retryContent, true)}>{t('Reintentar')}</button>}{error.settings && <button onClick={() => state.setActiveView('settings')}>{t('Abrir Ajustes')}</button>}{error.quota && <>{compact && <button onClick={() => setModelMenuOpen(true)}>{t('Cambiar modelo')}</button>}<a href="https://ai.dev/rate-limit" target="_blank" rel="noopener noreferrer">{t('Ver cuota')}</a></>}</div>}
      {pending.length > 0 && <div className="proposal-queue"><p className="proposal-heading">{pending.length === 1 ? t('1 propuesta') : t`${pending.length} propuestas`}. {t('Nada cambia hasta que lo apruebes.')}</p>
        {pending.map((proposal) => <div className={`proposal ${proposal.kind === 'profile.update' ? 'wide-text' : ''}`} key={proposal.id}>
          <div className="proposal-text"><small>{proposal.description}</small><strong>{proposal.title}</strong>{proposal.kind === 'profile.update' && proposal.before && proposal.payload.value !== '' && proposal.after !== REMOVED_LINE ? <MemoryChange before={proposal.before} after={proposal.after} /> : <>{proposal.before && <span className="diff-row removed">{proposal.before}</span>}{!proposal.title.startsWith(proposal.after) && <span className="diff-row added">{proposal.after}</span>}</>}</div>
          <div className="proposal-actions"><button type="button" aria-label={t('Rechazar')} title={t('Rechazar')} onClick={() => { state.resolveProposal(proposal.id, 'rejected'); if (error?.proposalId === proposal.id) setError(null); }}><X size={19} /></button>{!['file.block.delete', ...CALENDAR_TARGET_KINDS].includes(proposal.kind) && !isGymKind(proposal.kind) && proposal.payload.value !== '' && <button type="button" aria-label={t('Modificar')} title={t('Modificar')} onClick={() => modify(proposal.id, proposal.after)}><Pencil size={17} /></button>}<button type="button" className="primary" aria-label={t('Aprobar')} title={t('Aprobar')} onClick={() => { state.resolveProposal(proposal.id, 'approved'); if ((isGymKind(proposal.kind) || [...CALENDAR_TARGET_KINDS, 'profile.update'].includes(proposal.kind)) && useWorkspace.getState().pendingProposals.find((item) => item.id === proposal.id)?.status === 'pending') setError(changedTargetError(proposal)); else if (error?.proposalId === proposal.id) setError(null); }}><Check size={19} /></button></div>
        </div>)}
        {pending.length > 1 && <div className="proposal-all"><button type="button" onClick={() => resolveAll('rejected')}>{t('Rechazar todas')}</button><button type="button" className="primary" onClick={() => resolveAll('approved')}><CheckCheck size={18} /> {t('Aprobar las')} {pending.length}</button></div>}</div>}
      {thinking && answered && thought && <div className="chat-progress after" role="status" aria-live="polite"><span className="typing"><i /><i /><i /></span>{t(thought).replace(/[\s.…]+$/, '')}</div>}
    </div></div>
    <div className="ai-composer-wrap">
      <input ref={attachmentInputRef} type="file" multiple accept={ATTACHMENT_ACCEPT} hidden aria-label={t('Archivos para el chat')} onChange={(event) => { void attachFiles(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ''; resumeTyping(); }} />
      {editing && <div className="chat-editing"><Pencil size={15} /><span>{t('Editando mensaje')}</span><button type="button" aria-label={t('Cancelar edición')} title={t('Cancelar edición')} onClick={cancelEditing}><X size={16} /></button></div>}
      {(draftAttachments.length > 0 || preparing || attachmentError) && <div className="chat-attachment-drafts">{draftAttachments.map((attachment) => <div className="chat-attachment-chip" key={attachment.id}>{attachment.images[0] ? <img src={attachment.images[0]} alt="" /> : <FileText size={15} />}<span title={attachment.name}>{attachment.name}</span><button type="button" aria-label={t`Quitar ${attachment.name}`} disabled={preparing} onClick={() => setAttachments((current) => ({ ...current, [draftKey]: (current[draftKey] ?? []).filter((item) => item.id !== attachment.id) }))}><X size={13} /></button></div>)}{preparing && <small role="status">{t('Preparando archivos…')}</small>}{attachmentError && <small role="alert">{attachmentError}</small>}</div>}
      {!global && <div className="ai-context-tag"><span className="ai-context-text" title={textSelection?.text ?? contextLabel}>{contextLabel}</span>{textSelection && <button type="button" className="ai-context-remove" aria-label={t('Quitar texto seleccionado del contexto')} onClick={() => state.setAiTextSelection(null)}><X size={12} /></button>}<button ref={contextHelpRef} type="button" className="ai-context-help" aria-label={t('Ayuda para seleccionar bloques')} aria-expanded={contextTipOpen} onClick={() => setContextTipOpen((open) => !open)} onBlur={() => setContextTipOpen(false)}><Lightbulb size={12} /></button><span className={`ai-context-tip ${contextTipOpen ? 'open' : ''}`} role="tooltip">{touch ? <>{state.tool === 'select' ? t('Para preguntar sobre bloques concretos, toca uno en la nota, pulsa') : t('Para preguntar sobre bloques concretos, elige la flecha, toca uno en la nota, pulsa')} <CircleCheck size={15} role="img" aria-label={t('Seleccionar varios')} /> {t('y toca los demás')}</> : t('Para preguntar sobre bloques concretos, haz Mayús + clic en ellos')}{isPhone() && <span className="ai-context-tip-line">{t('Con el lápiz o la goma, desplázate con dos dedos.')}</span>}</span></div>}<div className="ai-composer"><textarea ref={inputRef} rows={1} placeholder={global ? t('Pregunta o pide algo') : t('Pregunta sobre la nota')} onPaste={(event) => { const files = Array.from(event.clipboardData.files); if (files.length) { event.preventDefault(); void attachFiles(files); } }} onInput={resizeComposer} onKeyDown={(event) => { if (event.key === 'Escape' && editing) { event.stopPropagation(); cancelEditing(); } if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(); } }} /><div className="composer-actions"><button type="button" aria-label={t('Adjuntar archivos')} title={t('Adjuntar imágenes, PDF, documentos o texto')} disabled={preparing || thinking} onMouseDown={(event) => event.preventDefault()} onClick={() => { typingRef.current = document.activeElement === inputRef.current && keyboardIsUp(); attachmentInputRef.current?.click(); }}><Paperclip size={17} /></button>{thinking ? <button type="button" className="send-button" onClick={() => stopChatRun(threadId)} aria-label={t('Parar respuesta')} title={t('Parar respuesta')}><Square size={12} fill="currentColor" /></button> : <button disabled={preparing} className="send-button" onClick={() => void send()} aria-label={t('Enviar')}><ArrowUp size={17} /></button>}</div></div></div>
  </div>;
}
