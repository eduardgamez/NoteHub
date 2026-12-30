import { t } from '../../i18n';
import type { Exercise, Workout, WorkoutExerciseLog } from '../../types';
import { exerciseId, exerciseKey } from '../catalog';
import { equipmentOf, recognize } from './exerciseNames';
import type { ImportedFile, ImportedWorkout } from './formats';

/** Where each name of the file goes: an exercise, or undefined to create it. */
export type Pairing = Map<string, string | undefined>;
export interface ImportPlan { file: ImportedFile; workouts: Array<ImportedWorkout & { id: string }>; /** Already in the app. */ repeated: number; /** Names in the new workouts, most used first. */ names: Array<{ name: string; sets: number; known?: string }> }

const minute = (date: Date) => Math.floor(date.getTime() / 60000);
const two = (value: number) => String(value).padStart(2, '0');

/** What a file would add. A workout that starts in the same minute as a saved one is that same workout. */
export function planImport(file: ImportedFile, workouts: Workout[], exercises: Exercise[]): ImportPlan {
  const ids = new Set(workouts.map((workout) => workout.id)), minutes = new Set(workouts.map((workout) => minute(new Date(workout.startedAt))));
  const used = new Map<string, number>(), sets = new Map<string, number>();
  const fresh = file.workouts.flatMap((workout) => {
    // The clock as written in the file, so the id is the same on every device and in every time zone.
    const { start } = workout, stem = `${file.format.id}-${start.getFullYear()}${two(start.getMonth() + 1)}${two(start.getDate())}-${two(start.getHours())}${two(start.getMinutes())}`;
    const turn = (used.get(stem) ?? 0) + 1; used.set(stem, turn);
    const id = turn > 1 ? `${stem}-${turn}` : stem;
    if (ids.has(id) || minutes.has(minute(start))) return [];
    for (const log of workout.exercises) sets.set(log.name, (sets.get(log.name) ?? 0) + log.sets.length);
    return [{ ...workout, id }];
  });
  const names = [...sets].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, sets: count, known: recognize(name, exercises) }));
  return { file, workouts: fresh, repeated: file.workouts.length - fresh.length, names };
}

/** The records an import saves: the workouts, and the exercises that are new or have learnt a name. */
export function applyPlan(plan: ImportPlan, pairing: Pairing, exercises: Exercise[]): { workouts: Workout[]; exercises: Exercise[] } {
  const byId = new Map(exercises.map((exercise) => [exercise.id, exercise]));
  const changed = new Map<string, Exercise>();
  const save = (exercise: Exercise) => { byId.set(exercise.id, exercise); changed.set(exercise.id, exercise); };
  const target = new Map<string, string>();
  for (const { name, known } of plan.names) {
    const id = pairing.has(name) ? pairing.get(name) : known;
    if (!id) {
      const wanted = exerciseKey(name) ? exerciseId(name) : crypto.randomUUID();
      // The same name with other capitals is the same new exercise; one already in use is not.
      const created = changed.get(wanted) ?? { id: byId.has(wanted) ? crypto.randomUUID() : wanted, name, category: 'Otro', equipment: equipmentOf(name) };
      save(created); target.set(name, created.id);
      if (known) forget(name, created.id);
      continue;
    }
    target.set(name, id);
    if (id === known) continue;
    forget(name, id);
    // Remembered for the next file.
    const exercise = byId.get(id)!;
    save({ ...exercise, importNames: [...exercise.importNames ?? [], name] });
  }
  function forget(name: string, except: string) {
    for (const exercise of [...byId.values()]) if (exercise.id !== except && exercise.importNames?.some((item) => exerciseKey(item) === exerciseKey(name))) save({ ...exercise, importNames: exercise.importNames.filter((item) => exerciseKey(item) !== exerciseKey(name)) });
  }
  const workouts = plan.workouts.map(({ id, title, start, end, notes, exercises: logs }): Workout => {
    // A workout holds each exercise once, so repeated ones join their sets.
    const merged = new Map<string, WorkoutExerciseLog>();
    let count = 0;
    for (const log of logs) {
      const exercise = target.get(log.name)!, before = merged.get(exercise);
      const sets = log.sets.map((set) => ({ ...set, id: `${id}-${++count}`, completed: true }));
      if (!before) { merged.set(exercise, { exerciseId: exercise, ...(log.superset != null ? { superset: log.superset } : {}), ...(log.notes ? { notes: log.notes } : {}), sets }); continue; }
      before.sets.push(...sets);
      if (log.notes && !before.notes?.includes(log.notes)) before.notes = before.notes ? `${before.notes} · ${log.notes}` : log.notes;
    }
    return { id, title: title || t('Entrenamiento libre'), startedAt: start.toISOString(), ...(end ? { endedAt: end.toISOString() } : {}), ...(notes ? { notes } : {}), exercises: [...merged.values()] };
  });
  return { workouts, exercises: [...changed.values()] };
}
