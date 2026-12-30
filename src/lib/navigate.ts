import { useWorkspace } from '../store/useWorkspace';
import type { AppView } from '../types';

/** Moves between the main sections. The AI column only opens by itself next to the calendar, where there is room for both. */
export function navigate(view: AppView) {
  const state = useWorkspace.getState();
  state.setActiveView(view);
  state.setAiOpen(view === 'calendar' && window.innerWidth >= 1000);
}
export const isProjectView = (view: AppView) => view === 'note' || view === 'project' || view === 'context';
