import { locale, t } from '../i18n';
import { lastBodyweight, setVolume } from '../gym/bodyweight';
import { allExercises, exerciseId, exerciseKey as key, gymLabel, libraryId } from '../gym/catalog';
import { recognize } from '../gym/transfer/exerciseNames';
import { completedSets, moveExercise, newWorkout, oneRepMax, turnOf, workoutMinutes, workoutVolume } from '../gym/workout';
import type { Exercise, Routine, RoutineExercise, Workout, WorkoutExerciseLog, WorkoutSet, WorkoutSetType, WorkspaceStateData } from '../types';
import { localISO } from './currentTime';
import type { AIContextItem, ProviderProposal } from './provider';

// The whole gym is already in memory, so the AI queries it like a table of completed sets instead of reading every workout.
type GymData = Pick<WorkspaceStateData, 'exercises' | 'routines' | 'workouts'>;
type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields => value && typeof value === 'object' && !Array.isArray(value) ? value as Fields : {};
const num = (value: number) => String(Math.round(value * 10) / 10);
const localDay = (iso: string) => localISO(new Date(iso)).slice(0, 10);
const newestFirst = (workouts: Workout[]) => [...workouts].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
const setMarks: Record<WorkoutSetType, string> = { warmup: 'warmup ', failure: 'failure ', drop: 'drop ' };
const setLine = (set: WorkoutSet) => `${set.type ? setMarks[set.type] : ''}${num(set.weight)}×${set.reps}${set.rir != null ? ` RIR${set.rir}` : ''}${set.metrics?.duration_seconds ? ` ${set.metrics.duration_seconds}s` : ''}${set.metrics?.distance_km ? ` ${set.metrics.distance_km}km` : ''}${set.completed ? '' : ' (not done)'}`;
const nameOf = (exercises: Exercise[], id: string) => exercises.find((exercise) => exercise.id === id)?.name ?? id;

function workoutText(workout: Workout, exercises: Exercise[]) {
  const logs = workout.exercises.map((log) => `- ${nameOf(exercises, log.exerciseId)}: ${log.sets.map(setLine).join(', ')}${log.restSeconds != null ? ` · rest ${log.restSeconds}s` : ''}${log.superset != null ? ` · superset ${log.superset}` : ''}${log.notes ? ` · notes: ${log.notes}` : ''}`);
  return `workout ${workout.id} · ${JSON.stringify(workout.title)} · ${localISO(new Date(workout.startedAt))}${workout.endedAt ? ` · ${workoutMinutes(workout)} min` : ''} · ${num(workoutVolume(workout))} kg${workout.bodyweight ? ` · bodyweight ${num(workout.bodyweight)} kg` : ''}${workout.routineId ? ` · routine=${workout.routineId}` : ''}${workout.notes ? ` · notes: ${workout.notes}` : ''}\n${logs.join('\n')}`;
}

/** What the AI sees first: every routine, the exercise library and which data exists, without the history itself. */
export function gymOverview(data: GymData, active: Workout | null = null): AIContextItem {
  const exercises = allExercises(data.exercises);
  const used = new Map<string, { sessions: number; last: string }>();
  for (const workout of newestFirst(data.workouts)) for (const id of new Set(workout.exercises.filter((log) => log.sets.some((set) => set.completed)).map((log) => log.exerciseId))) {
    const entry = used.get(id);
    if (entry) entry.sessions++; else used.set(id, { sessions: 1, last: localDay(workout.startedAt) });
  }
  const muscles = new Map<string, string[]>();
  exercises.forEach((exercise) => { const muscle = gymLabel(exercise.category); muscles.set(muscle, [...(muscles.get(muscle) ?? []), exercise.name]); });
  const recent = newestFirst(data.workouts);
  return { id: 'gym-overview', type: 'gym-overview', content: [
    `Session in progress: ${active ? workoutText(active, exercises) : 'none'}`,
    `Routines (${data.routines.length}):`,
    ...data.routines.map((routine) => `routine ${routine.id} ${JSON.stringify(routine.name)}: ${routine.exercises.map((item) => `${nameOf(exercises, item.exerciseId)} ${item.targetSets} sets${item.restSeconds != null ? ` rest ${item.restSeconds}s` : ''}`).join('; ') || '(empty)'}`),
    `Saved workouts: ${recent.length}${recent.length ? `, from ${localDay(recent.at(-1)!.startedAt)} to ${localDay(recent[0].startedAt)}. Latest:` : ''}`,
    ...recent.slice(0, 5).map((workout) => `workout ${workout.id} · ${localDay(workout.startedAt)} · ${JSON.stringify(workout.title)} · ${completedSets(workout).length} sets · ${num(workoutVolume(workout))} kg`),
    `Exercises with history (sessions, last): ${[...used].map(([id, entry]) => `${nameOf(exercises, id)} (${entry.sessions}, ${entry.last})`).join('; ') || 'none'}`,
    ...exercises.filter((exercise) => exercise.importNames?.length).map((exercise) => `Imports from other apps take ${exercise.importNames!.map((name) => JSON.stringify(name)).join(', ')} as ${exercise.name} (chosen by the user)`),
    'Exercise library by muscle:',
    ...[...muscles].map(([muscle, names]) => `${muscle}: ${names.join('; ')}`),
  ].join('\n') };
}

const list = (value: unknown) => (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === 'string' && Boolean(item.trim()));
const words = (text: string) => key(text).split('-').filter((word) => word && !['de', 'con', 'en', 'la', 'el', 'al'].includes(word));

/** An exact name or ID wins; otherwise every exercise containing all the words. */
function findExercises(exercises: Exercise[], text: string) {
  const exact = exercises.filter((exercise) => exercise.id === text || key(exercise.name) === key(text));
  if (exact.length) return exact;
  const known = exercises.filter((exercise) => exercise.id === libraryId(text));
  if (known.length) return known;
  const wanted = words(text);
  return wanted.length ? exercises.filter((exercise) => { const name = words(exercise.name); return wanted.every((word) => name.includes(word)); }) : [];
}

const GROUPS = ['week', 'month', 'exercise', 'muscle', 'routine'];
const VIEWS = ['progress', 'workouts', 'totals', 'records'];

function runQuery(data: GymData, query: Fields): { text: string; workoutIds: string[] } {
  const refuse = (text: string) => ({ text, workoutIds: [] });
  const view = query.view;
  if (typeof view !== 'string' || !VIEWS.includes(view)) return refuse(`Unknown view. Use one of: ${VIEWS.join(', ')}.`);
  const group = query.groupBy;
  if (group !== undefined && (typeof group !== 'string' || !GROUPS.includes(group) || view === 'progress' && !['week', 'month'].includes(group))) return refuse('Unsupported groupBy for this view.');
  for (const field of ['from', 'to']) if (query[field] !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(query[field]))) return refuse(`"${field}" must be YYYY-MM-DD.`);

  const exercises = allExercises(data.exercises);
  const byId = new Map(exercises.map((exercise) => [exercise.id, exercise]));
  const wanted = list(query.exercise);
  const muscles = list(query.muscle).map(key);
  if (view === 'progress' && !wanted.length && !muscles.length) return refuse('"progress" needs exercise or muscle.');
  const missing = wanted.filter((text) => !findExercises(exercises, text).length);
  const ids = wanted.length ? new Set(wanted.flatMap((text) => findExercises(exercises, text).map((exercise) => exercise.id))) : null;
  const muscleOf = (id: string) => gymLabel(byId.get(id)?.category ?? 'Otro');
  const chosen = (id: string) => (!ids || ids.has(id)) && (!muscles.length || muscles.includes(key(muscleOf(id))));

  const workoutIds = list(query.workoutId);
  const routines = list(query.routine).flatMap((text) => [text, key(text), ...data.routines.filter((routine) => key(routine.name) === key(text)).map((routine) => routine.id)]);
  const filtered = Boolean(ids || muscles.length);
  const workouts = newestFirst(data.workouts).filter((workout) => {
    const day = localDay(workout.startedAt);
    return (query.from === undefined || day >= String(query.from)) && (query.to === undefined || day <= String(query.to))
      && (!workoutIds.length || workoutIds.includes(workout.id))
      && (!routines.length || routines.includes(workout.routineId ?? '') || routines.includes(key(workout.title)))
      && (!filtered || workout.exercises.some((log) => chosen(log.exerciseId)));
  });
  const limit = Math.min(200, Math.max(1, Math.floor(Number(query.limit)) || (view === 'workouts' ? 10 : 60)));
  const rows = workouts.flatMap((workout) => workout.exercises.filter((log) => chosen(log.exerciseId)).map((log) => ({ workout, id: log.exerciseId, sets: log.sets.filter((set) => set.completed) })).filter((row) => row.sets.length));
  const weekOf = (day: string) => { const date = new Date(`${day}T12:00:00`); date.setDate(date.getDate() - (date.getDay() + 6) % 7); return localISO(date).slice(0, 10); };
  const period = (workout: Workout) => { const day = localDay(workout.startedAt); return group === 'month' ? day.slice(0, 7) : weekOf(day); };
  const summary = (items: typeof rows) => {
    const sets = items.flatMap((row) => row.sets), working = sets.filter((set) => set.type !== 'warmup');
    return { sets, top: Math.max(0, ...working.map((set) => set.weight)), max: Math.max(0, ...working.map(oneRepMax)), volume: items.reduce((total, row) => total + row.sets.reduce((sum, set) => sum + setVolume(row.id, set, row.workout.bodyweight), 0), 0), reps: sets.reduce((sum, set) => sum + set.reps, 0), sessions: new Set(items.map((row) => row.workout.id)).size };
  };
  const grouped = (by: (row: typeof rows[number]) => string) => { const groups = new Map<string, typeof rows>(); rows.forEach((row) => { const name = by(row); groups.set(name, [...(groups.get(name) ?? []), row]); }); return [...groups]; };
  const note = missing.length ? `No exercise in the library matches: ${missing.join(', ')}.\n` : '';
  const answer = (header: string, lines: string[], ids: string[] = []) => ({ text: `${note}${header}\n${lines.slice(0, limit).join('\n') || '(no matching data)'}${lines.length > limit ? `\nShowing ${limit} of ${lines.length}; narrow the dates, group, or raise limit (max 200).` : ''}`, workoutIds: ids });

  if (view === 'workouts') return answer(`${workouts.length} workouts, newest first`, workouts.map((workout) => workoutText(workout, exercises)), workouts.slice(0, limit).map((workout) => workout.id));
  if (view === 'progress') {
    if (group) return answer(`${group === 'week' ? 'week starting' : 'month'} | exercise | sessions | sets | top kg | est. 1RM | volume kg`, grouped((row) => `${period(row.workout)} | ${nameOf(exercises, row.id)}`).map(([name, items]) => { const total = summary(items); return `${name} | ${total.sessions} | ${total.sets.length} | ${num(total.top)} | ${num(total.max)} | ${num(total.volume)}`; }));
    return answer('date | exercise | top kg | est. 1RM | volume kg | sets', rows.map((row) => { const total = summary([row]); return `${localDay(row.workout.startedAt)} | ${nameOf(exercises, row.id)} | ${num(total.top)} | ${num(total.max)} | ${num(total.volume)} | ${row.sets.map(setLine).join(', ')}`; }));
  }
  if (view === 'records') {
    // Of the sets with the most weight, the one with the most repetitions.
    const best = (items: typeof rows, value: (set: WorkoutSet) => number) => items.flatMap((row) => row.sets.filter((set) => set.type !== 'warmup').map((set) => ({ set, day: localDay(row.workout.startedAt), value: value(set) }))).reduce<{ set: WorkoutSet; day: string; value: number } | null>((top, item) => !top || item.value > top.value || item.value === top.value && item.set.reps >= top.set.reps ? item : top, null);
    return answer('exercise | heaviest set | best est. 1RM', grouped((row) => row.id).flatMap(([id, items]) => { const weight = best(items, (set) => set.weight), max = best(items, oneRepMax); return weight && max ? [`${nameOf(exercises, id)} | ${setLine(weight.set)} (${weight.day}) | ${num(max.value)} from ${setLine(max.set)} (${max.day})`] : []; }));
  }
  const names = new Map(data.routines.map((routine) => [routine.id, routine.name]));
  const by = (row: typeof rows[number]) => group === 'exercise' ? nameOf(exercises, row.id) : group === 'muscle' ? muscleOf(row.id) : group === 'routine' ? names.get(row.workout.routineId ?? '') ?? row.workout.title : period(row.workout);
  return answer(`${group === 'month' || group && group !== 'week' ? group : 'week starting'} | sessions | sets | reps | volume kg`, grouped(by).map(([name, items]) => { const total = summary(items); return `${name} | ${total.sessions} | ${total.sets.length} | ${total.reps} | ${num(total.volume)}`; }));
}

/** Answers the AI's queries and tells which workouts were supplied complete, the only ones it may edit. */
export function queryGym(data: GymData, queries: unknown[]): { items: AIContextItem[]; workoutIds: string[] } {
  const results = queries.map((query) => ({ query, ...runQuery(data, fields(query)) }));
  return { items: results.map(({ query, text }) => ({ id: JSON.stringify(query), type: 'gym-data', content: text })), workoutIds: results.flatMap((result) => result.workoutIds) };
}

export const isGymKind = (kind: string) => kind.startsWith('gym.');
/** Raised for the AI, which gets the chance to correct its proposal. */
export class GymProposalError extends Error {}

const kg = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 2 });
const typeNames: Record<WorkoutSetType, string> = { warmup: t('calentamiento'), failure: t('al fallo'), drop: t('drop set') };
const shownSet = (set: WorkoutSet, session: boolean) => `${kg(set.weight)} kg × ${set.reps}${set.rir != null ? ` RIR ${set.rir}` : ''}${set.type ? ` (${typeNames[set.type]})` : ''}${session && set.completed ? ' ✓' : !session && !set.completed ? t(' (sin hacer)') : ''}`;
const shownRoutine = (routine: Routine, exercises: Exercise[]) => [routine.name, ...routine.exercises.map((item) => `• ${nameOf(exercises, item.exerciseId)}: ${item.targetSets} ${item.targetSets === 1 ? t('serie') : t('series')}${item.restSeconds != null ? ` · ${t('descanso')} ${item.restSeconds} s` : ''}`)].join('\n');
const shownWorkout = (workout: Workout, exercises: Exercise[], session = false) => [
  `${workout.title}${session ? '' : ` · ${new Date(workout.startedAt).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })} · ${workoutMinutes(workout)} min`}${workout.bodyweight ? ` · ${t('Peso corporal')} ${kg(workout.bodyweight)} kg` : ''}`,
  ...workout.exercises.map((log) => `• ${nameOf(exercises, log.exerciseId)}: ${log.sets.map((set) => shownSet(set, session)).join(', ')}${log.restSeconds != null ? ` · ${t('descanso')} ${log.restSeconds} s` : ''}${log.notes ? ` · ${log.notes}` : ''}`),
  ...(workout.notes ? [workout.notes] : []),
].join('\n');

function text(value: unknown, name: string, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new GymProposalError(`${name} must be a non-empty text of at most ${max} characters.`);
  return value.trim();
}
function number(value: unknown, name: string, min: number, max: number, whole = true) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || whole && !Number.isInteger(value)) throw new GymProposalError(`${name} must be a ${whole ? 'whole ' : ''}number from ${min} to ${max}.`);
  return value;
}
function when(value: unknown, name: string) {
  // A date without a time is the user's day, not midnight in UTC.
  const date = typeof value === 'string' ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value) : new Date(NaN);
  if (Number.isNaN(date.getTime())) throw new GymProposalError(`${name} must be an ISO date.`);
  return date.toISOString();
}

export interface GymPayload extends Record<string, unknown> { expected?: string; routine?: Routine; workout?: Workout; exercises?: Exercise[]; targetId?: string; move?: { from: string; to: string; swap: boolean; workoutIds: string[] }; match?: { name: string; exerciseId: string; was?: string } }

/** Turns what the AI wrote into the exact records that approval will save, with a readable before and after. */
export function prepareGymProposal(data: GymData, proposal: ProviderProposal, options: { active: Workout | null; readWorkoutIds: Set<string> }): ProviderProposal & { payload: GymPayload } {
  const payload = fields(proposal.payload);
  const library = allExercises(data.exercises);
  const needed = new Map<string, Exercise>();
  const created: Exercise[] = [];
  const uses = (id: string) => data.workouts.reduce((count, workout) => count + Number(workout.exercises.some((log) => log.exerciseId === id)), 0);
  function create(name: string, source: Fields) {
    const id = key(name) ? exerciseId(name) : crypto.randomUUID();
    const exercise: Exercise = { id, name, category: text(source.muscle, 'muscle', 40), equipment: source.equipment === undefined ? 'Otro' : text(source.equipment, 'equipment', 40), ...(source.exerciseNotes === undefined ? {} : { notes: text(source.exerciseNotes, 'exerciseNotes', 1000) }) };
    created.push(exercise); library.push(exercise); needed.set(id, exercise);
    return exercise;
  }
  const lookup = (name: string) => library.filter((item) => item.id === name || key(item.name) === key(name) && key(name)).sort((a, b) => uses(b.id) - uses(a.id))[0] ?? library.find((item) => item.id === libraryId(name));
  const bodyweight = (fallback: number | undefined) => payload.bodyweight === undefined ? fallback : number(payload.bodyweight, 'bodyweight', 20, 400, false);
  function resolve(source: Fields) {
    const name = text(source.exercise, 'exercise', 80);
    const found = lookup(name);
    if (!found && source.muscle === undefined) throw new GymProposalError(`Exercise ${JSON.stringify(name)} is not in the library. Use an exact library name, or add "muscle" (and "equipment") to create it.`);
    const exercise = found ?? create(name, source);
    needed.set(exercise.id, exercise);
    return exercise.id;
  }
  function entries<T>(value: unknown, build: (source: Fields, id: string, turn: number) => T): T[] {
    if (!Array.isArray(value) || !value.length || value.length > 40) throw new GymProposalError('exercises must be a list of 1 to 40 exercises.');
    const found = value.map((item) => ({ source: fields(item), exerciseId: resolve(fields(item)) }));
    return found.map(({ source, exerciseId }, index) => build(source, exerciseId, turnOf(found, index)));
  }
  function logs(value: unknown, previous: Workout | null | undefined, completedByDefault: boolean): WorkoutExerciseLog[] {
    return entries(value, (source, id, turn) => {
      // A repeated exercise keeps what its own turn had.
      const old = previous?.exercises.filter((log) => log.exerciseId === id)[turn];
      if (!Array.isArray(source.sets) || !source.sets.length || source.sets.length > 50) throw new GymProposalError('sets must be a list of 1 to 50 sets.');
      const rest = source.restSeconds === undefined ? old?.restSeconds : number(source.restSeconds, 'restSeconds', 0, 1800);
      const notes = typeof source.notes === 'string' ? source.notes.trim() : old?.notes;
      return { ...(old?.id ? { id: old.id } : {}), exerciseId: id, ...(old?.superset != null ? { superset: old.superset } : {}), ...(rest != null ? { restSeconds: rest } : {}), ...(notes ? { notes } : {}), sets: source.sets.map((item, index): WorkoutSet => {
        const set = fields(item), before = old?.sets[index];
        const type = set.type === undefined || set.type === null || set.type === 'normal' ? undefined : set.type;
        if (type !== undefined && type !== 'warmup' && type !== 'failure' && type !== 'drop') throw new GymProposalError('Set type must be warmup, failure or drop.');
        const completed = set.completed === undefined ? completedByDefault : set.completed === true;
        return { id: before?.id ?? crypto.randomUUID(), weight: number(set.weight, 'weight', 0, 2000, false), reps: number(set.reps, 'reps', completed && !before?.metrics ? 1 : 0, 999), completed, ...(completed && before?.completedAt ? { completedAt: before.completedAt } : {}), ...(set.rir == null ? {} : { rir: number(set.rir, 'rir', 0, 10, false) }), ...(type ? { type } : {}), ...(before?.metrics ? { metrics: before.metrics } : {}) };
      }) };
    });
  }
  const done = (before: string | undefined, after: string, result: GymPayload) => ({
    ...proposal, before, after: [after, ...(created.length && proposal.kind !== 'gym.exercise.create' ? [t`Ejercicios nuevos: ${created.map((item) => `${item.name} (${item.category})`).join(', ')}`] : [])].join('\n'),
    payload: { ...result, ...(needed.size ? { exercises: [...needed.values()] } : {}) },
  });

  if (proposal.kind === 'gym.exercise.create') {
    const name = text(payload.name, 'name', 80);
    const known = lookup(name);
    if (known) throw new GymProposalError(`Exercise ${JSON.stringify(name)} already exists in the library as ${JSON.stringify(known.name)}.`);
    const exercise = create(name, payload);
    return done(undefined, `${exercise.name} · ${exercise.category} · ${exercise.equipment}${exercise.notes ? `\n${exercise.notes}` : ''}`, {});
  }
  if (proposal.kind === 'gym.import.match') {
    const name = text(payload.name, 'name', 120), id = resolve(payload), was = recognize(name, library);
    if (id === was) throw new GymProposalError(`Imports already take ${JSON.stringify(name)} as ${JSON.stringify(nameOf(library, id))}.`);
    const shown = (exercise?: string) => t`Al importar «${name}»: ${exercise ? nameOf(library, exercise) : t('Se crea nuevo')}`;
    return done(shown(was), shown(id), { match: { name, exerciseId: id, ...(was ? { was } : {}) } });
  }
  if (proposal.kind === 'gym.exercise.move') {
    const source = lookup(text(payload.exercise, 'exercise', 80));
    if (!source) throw new GymProposalError('exercise must be an exact library name.');
    const to = resolve({ ...payload, exercise: payload.to }), from = source.id, swap = payload.swap === true;
    if (from === to) throw new GymProposalError('exercise and to must be different exercises.');
    if (swap) needed.set(from, source);
    const day = (name: 'since' | 'until') => { const value = payload[name]; if (value != null && (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))) throw new GymProposalError(`${name} must be YYYY-MM-DD.`); return value as string | undefined; };
    const since = day('since'), until = day('until');
    const affected = data.workouts.filter((workout) => {
      const date = localDay(workout.startedAt);
      return (!since || date >= since) && (!until || date <= until) && workout.exercises.some((log) => log.exerciseId === from || swap && log.exerciseId === to);
    });
    if (!affected.length) throw new GymProposalError(`No saved workout has ${JSON.stringify(source.name)} in that period.`);
    const count = (workouts: Workout[]) => [from, to].map((id) => {
      const logs = workouts.flatMap((workout) => workout.exercises.filter((log) => log.exerciseId === id));
      return t`${nameOf(library, id)}: ${workouts.filter((workout) => workout.exercises.some((log) => log.exerciseId === id)).length} entrenos, ${logs.reduce((sum, log) => sum + log.sets.length, 0)} series`;
    }).join('\n');
    const dates = affected.map((workout) => workout.startedAt).sort(), shown = (iso: string) => new Date(iso).toLocaleDateString(locale, { dateStyle: 'medium' });
    return done(count(affected), `${count(affected.map((workout) => moveExercise(workout, from, to, swap)))}\n${shown(dates[0])} – ${shown(dates.at(-1)!)}`, { move: { from, to, swap, workoutIds: affected.map((workout) => workout.id) } });
  }
  if (proposal.kind === 'gym.routine.save' || proposal.kind === 'gym.routine.delete') {
    const current = data.routines.find((routine) => routine.id === payload.routineId);
    if (payload.routineId !== undefined && !current || proposal.kind === 'gym.routine.delete' && !current) throw new GymProposalError('routineId must be an existing routine from gym-overview.');
    const before = current && shownRoutine(current, library);
    const expected = current && { expected: JSON.stringify(current), targetId: current.id };
    if (proposal.kind === 'gym.routine.delete') return done(before, t('Eliminar rutina'), { ...expected });
    const routine: Routine = {
      id: current?.id ?? crypto.randomUUID(),
      name: payload.name === undefined && current ? current.name : text(payload.name, 'name', 120),
      exercises: payload.exercises === undefined && current ? current.exercises : entries(payload.exercises, (source, id, turn): RoutineExercise => {
        const old = current?.exercises.filter((item) => item.exerciseId === id)[turn];
        const rest = source.restSeconds === undefined ? old?.restSeconds : number(source.restSeconds, 'restSeconds', 0, 1800);
        return { exerciseId: id, targetSets: number(source.targetSets, 'targetSets', 1, 20), repRange: old?.repRange ?? '8', ...(rest != null ? { restSeconds: rest } : {}) };
      }),
    };
    return done(before, shownRoutine(routine, library), { ...expected, routine });
  }
  if (proposal.kind === 'gym.workout.save' || proposal.kind === 'gym.workout.delete') {
    const current = data.workouts.find((workout) => workout.id === payload.workoutId);
    if (payload.workoutId !== undefined && !current || proposal.kind === 'gym.workout.delete' && !current) throw new GymProposalError('workoutId must be an existing saved workout.');
    if (current && !options.readWorkoutIds.has(current.id)) throw new GymProposalError(`Read workout ${current.id} first with gymQueries {"view":"workouts","workoutId":[...]}.`);
    const before = current && shownWorkout(current, library);
    const expected = current && { expected: JSON.stringify(current), targetId: current.id };
    if (proposal.kind === 'gym.workout.delete') return done(before, t('Eliminar entrenamiento'), { ...expected });
    const startedAt = payload.startedAt === undefined && current ? current.startedAt : when(payload.startedAt, 'startedAt');
    // Moving a workout to another time keeps how long it lasted.
    const length = current?.endedAt ? new Date(current.endedAt).getTime() - new Date(current.startedAt).getTime() : 0;
    const endedAt = payload.endedAt === undefined ? new Date(new Date(startedAt).getTime() + length).toISOString() : when(payload.endedAt, 'endedAt');
    if (endedAt < startedAt || new Date(endedAt).getTime() - new Date(startedAt).getTime() > 24 * 3600_000) throw new GymProposalError('endedAt must be after startedAt and within 24 hours.');
    if (new Date(startedAt).getTime() > Date.now() + 60_000) throw new GymProposalError('A saved workout cannot start in the future. Use calendar.create to plan one, or gym.session.save to start training now.');
    const routineId = payload.routineId === undefined ? current?.routineId : text(payload.routineId, 'routineId', 80);
    if (payload.routineId !== undefined && !data.routines.some((routine) => routine.id === routineId)) throw new GymProposalError('routineId must be an existing routine from gym-overview.');
    const notes = typeof payload.notes === 'string' ? payload.notes.trim() : current?.notes;
    const workout: Workout = { ...current, id: current?.id ?? crypto.randomUUID(), title: payload.title === undefined && current ? current.title : text(payload.title, 'title', 120), startedAt, endedAt, exercises: payload.exercises === undefined && current ? current.exercises : logs(payload.exercises, current, true) };
    if (routineId) workout.routineId = routineId;
    const body = bodyweight(current ? current.bodyweight : lastBodyweight(data.workouts));
    if (body) workout.bodyweight = body;
    if (notes) workout.notes = notes; else delete workout.notes;
    return done(before, shownWorkout(workout, library), { ...expected, workout });
  }
  const { active } = options;
  const before = active ? shownWorkout(active, library, true) : undefined;
  if (proposal.kind === 'gym.session.finish' || proposal.kind === 'gym.session.delete') {
    if (!active) throw new GymProposalError('There is no session in progress.');
    if (proposal.kind === 'gym.session.finish' && !completedSets(active).length) throw new GymProposalError('The session has no completed sets to save.');
    return done(before, proposal.kind === 'gym.session.finish' ? t('Terminar y guardar las series completadas') : t('Descartar el entrenamiento en curso'), { targetId: active.id });
  }
  if (proposal.kind === 'gym.session.save') {
    const routine = data.routines.find((item) => item.id === payload.routineId);
    if (payload.routineId !== undefined && !routine) throw new GymProposalError('routineId must be an existing routine from gym-overview.');
    if (active && routine && active.routineId !== routine.id) throw new GymProposalError('Another session is already in progress. It must be finished or discarded before starting this routine.');
    const base = active ?? newWorkout(routine, data.workouts);
    const notes = typeof payload.notes === 'string' ? payload.notes.trim() : base.notes;
    const workout: Workout = { ...base, title: payload.title === undefined ? base.title : text(payload.title, 'title', 120), exercises: payload.exercises === undefined ? base.exercises : logs(payload.exercises, base, false) };
    const body = bodyweight(base.bodyweight);
    if (body) workout.bodyweight = body;
    if (notes) workout.notes = notes; else delete workout.notes;
    workout.exercises.forEach((log) => { const exercise = library.find((item) => item.id === log.exerciseId); if (exercise) needed.set(exercise.id, exercise); });
    return done(before, shownWorkout(workout, library, true), { expected: JSON.stringify(active), workout });
  }
  throw new GymProposalError(`Unknown proposal kind ${proposal.kind}.`);
}
