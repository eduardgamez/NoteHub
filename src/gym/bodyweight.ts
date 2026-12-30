import type { Workout, WorkoutSet } from '../types';

/** Part of the body each library exercise lifts, from published measurements. 0 means a hold or a twist, which adds no volume. */
const shares: Record<string, number> = {
  'x-dominadas': 1, 'x-dominadas-supinas': 1, 'x-fondos-en-paralelas': 1,
  'x-fondos-en-banco': .68, 'x-hiperextensiones': .68, 'x-flexiones': .64, 'x-puente-de-gluteos': .5, 'x-crunch': .4,
  'x-elevacion-de-piernas-colgado': .32, 'x-elevacion-de-piernas-en-paralelas': .32, 'x-plancha': 0, 'x-giros-rusos': 0,
};
/** Undefined for exercises that do not move the body; for the rest, the weight of a set is only what is added to it. */
export const bodyShare = (exerciseId: string): number | undefined => shares[exerciseId];

/** Kilograms moved in a set. Workouts without a body weight count only the added weight, as they always did. */
export const setVolume = (exerciseId: string, set: Pick<WorkoutSet, 'weight' | 'reps'>, bodyweight = 0) => (set.weight + (shares[exerciseId] ?? 0) * bodyweight) * set.reps;

/** The body weight of the latest workout that has one, to fill in the next. */
export function lastBodyweight(workouts: Workout[]) {
  return workouts.filter((workout) => workout.bodyweight).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]?.bodyweight;
}
