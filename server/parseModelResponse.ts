import { validProfileUpdates } from '../src/ai/personalProfile';
import { validSettings } from '../src/ai/assistantSettings';
import { validMemoryChanges } from '../src/ai/memoryReview';
import { recoverResponseText } from '../src/ai/responseText';

export function parseModelResponse(raw: string) {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    const parsed = JSON.parse(cleaned);
    return { text: typeof parsed.text === 'string' ? parsed.text : cleaned, ...(typeof parsed.progress === 'string' && parsed.progress.trim() ? { progress: parsed.progress.trim().slice(0, 1000) } : {}), proposals: Array.isArray(parsed.proposals) ? parsed.proposals : [], profileUpdates: validProfileUpdates(parsed.profileUpdates), readFiles: Array.isArray(parsed.readFiles) ? parsed.readFiles.filter((id: unknown): id is string => typeof id === 'string') : [], readBlocks: Array.isArray(parsed.readBlocks) ? parsed.readBlocks.filter((id: unknown): id is string => typeof id === 'string') : [], readInk: Array.isArray(parsed.readInk) ? parsed.readInk.filter((id: unknown): id is string => typeof id === 'string') : [], readWorkspace: Array.isArray(parsed.readWorkspace) ? parsed.readWorkspace.filter((name: unknown): name is 'calendar' | 'tasks' | 'gym' | 'context' | 'profile' => name === 'calendar' || name === 'tasks' || name === 'gym' || name === 'context' || name === 'profile') : [], searchWeb: parsed.searchWeb === true, reviewMemory: parsed.reviewMemory === true, settings: validSettings(parsed.settings), ...(typeof parsed.suggested === 'string' && parsed.suggested.trim() ? { suggested: parsed.suggested.trim() } : {}), ...(Array.isArray(parsed.memoryChanges) ? { memoryChanges: validMemoryChanges(parsed.memoryChanges) } : {}) };
  } catch {
    return { text: recoverResponseText(cleaned) ?? raw, proposals: [], profileUpdates: [], readFiles: [], readBlocks: [], readInk: [], readWorkspace: [], searchWeb: false };
  }
}
