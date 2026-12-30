import { useEffect, useRef } from 'react';
import { useWorkspace } from '../store/useWorkspace';
import { useGymDraft } from './draft';

const offAt = (state: { personalProfile: { assistant?: { gymOffAt?: number } } }) => state.personalProfile.assistant?.gymOffAt || 0;

/** The gym can be turned off in Settings. The app then shows no trace of it, but keeps and syncs its data. */
export const gymIsOn = () => !offAt(useWorkspace.getState());
export const useGymOn = () => useWorkspace((state) => !offAt(state));
export const setGymOn = (on: boolean) => useWorkspace.getState().updateAssistant({ gymOffAt: on ? 0 : Date.now() });

/** A workout in progress waits while the gym is off: that time does not count once it is back. */
export function resumeWorkout(since: number, now = Date.now()) {
  const { workout, setWorkout, rest } = useGymDraft.getState();
  if (!workout) return;
  rest(0);
  const started = new Date(workout.startedAt).getTime();
  if (started < since) setWorkout({ ...workout, startedAt: new Date(started + now - since).toISOString() });
}

/** Reacts to the switch, whether it was used here or on another device. */
export function useGymSwitch() {
  const since = useWorkspace(offAt);
  const view = useWorkspace((state) => state.activeView);
  const before = useRef(since);
  useEffect(() => {
    if (before.current && !since) resumeWorkout(before.current);
    before.current = since;
  }, [since]);
  useEffect(() => { if (since && view === 'gym') useWorkspace.getState().setActiveView('calendar'); }, [since, view]);
}
