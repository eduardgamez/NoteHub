import type { WorkoutSet } from '../../types';
import { parseCsv } from './csv';
import { hevy } from './hevy';

export interface ImportedExercise { name: string; superset?: number; notes?: string; sets: Array<Omit<WorkoutSet, 'id' | 'completed'>> }
export interface ImportedWorkout { title: string; start: Date; end?: Date; notes?: string; exercises: ImportedExercise[] }
export interface ImportedFile { format: { id: string; name: string }; workouts: ImportedWorkout[]; /** Rows without a date, an exercise or any value. */ skipped: number }
/** How one app writes its workouts. The rest of the import does not depend on the app. */
export interface WorkoutFormat {
  id: string;
  name: string;
  matches: (header: string[]) => boolean;
  read: (header: string[], rows: string[][]) => { workouts: ImportedWorkout[]; skipped: number };
}

/** To accept another app, add its format here. */
const formats: WorkoutFormat[] = [hevy];

export function readWorkouts(text: string): ImportedFile | undefined {
  const [first, ...rows] = parseCsv(text);
  const header = first?.map((name) => name.trim().toLowerCase()) ?? [];
  const format = formats.find((item) => item.matches(header));
  return format && { format, ...format.read(header, rows) };
}
