import { language } from '../../i18n';
import type { Exercise, Workout, WorkoutSet, WorkoutSetType } from '../../types';
import { csvRow } from './csv';
import type { ImportedWorkout, WorkoutFormat } from './formats';

const columns = ['title', 'start_time', 'end_time', 'description', 'exercise_title', 'superset_id', 'exercise_notes', 'set_index', 'set_type', 'weight_kg', 'reps', 'distance_km', 'duration_seconds', 'rpe'];
const months = {
  es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};
const setTypes: Record<string, WorkoutSetType> = { warmup: 'warmup', failure: 'failure', dropset: 'drop', drop: 'drop' };
const typeNames: Record<WorkoutSetType, string> = { warmup: 'warmup', failure: 'failure', drop: 'dropset' };

/** "30 dic 2026, 15:30", in Spanish or English, on the user's own clock. */
export function hevyDate(text: string): Date | undefined {
  const match = /^(\d{1,2}) ([a-z]{3})[a-z]*\.? (\d{4}),? (\d{1,2}):(\d{2})(?::\d{2})?(?: ?([ap])\.?m\.?)?$/i.exec(text.trim());
  if (!match) return undefined;
  const name = match[2].toLowerCase();
  const month = Math.max(months.es.indexOf(name), months.en.findIndex((item) => item.toLowerCase() === name));
  const day = Number(match[1]), minute = Number(match[5]);
  const hour = match[6] ? Number(match[4]) % 12 + (match[6].toLowerCase() === 'p' ? 12 : 0) : Number(match[4]);
  if (month < 0 || hour > 23 || minute > 59) return undefined;
  const date = new Date(Number(match[3]), month, day, hour, minute);
  return date.getDate() === day ? date : undefined;
}
const dateText = (iso: string) => {
  const date = new Date(iso), two = (value: number) => String(value).padStart(2, '0');
  return `${date.getDate()} ${months[language][date.getMonth()]} ${date.getFullYear()}, ${two(date.getHours())}:${two(date.getMinutes())}`;
};
const round = (value: number) => Math.round(value * 100) / 100;

function read(header: string[], rows: string[][]) {
  const at = new Map(header.map((name, index) => [name, index]));
  const workouts = new Map<string, ImportedWorkout>();
  let skipped = 0, before = -1;
  for (const row of rows) {
    const text = (name: string) => row[at.get(name) ?? -1]?.trim() ?? '';
    const number = (name: string, scale = 1) => { const raw = text(name), value = Number(raw.replace(',', '.')); return raw && Number.isFinite(value) && value >= 0 ? value * scale : undefined; };
    const start = hevyDate(text('start_time')), exercise = text('exercise_title');
    const weight = number('weight_kg') ?? number('weight_lbs', .45359237), reps = number('reps');
    const distance = number('distance_km') ?? number('distance_miles', 1.609344), duration = number('duration_seconds');
    if (!start || !exercise || !(weight || reps || distance || duration)) { skipped++; continue; }

    const key = [text('start_time'), text('end_time'), text('title')].join('\n');
    let workout = workouts.get(key);
    if (!workout) {
      const end = hevyDate(text('end_time'));
      workout = { title: text('title'), start, ...(end && end > start ? { end } : {}), ...(text('description') ? { notes: text('description') } : {}), exercises: [] };
      workouts.set(key, workout);
    }
    const superset = /^\d+$/.test(text('superset_id')) ? Number(text('superset_id')) : undefined;
    let log = workout.exercises.at(-1);
    // The numbers of the sets start again when the same exercise is repeated right after.
    const index = number('set_index') ?? before + 1;
    if (log?.name !== exercise || log.superset !== superset || index < before) {
      log = { name: exercise, ...(superset != null ? { superset } : {}), ...(text('exercise_notes') ? { notes: text('exercise_notes') } : {}), sets: [] };
      workout.exercises.push(log);
    }
    before = index;
    const type = setTypes[text('set_type').toLowerCase().replace(/[^a-z]/g, '')], rpe = number('rpe');
    const metrics = { ...(distance ? { distance_km: round(distance) } : {}), ...(duration ? { duration_seconds: duration } : {}) };
    log.sets.push({ weight: round(weight ?? 0), reps: Math.floor(reps ?? 0), ...(rpe && rpe <= 10 ? { rir: 10 - rpe } : {}), ...(type ? { type } : {}), ...(Object.keys(metrics).length ? { metrics } : {}) });
  }
  return { workouts: [...workouts.values()], skipped };
}

const setValues = (set: WorkoutSet) => [set.type ? typeNames[set.type] : 'normal', set.weight || undefined, set.reps || undefined, set.metrics?.distance_km, set.metrics?.duration_seconds, set.rir == null ? undefined : 10 - set.rir];

/** One row per completed set, newest workout first, as Hevy writes it. */
export function hevyCsv(workouts: Workout[], exercises: Exercise[]) {
  const names = new Map(exercises.map((exercise) => [exercise.id, exercise.name]));
  const rows = [...workouts].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).flatMap((workout) => workout.exercises.flatMap((log) => log.sets.filter((set) => set.completed).map((set, index) => csvRow([
    workout.title, dateText(workout.startedAt), dateText(workout.endedAt ?? workout.startedAt), workout.notes ?? '',
    names.get(log.exerciseId) ?? log.exerciseId, log.superset, log.notes ?? '', index, ...setValues(set),
  ]))));
  return `${[csvRow(columns), ...rows].join('\n')}\n`;
}

export const hevy: WorkoutFormat = { id: 'hevy', name: 'Hevy', matches: (header) => ['start_time', 'exercise_title', 'set_index'].every((name) => header.includes(name)), read };
