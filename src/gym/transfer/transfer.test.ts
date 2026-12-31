import { describe, expect, it } from 'vitest';
import type { Exercise, Workout } from '../../types';
import { allExercises } from '../catalog';
import { listed, recognize } from './exerciseNames';
import { readWorkouts } from './formats';
import { hevyCsv, hevyDate } from './hevy';
import { applyPlan, planImport } from './plan';

// Invented workouts, written the way Hevy does.
const header = '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"';
const csv = [header,
  '"torso","3 dic 2026, 18:05","3 dic 2026, 19:10","Con prisa, ""casi"" entero\nfin","Press de Banca (Barra)",0,"Agarre medio",0,"warmup",20,12,,,',
  '"torso","3 dic 2026, 18:05","3 dic 2026, 19:10","Con prisa, ""casi"" entero\nfin","Press de Banca (Barra)",0,"Agarre medio",1,"normal",62.5,8,,,8.5',
  '"torso","3 dic 2026, 18:05","3 dic 2026, 19:10","Con prisa, ""casi"" entero\nfin","Remo Marciano (Cable)",0,"",0,"dropset",30,12,,,',
  '"torso","3 dic 2026, 18:05","3 dic 2026, 19:10","Con prisa, ""casi"" entero\nfin","Plancha",,"",0,"normal",,,,60,',
  '"torso","3 dic 2026, 18:05","3 dic 2026, 19:10","Con prisa, ""casi"" entero\nfin","Press de Banca (Barra)",,"Otra vez",0,"failure",50,10,,,10',
  '"libre","1 ene 2026, 09:00","1 ene 2026, 09:00","","Dominada Supina",,"",0,"normal",,9,,,',
  '"libre","1 ene 2026, 09:00","1 ene 2026, 09:00","","Dominada Supina",,"",1,"normal",,,,,', ''].join('\n');
const read = (text = csv) => readWorkouts(text)!;
const library = allExercises([]);
const run = (workouts: Workout[] = [], pairing = new Map<string, string | undefined>(), exercises = library) => applyPlan(planImport(read(), workouts, exercises), pairing, exercises);

describe('Hevy file', () => {
  it('keeps sessions, sets, supersets, notes, RPE and time', () => {
    const { workouts } = run();
    expect(workouts.map(({ title, notes, startedAt, endedAt }) => ({ title, notes, startedAt, endedAt }))).toEqual([
      { title: 'torso', notes: 'Con prisa, "casi" entero\nfin', startedAt: new Date(2026, 11, 3, 18, 5).toISOString(), endedAt: new Date(2026, 11, 3, 19, 10).toISOString() },
      { title: 'libre', notes: undefined, startedAt: new Date(2026, 0, 1, 9, 0).toISOString(), endedAt: undefined },
    ]);
    expect(workouts[0].exercises.map((log) => ({ ...log, sets: log.sets.map((set) => ({ ...set, id: '' })) }))).toEqual([
      { exerciseId: 'x-press-de-banca', superset: 0, notes: 'Agarre medio', sets: [
        { id: '', weight: 20, reps: 12, completed: true, type: 'warmup' }, { id: '', weight: 62.5, reps: 8, rir: 1.5, completed: true }] },
      { exerciseId: 'x-remo-marciano-cable', superset: 0, sets: [{ id: '', weight: 30, reps: 12, completed: true, type: 'drop' }] },
      { exerciseId: 'x-plancha', sets: [{ id: '', weight: 0, reps: 0, completed: true, metrics: { duration_seconds: 60 } }] },
      // Repeated later in the workout, on its own.
      { exerciseId: 'x-press-de-banca', notes: 'Otra vez', sets: [{ id: '', weight: 50, reps: 10, rir: 0, completed: true, type: 'failure' }] },
    ]);
    const ids = workouts.flatMap((workout) => workout.exercises.flatMap((log) => log.sets.map((set) => set.id)));
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('keeps apart an exercise repeated right after itself', () => {
    const row = (index: number, weight: number) => `"x","3 dic 2026, 18:05","","","Plancha",,"",${index},"normal",${weight},8,,,`;
    expect(read([header, row(0, 1), row(1, 2), row(0, 3)].join('\n')).workouts[0].exercises.map((log) => log.sets.map((set) => set.weight))).toEqual([[1, 2], [3]]);
  });
  it('skips rows without data and says how many', () => expect(read().skipped).toBe(1));
  it('refuses other files', () => { expect(readWorkouts('a,b\n1,2')).toBeUndefined(); expect(readWorkouts('')).toBeUndefined(); });
  it('reads pounds and miles, semicolons and decimal commas', () => {
    const text = 'title;start_time;end_time;exercise_title;set_index;weight_lbs;reps;distance_miles\r\nx;28 Mar 2026, 5:29 PM;;Squat;0;100,5;5;1\r\n';
    expect(read(text).workouts[0]).toMatchObject({ start: new Date(2026, 2, 28, 17, 29), exercises: [{ sets: [{ weight: 45.59, reps: 5, metrics: { distance_km: 1.61 } }] }] });
  });
  it('understands dates in Spanish and English, and no invented ones', () => {
    expect(hevyDate('9 sept 2026, 07:03')).toEqual(new Date(2026, 8, 9, 7, 3));
    expect(hevyDate('9 Aug 2026, 07:03')).toEqual(new Date(2026, 7, 9, 7, 3));
    for (const text of ['31 feb 2026, 10:00', '3 foo 2026, 10:00', 'ayer', '']) expect(hevyDate(text)).toBeUndefined();
  });
});

describe('import', () => {
  it('adds nothing the second time, even if a workout was renamed or moved', () => {
    const { workouts } = run();
    expect(planImport(read(), workouts, library)).toMatchObject({ workouts: [], repeated: 2, names: [] });
    const moved = workouts.map((workout) => ({ ...workout, title: 'otro', startedAt: '2020-01-01T10:00:00.000Z' }));
    expect(planImport(read(), moved, library).repeated).toBe(2);
  });
  it('finds what was exported from here already in place', () => {
    const { workouts } = run();
    const own = workouts.map((workout, index) => ({ ...workout, id: `own-${index}` }));
    expect(planImport(readWorkouts(hevyCsv(own, library))!, own, library).repeated).toBe(2);
  });
  it('remembers the exercise the user chose, and follows a later change', () => {
    const name = 'Remo Marciano (Cable)';
    const first = run([], new Map([[name, 'x-remo-en-maquina']]));
    expect(first.exercises).toEqual([expect.objectContaining({ id: 'x-remo-en-maquina', importNames: [name] })]);
    const later = allExercises(first.exercises);
    expect(recognize(name, later)).toBe('x-remo-en-maquina');
    const second = run([], new Map([[name, 'x-remo-en-t']]), later);
    const after = allExercises(second.exercises);
    expect(recognize(name, after)).toBe('x-remo-en-t');
    expect(after.filter((exercise) => exercise.importNames?.length)).toHaveLength(1);
  });
  it('keeps the old starter exercise that already holds the data', () => {
    const saved: Exercise = { id: 'lateral-raise', name: 'Lateral raise', category: 'Hombros', equipment: 'Mancuernas' };
    expect(recognize('Elevación Lateral (Mancuerna)', allExercises([saved]))).toBe('lateral-raise');
  });
});

it('recognizes the names of Hevy only when the equipment agrees', () => {
  const names: Array<[string, string | undefined]> = [
    ['Aperturas (Máquina)', 'Aperturas en máquina'], ['Mariposa (Pec Deck)', 'Pec deck'], ['Press de Banca Inclinado (Barra)', 'Press de banca inclinado'], ['Press de Banca (Mancuerna)', 'Press con mancuernas'],
    ['Extensión de tríceps por encima de la cabeza (cable)', 'Extensión sobre la cabeza en polea'], ['Elevación Lateral a un Brazo (Cable)', 'Elevaciones laterales en polea'], ['Jalón de Tríceps en Polea', 'Tríceps en polea con barra'],
    ['Sentadilla (Barra)', 'Sentadilla'], ['Sentadilla (Máquina)', 'Sentadilla hack'], ['Extensión de Pierna', 'Extensión de cuádriceps'], ['Curl de Piernas Acostado (Máquina)', 'Curl femoral tumbado'],
    ['Elevación de Gemelos de Pie (Máquina Smith)', 'Gemelos en Smith'], ['Press de Pantorrilla (Máquina)', 'Gemelos en prensa'], ['Levantamiento de Piernas en Barra', 'Elevación de piernas en barra'],
    ['Dominada Supina', 'Dominadas de bíceps'], ['Dominadas de espalda', 'Dominadas de espalda'], ['Dominadas de bíceps', 'Dominadas de bíceps'], ['Curl de Bíceps (Barra)', 'Curl con barra'], ['Bench Press (Barbell)', 'Press de banca'], ['Lat Pulldown (Cable)', 'Jalón al pecho'],
    ['Sentadilla (Máquina Smith)', undefined], ['Dominada (Asistida)', undefined], ['Pull Up (Assisted)', undefined], ['Press de Banca (Máquina Smith)', undefined], ['Remo (Banda)', undefined],
  ];
  expect(names.map(([name]) => [name, library.find((exercise) => exercise.id === recognize(name, library))?.name])).toEqual(names);
});

it('lists other names only for exercises of the library', () => expect([...listed].filter(([, id]) => !id)).toEqual([]));

it('writes the same rows it read', () => {
  const { workouts, exercises } = run();
  const lines = hevyCsv(workouts, allExercises(exercises)).split('\n');
  expect(lines[0]).toBe(header);
  expect(hevyCsv(workouts, allExercises(exercises))).toContain('"Con prisa, ""casi"" entero\nfin","Press de banca",0,"Agarre medio",1,"normal",62.5,8,,,8.5');
  expect(lines.at(-2)).toBe('"libre","1 ene 2026, 09:00","1 ene 2026, 09:00","","Dominadas de bíceps",,"",0,"normal",,9,,,');
  const again = applyPlan(planImport(readWorkouts(hevyCsv(workouts, allExercises(exercises)))!, [], allExercises(exercises)), new Map(), allExercises(exercises));
  const values = (items: Workout[]) => JSON.parse(JSON.stringify(items, (key, value) => key === 'sets' ? value.map((set: object) => ({ ...set, id: '' })) : value));
  expect(values(again.workouts)).toEqual(values(workouts));
});
