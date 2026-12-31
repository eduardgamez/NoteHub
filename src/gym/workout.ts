import { t } from '../i18n';
import { lastBodyweight, setVolume } from './bodyweight';
import type { Exercise, Routine, Workout, WorkoutExerciseLog, WorkoutSet } from '../types';

/** No rest between sets unless the user chooses one for the exercise. */
export const DEFAULT_REST = 0;
const newestFirst = (workouts: Workout[]) => [...workouts].sort((a, b) => b.startedAt.localeCompare(a.startedAt));

export function completedSets(workout: Workout) { return workout.exercises.flatMap((log) => log.sets).filter((set) => set.completed); }

/** Marks a set as done at a moment, or as not done. The old time stays, unread, in case the tick was removed by mistake. */
export function tickSet(set: WorkoutSet, completed: boolean, at = Date.now()): WorkoutSet {
  return { ...set, completed, ...(completed ? { completedAt: new Date(at).toISOString() } : {}) };
}
/**
 * Sets of an exercise are done in order: the next one can be ticked and the last one done can be unticked, so no gap is left between them.
 * Warm-ups are optional, so they hold nothing back and can be ticked or unticked at any time.
 * Returns the set that has to change first, or nothing when this one can.
 */
export function setInTheWay(sets: WorkoutSet[], index: number): WorkoutSet | undefined {
  const inOrder = (set: WorkoutSet) => set.type !== 'warmup';
  if (!inOrder(sets[index])) return undefined;
  return sets[index].completed ? sets.slice(index + 1).filter((set) => inOrder(set) && set.completed).at(-1) : sets.slice(0, index).find((set) => inOrder(set) && !set.completed);
}
const doneTimes = (workout: Workout) => completedSets(workout).flatMap((set) => set.completedAt ? [{ id: set.id, at: new Date(set.completedAt).getTime() }] : []).sort((a, b) => a.at - b.at);
/** When the latest set was ticked, in any exercise. */
export function lastSetAt(workout: Workout) { return doneTimes(workout).at(-1)?.at; }
/** Seconds from the set done just before to each set. Follows the clock, not the list, so alternating exercises counts right. */
export function restsBefore(workout: Workout) {
  const times = doneTimes(workout);
  return new Map(times.slice(1).map((set, index) => [set.id, Math.round((set.at - times[index].at) / 1000)]));
}

export function workoutVolume(workout: Workout) { return workout.exercises.reduce((total, log) => total + log.sets.reduce((sum, set) => set.completed ? sum + setVolume(log.exerciseId, set, workout.bodyweight) : sum, 0), 0); }
export function workoutMinutes(workout: Workout, now = Date.now()) {
  return Math.max(0, Math.round(((workout.endedAt ? new Date(workout.endedAt).getTime() : now) - new Date(workout.startedAt).getTime()) / 60000));
}
// Epley estimate; a single rep is the lift itself.
export function oneRepMax(set: Pick<WorkoutSet, 'weight' | 'reps'>) { return set.reps > 1 ? set.weight * (1 + set.reps / 30) : set.weight; }

/** How many times the exercise at `index` appears before it: 0 for the first, 1 when it is repeated. */
export function turnOf(items: Array<{ exerciseId: string }>, index: number) { return items.slice(0, index).filter((item) => item.exerciseId === items[index].exerciseId).length; }

/** Completed sets of the most recent session that included the exercise. A repeated one looks at the same turn, or at the last there was. */
export function previousSets(exerciseId: string, workouts: Workout[], turn = 0): WorkoutSet[] {
  for (const workout of newestFirst(workouts)) {
    const done = workout.exercises.filter((log) => log.exerciseId === exerciseId).map((log) => log.sets.filter((set) => set.completed)).filter((sets) => sets.length);
    if (done.length) return done[Math.min(turn, done.length - 1)];
  }
  return [];
}

/** Sets for an exercise added to a routine: as many as the user last gave it here, in a workout or in another routine. */
export function usualSets(exerciseId: string, here: Routine['exercises'], workouts: Workout[], routines: Routine[]) {
  const same = (item: { exerciseId: string }) => item.exerciseId === exerciseId;
  return here.filter(same).at(-1)?.targetSets ?? (previousSets(exerciseId, workouts).length || routines.flatMap((routine) => routine.exercises).filter(same).at(-1)?.targetSets || 3);
}

export function exerciseLog(exerciseId: string, sets: number, repRange: string, workouts: Workout[], restSeconds?: number, turn = 0): WorkoutExerciseLog {
  const last = previousSets(exerciseId, workouts, turn);
  return { id: crypto.randomUUID(), exerciseId, ...(restSeconds != null ? { restSeconds } : {}), sets: Array.from({ length: Math.min(20, Math.max(1, sets)) }, (_, index) => ({ id: crypto.randomUUID(), weight: last[index]?.weight ?? last.at(-1)?.weight ?? 0, reps: last[index]?.reps || (Number.parseInt(repRange) || 8), rir: last[index]?.rir ?? 2, completed: false, ...(last[index]?.type ? { type: last[index].type } : {}) })) };
}
export function newWorkout(routine: Routine | undefined, workouts: Workout[]): Workout {
  const bodyweight = lastBodyweight(workouts);
  return { id: crypto.randomUUID(), title: routine?.name ?? t('Entrenamiento libre'), routineId: routine?.id, startedAt: new Date().toISOString(), ...(bodyweight ? { bodyweight } : {}), exercises: routine?.exercises.map((item, index) => exerciseLog(item.exerciseId, item.targetSets, item.repRange, workouts, item.restSeconds, turnOf(routine.exercises, index))) ?? [] };
}
export function personalRecords(exercises: Exercise[], workouts: Workout[]) {
  const best = bestWeights(workouts);
  return exercises.map((exercise) => ({ exercise, weight: best.get(exercise.id) ?? 0 })).filter((record) => record.weight > 0).sort((a, b) => b.weight - a.weight);
}

/** Heaviest completed working set per exercise. */
export function bestWeights(workouts: Workout[]) {
  const best = new Map<string, number>();
  for (const workout of workouts) for (const log of workout.exercises) for (const set of log.sets) {
    if (set.completed && set.type !== 'warmup' && set.weight > (best.get(log.exerciseId) ?? 0)) best.set(log.exerciseId, set.weight);
  }
  return best;
}

/** Best set of every exercise with the day it happened, most recent first. */
export function recordList(workouts: Workout[]) {
  const records = new Map<string, { exerciseId: string; set: WorkoutSet; date: string }>();
  for (const workout of newestFirst(workouts).reverse()) for (const log of workout.exercises) for (const set of log.sets) {
    const best = records.get(log.exerciseId);
    if (set.completed && set.type !== 'warmup' && set.weight > 0 && (!best || set.weight > best.set.weight || set.weight === best.set.weight && set.reps > best.set.reps)) records.set(log.exerciseId, { exerciseId: log.exerciseId, set, date: workout.startedAt });
  }
  return [...records.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** Number of weight records each session set over everything logged before it. */
export function recordCounts(workouts: Workout[]) {
  const best = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const workout of newestFirst(workouts).reverse()) {
    let count = 0;
    // A repeated exercise can only give one record.
    for (const exerciseId of new Set(workout.exercises.map((log) => log.exerciseId))) {
      const top = Math.max(0, ...workout.exercises.filter((log) => log.exerciseId === exerciseId).flatMap((log) => log.sets).filter((set) => set.completed && set.type !== 'warmup').map((set) => set.weight));
      const before = best.get(exerciseId);
      if (before != null && top > before) count++;
      if (top > (before ?? 0)) best.set(exerciseId, top);
    }
    counts.set(workout.id, count);
  }
  return counts;
}

export function exerciseHistory(exerciseId: string, workouts: Workout[]) {
  return newestFirst(workouts).flatMap((workout) => {
    const sets = workout.exercises.filter((log) => log.exerciseId === exerciseId).flatMap((log) => log.sets).filter((set) => set.completed);
    return sets.length ? [{ workout, sets, weight: Math.max(...sets.map((set) => set.weight)), oneRepMax: Math.max(...sets.map(oneRepMax)), volume: sets.reduce((sum, set) => sum + setVolume(exerciseId, set, workout.bodyweight), 0) }] : [];
  });
}

/** Sessions and volume for the last weeks, oldest first; weeks start on Monday. */
export function weeklyTotals(workouts: Workout[], weeks = 8, now = Date.now()) {
  const monday = new Date(now); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  return Array.from({ length: weeks }, (_, index) => {
    const start = new Date(monday); start.setDate(start.getDate() - 7 * (weeks - 1 - index));
    const end = new Date(start); end.setDate(end.getDate() + 7);
    const inWeek = workouts.filter((workout) => { const time = new Date(workout.startedAt).getTime(); return time >= start.getTime() && time < end.getTime(); });
    return { start, sessions: inWeek.length, volume: inWeek.reduce((sum, workout) => sum + workoutVolume(workout), 0) };
  });
}

/** Without the mark that a value was typed, which only matters during the session. */
export function savedSet(set: WorkoutSet): WorkoutSet { const saved = { ...set }; delete saved.edited; return saved; }

/** What is saved: only completed sets, and only exercises that keep at least one. */
export function finishedWorkout(workout: Workout, endedAt = new Date().toISOString()): Workout {
  return { ...workout, endedAt, exercises: workout.exercises.map((log) => ({ ...log, sets: log.sets.filter((set) => set.completed).map(savedSet) })).filter((log) => log.sets.length) };
}

export function routineFromWorkout(workout: Workout, id: string = crypto.randomUUID(), name = workout.title): Routine {
  return { id, name, exercises: workout.exercises.filter((log) => log.sets.length).map((log) => ({ exerciseId: log.exerciseId, targetSets: log.sets.length, repRange: String(log.sets[0].reps || 8), ...(log.restSeconds != null ? { restSeconds: log.restSeconds } : {}) })) };
}

/** The same workout with the sets of one exercise under another; `swap` also sends those of the other back. */
export function moveExercise(workout: Workout, from: string, to: string, swap = false): Workout {
  return { ...workout, exercises: workout.exercises.map((log) => log.exerciseId === from ? { ...log, exerciseId: to } : swap && log.exerciseId === to ? { ...log, exerciseId: from } : log) };
}
