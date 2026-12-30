import { t } from '../i18n';
import { exerciseFigure } from '../gym/figures';
import { useGymDraft } from '../gym/draft';
import { DEFAULT_REST } from '../gym/workout';
import type { Exercise, Workout } from '../types';
import { nativeBridge, type NativeAction } from './bridge';

export interface NativeSet { id: string; exerciseId: string; exercise: string; number: number; total: number; weight: number; reps: number; rest: number }
export interface NativeWorkout { id: string; title: string; startedAt: number; restUntil?: number; sets: NativeSet[]; images: Record<string, string> }

/** Sets still to do, in order. The widget needs all of them to move on by itself with the app asleep. */
export function pendingSets(workout: Workout, exercises: Exercise[]): NativeSet[] {
  const names = new Map(exercises.map((exercise) => [exercise.id, exercise.name]));
  return workout.exercises.flatMap((log) => log.sets.map((set, index) => ({ set, id: set.id, exerciseId: log.exerciseId, exercise: names.get(log.exerciseId) ?? t('Ejercicio'), number: index + 1, total: log.sets.length, weight: set.weight, reps: set.reps, rest: log.restSeconds ?? DEFAULT_REST })))
    .filter((item) => !item.set.completed && item.reps > 0).map(({ set: _set, ...item }) => item);
}

/** A tick made on the widget. Repeating it changes nothing. */
export function applyWorkoutAction(action: NativeAction, now = Date.now()) {
  const { workout, setWorkout, rest } = useGymDraft.getState();
  if (!workout || action.targetId !== `workout:${workout.id}`) return;
  const log = workout.exercises.find((item) => item.sets.some((set) => set.id === action.itemId));
  if (!log || log.sets.find((set) => set.id === action.itemId)!.completed) return;
  setWorkout({ ...workout, exercises: workout.exercises.map((item) => item === log ? { ...log, sets: log.sets.map((set) => set.id === action.itemId ? { ...set, completed: true } : set) } : item) });
  const total = log.restSeconds ?? DEFAULT_REST;
  rest(Math.round(total - (now / 1000 - (action.at ?? now / 1000))), total);
}

// A Live Activity may carry 4 KB at most, so its picture is a thumbnail of about 2 KB.
const PICTURE = 84, PICTURE_LIMIT = 2400;
const pictures = new Map<string, Promise<string | undefined>>();
function picture(exercise: Exercise): Promise<string | undefined> {
  const source = exerciseFigure(exercise)?.still;
  if (!source) return Promise.resolve(undefined);
  if (!pictures.has(source)) pictures.set(source, new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = PICTURE;
      const context = canvas.getContext('2d');
      if (!context) { resolve(undefined); return; }
      const scale = Math.min(PICTURE / image.naturalWidth, PICTURE / image.naturalHeight), width = image.naturalWidth * scale, height = image.naturalHeight * scale;
      context.fillStyle = '#fff'; context.fillRect(0, 0, PICTURE, PICTURE);
      context.drawImage(image, (PICTURE - width) / 2, (PICTURE - height) / 2, width, height);
      resolve([.6, .45, .3].map((quality) => canvas.toDataURL('image/jpeg', quality).split(',')[1]).find((data) => data && data.length <= PICTURE_LIMIT));
    };
    image.onerror = () => resolve(undefined);
    image.src = source;
  }));
  return pictures.get(source)!;
}

let sent = '';
export async function syncWorkout(exercises: Exercise[]) {
  const { workout, restUntil } = useGymDraft.getState();
  let next: NativeWorkout | undefined;
  if (workout) {
    const sets = pendingSets(workout, exercises), images: Record<string, string> = {};
    for (const id of new Set(sets.map((set) => set.exerciseId))) {
      const exercise = exercises.find((item) => item.id === id), image = exercise && await picture(exercise);
      if (image) images[id] = image;
    }
    next = { id: workout.id, title: workout.title, startedAt: new Date(workout.startedAt).getTime() / 1000, ...(restUntil > Date.now() ? { restUntil: restUntil / 1000 } : {}), sets, images };
  }
  const key = JSON.stringify(next ?? null);
  if (key === sent) return;
  await nativeBridge.syncWorkout(next ? { workout: next } : {});
  sent = key;
}
/** After coming back to the app, the widget may have moved on without it. */
export function forgetWorkoutSync() { sent = ''; }
