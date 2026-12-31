import { create } from 'zustand';
import type { Workout } from '../types';
const KEY = 'notehub-gym-draft-v1';
const SOUND_KEY = 'notehub-rest-sound';
function initial(): Workout | null {
  try { const value = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return value && typeof value.id === 'string' && typeof value.startedAt === 'string' && Array.isArray(value.exercises) ? value : null; } catch { return null; }
}
export const useGymDraft = create<{ workout: Workout | null; restUntil: number; restTotal: number; expanded: boolean; setExpanded: (expanded: boolean) => void; setWorkout: (workout: Workout | null) => void; rest: (seconds: number, total?: number) => void; /** Whether the end of a rest sounds on this device. */ restSound: boolean; setRestSound: (on: boolean) => void }>((set) => ({
  workout: initial(), restUntil: Number(localStorage.getItem(`${KEY}-rest`)) || 0, restTotal: 0, expanded: true, restSound: localStorage.getItem(SOUND_KEY) !== 'off',
  setExpanded(expanded) { set({ expanded }); },
  setWorkout(workout) { if (workout) localStorage.setItem(KEY, JSON.stringify(workout)); else localStorage.removeItem(KEY); set({ workout }); },
  setRestSound(restSound) { localStorage.setItem(SOUND_KEY, restSound ? 'on' : 'off'); set({ restSound }); },
  // `total` is the full length of the countdown, kept so adjusting it does not reset the progress bar.
  rest(seconds, total = seconds) { const restUntil = seconds > 0 ? Date.now() + seconds * 1000 : 0; localStorage.setItem(`${KEY}-rest`, String(restUntil)); set({ restUntil, restTotal: seconds > 0 ? total : 0 }); },
}));
