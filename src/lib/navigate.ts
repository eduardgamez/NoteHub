import { useWorkspace } from '../store/useWorkspace';
import { gymIsOn } from '../gym/section';
import { keptPlace } from './keptPlace';
import type { AppView } from '../types';

type Tab = 'calendar' | 'projects' | 'gym';
const tabOf = (view: AppView): Tab | undefined => isProjectView(view) ? 'projects' : view === 'calendar' || view === 'projects' || view === 'gym' ? view : undefined;
let lastTab: Tab = keptPlace?.tab ?? 'calendar';
/** The tab from which settings, memory or search were opened. */
export const tabBehind = (): Tab => lastTab === 'gym' && !gymIsOn() ? 'calendar' : lastTab;

/** Moves between the main sections. The AI column only opens by itself next to the calendar, where there is room for both. */
export function navigate(view: AppView) {
  const state = useWorkspace.getState();
  const from = tabOf(state.activeView);
  if (from) lastTab = from;
  state.setActiveView(view);
  state.setAiOpen(view === 'calendar' && window.innerWidth >= 1000);
}
/** The logo: today, in the calendar. The calendar listens in case it is already open on another day. */
export const HOME_EVENT = 'notehub-home';
export function goHome() { navigate('calendar'); window.dispatchEvent(new Event(HOME_EVENT)); }
/** The exercise the gym opens with, when it was asked for from the search. */
export const askedExercise = { id: '' };
export function askExercise(id: string) { askedExercise.id = id; }
export const isProjectView = (view: AppView) => view === 'note' || view === 'project';
