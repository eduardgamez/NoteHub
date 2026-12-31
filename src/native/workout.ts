import { t } from '../i18n';
import { exerciseFigure } from '../gym/figures';
import { allExercises } from '../gym/catalog';
import { useGymDraft } from '../gym/draft';
import { DEFAULT_REST, tickSet } from '../gym/workout';
import type { Exercise, Workout } from '../types';
import { nativeBridge, type NativeAction } from './bridge';

export interface NativeSet { id: string; exerciseId: string; exercise: string; number: number; total: number; weight: number; reps: number; rest: number; figure?: string }
export interface NativeWorkout { id: string; title: string; startedAt: number; restUntil?: number; restSound: boolean; sets: NativeSet[] }

/** Sets still to do, in order. The widget needs all of them to move on by itself with the app asleep. */
export function pendingSets(workout: Workout, exercises: Exercise[]): NativeSet[] {
  // The widget reads the picture from the app itself, so only its file name travels.
  const known = new Map(allExercises(exercises).map((exercise) => [exercise.id, { exercise: exercise.name, figure: exerciseFigure(exercise)?.still.split('/').pop() }]));
  // A set without repetitions has to be filled in within the app, and those after it wait for it.
  const blocked = (log: Workout['exercises'][number], index: number) => log.sets.slice(0, index).some((set) => !set.completed && set.type !== 'warmup' && !(set.reps > 0));
  // A warm-up left behind was skipped.
  const skipped = (log: Workout['exercises'][number], index: number) => log.sets[index].type === 'warmup' && log.sets.slice(index + 1).some((set) => set.completed);
  return workout.exercises.flatMap((log) => log.sets.map((set, index) => ({ set, blocked: blocked(log, index) || skipped(log, index), id: set.id, exerciseId: log.exerciseId, exercise: t('Ejercicio'), ...known.get(log.exerciseId), number: index + 1, total: log.sets.length, weight: set.weight, reps: set.reps, rest: log.restSeconds ?? DEFAULT_REST })))
    .filter((item) => !item.set.completed && item.reps > 0 && !item.blocked).map(({ set: _set, blocked: _blocked, ...item }) => item);
}

/** A tick made on the widget. Repeating it changes nothing. */
export function applyWorkoutAction(action: NativeAction, now = Date.now()) {
  const { workout, setWorkout, rest } = useGymDraft.getState();
  if (!workout || action.targetId !== `workout:${workout.id}`) return;
  const log = workout.exercises.find((item) => item.sets.some((set) => set.id === action.itemId));
  if (!log || log.sets.find((set) => set.id === action.itemId)!.completed) return;
  setWorkout({ ...workout, exercises: workout.exercises.map((item) => item === log ? { ...log, sets: log.sets.map((set) => set.id === action.itemId ? tickSet(set, true, action.at ? action.at * 1000 : now) : set) } : item) });
  const total = log.restSeconds ?? DEFAULT_REST;
  rest(Math.round(total - (now / 1000 - (action.at ?? now / 1000))), total);
}

let sent = '';
export async function syncWorkout(exercises: Exercise[], shown = true) {
  const { workout, restUntil, restSound } = useGymDraft.getState();
  let next: NativeWorkout | undefined;
  if (workout && shown) {
    next = { id: workout.id, title: workout.title, startedAt: new Date(workout.startedAt).getTime() / 1000, ...(restUntil > Date.now() ? { restUntil: restUntil / 1000 } : {}), restSound, sets: pendingSets(workout, exercises) };
  }
  const key = JSON.stringify(next ?? null);
  if (key === sent) return;
  await nativeBridge.syncWorkout(next ? { workout: next } : {});
  sent = key;
}
/** After coming back to the app, the widget may have moved on without it. */
export function forgetWorkoutSync() { sent = ''; }
