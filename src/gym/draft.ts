import { create } from 'zustand';
import type { Workout } from '../types';
const KEY = 'notehub-gym-draft-v1';
function initial(): Workout | null {
  try { const value = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return value && typeof value.id === 'string' && typeof value.startedAt === 'string' && Array.isArray(value.exercises) ? value : null; } catch { return null; }
}
export const useGymDraft = create<{ workout: Workout | null; restUntil: number; restTotal: number; expanded: boolean; /** A finished workout is open; it is never the one in progress. */ reviewing: boolean; setExpanded: (expanded: boolean) => void; setWorkout: (workout: Workout | null) => void; rest: (seconds: number, total?: number) => void }>((set) => ({
  workout: initial(), restUntil: Number(localStorage.getItem(`${KEY}-rest`)) || 0, restTotal: 0, expanded: true, reviewing: false,
  setExpanded(expanded) { set({ expanded }); },
  setWorkout(workout) { if (workout) localStorage.setItem(KEY, JSON.stringify(workout)); else localStorage.removeItem(KEY); set({ workout }); },
  // `total` is the full length of the countdown, kept so adjusting it does not reset the progress bar.
  rest(seconds, total = seconds) { const restUntil = seconds > 0 ? Date.now() + seconds * 1000 : 0; localStorage.setItem(`${KEY}-rest`, String(restUntil)); set({ restUntil, restTotal: seconds > 0 ? total : 0 }); },
}));
