import { beforeEach, describe, expect, it } from 'vitest';
import { seedWorkspace } from '../data/seed';
import { useGymDraft } from '../gym/draft';
import { allExercises } from '../gym/catalog';
import { recognize } from '../gym/transfer/exerciseNames';
import { useWorkspace } from '../store/useWorkspace';
import type { PendingProposal, ProposalKind, Routine, Workout } from '../types';
import { GymProposalError, gymOverview, prepareGymProposal, queryGym } from './gymAccess';

const bench = 'x-press-de-banca', incline = 'x-press-de-banca-inclinado', squat = 'x-sentadilla';
const session = (id: string, startedAt: string, exerciseId: string, weight: number): Workout => ({ id, title: 'Torso', routineId: 'torso', startedAt, endedAt: new Date(new Date(startedAt).getTime() + 3600_000).toISOString(), exercises: [{ exerciseId, notes: 'nota', restSeconds: 120, sets: [
  { id: `${id}-w`, weight: weight * 2, reps: 10, completed: true, type: 'warmup' }, { id: `${id}-a`, weight, reps: 5, rir: 2, completed: true, metrics: { tempo: 3 } }, { id: `${id}-b`, weight: 500, reps: 5, completed: false }] }] });
const torso: Routine = { id: 'torso', name: 'Torso', exercises: [{ exerciseId: bench, targetSets: 3, repRange: '5-8', restSeconds: 120 }] };
const data = () => ({ exercises: [], routines: [torso], workouts: [session('w1', '2026-10-05T10:00:00.000Z', bench, 60), session('w3', '2026-11-04T10:00:00.000Z', bench, 70), session('w2', '2026-10-07T10:00:00.000Z', bench, 65), session('s1', '2026-11-05T10:00:00.000Z', squat, 100), session('i1', '2026-11-06T10:00:00.000Z', incline, 50)] });
const ask = (query: Record<string, unknown>) => queryGym(data(), [query]).items[0].content;

describe('gym queries', () => {
  it('returns the progress of one exercise without the others, warm-ups or unfinished sets', () => {
    expect(ask({ view: 'progress', exercise: 'press de BANCA' }).split('\n')).toEqual([
      'date | exercise | top kg | est. 1RM | volume kg | sets',
      '2026-11-04 | Press de banca | 70 | 81.7 | 1750 | warmup 140×10, 70×5 RIR2',
      '2026-10-07 | Press de banca | 65 | 75.8 | 1625 | warmup 130×10, 65×5 RIR2',
      '2026-10-05 | Press de banca | 60 | 70 | 1500 | warmup 120×10, 60×5 RIR2',
    ]);
    expect(ask({ view: 'progress', exercise: 'press banca' })).toContain('Press de banca inclinado');
  });
  it('filters by date and groups by week, month and muscle', () => {
    expect(ask({ view: 'progress', exercise: bench, from: '2026-10-06', to: '2026-10-07' }).split('\n')).toHaveLength(2);
    expect(ask({ view: 'progress', exercise: bench, groupBy: 'week' })).toContain('2026-10-05 | Press de banca | 2 | 4 | 65 | 75.8 | 3125');
    expect(ask({ view: 'totals', groupBy: 'muscle' })).toContain('Pecho | 4 | 8 | 60 |');
    expect(ask({ view: 'totals', groupBy: 'month' })).toContain('2026-10 | 2 | 4 |');
    expect(ask({ view: 'records', muscle: 'pecho' })).toContain('Press de banca | 70×5 RIR2 (2026-11-04) | 81.7');
  });
  it('explains unusable queries and truncated answers', () => {
    expect(ask({ view: 'progress', exercise: 'Curl marciano' })).toContain('No exercise in the library matches');
    expect(ask({ view: 'progress' })).toContain('needs exercise');
    expect(ask({ view: 'sql' })).toContain('Unknown view');
    expect(ask({ view: 'progress', exercise: bench, from: 'ayer' })).toContain('YYYY-MM-DD');
    expect(queryGym(data(), [{ view: 'workouts', limit: 1 }])).toMatchObject({ workoutIds: ['i1'], items: [{ content: expect.stringContaining('Showing 1 of 5') }] });
  });
  it('keeps the history out of the overview', () => {
    const overview = gymOverview(data(), session('live', '2026-11-07T10:00:00.000Z', bench, 72)).content;
    expect(overview).toContain('Press de banca 3×5-8 rest 120s');
    expect(overview).toContain('Press de banca (3, 2026-11-04)');
    expect(overview).toContain('Session in progress: workout live');
    expect(overview).not.toContain('65×5');
  });
});

describe('gym proposals', () => {
  beforeEach(() => { useGymDraft.getState().setWorkout(null); useWorkspace.setState({ ...structuredClone(seedWorkspace), ...data(), pendingProposals: [] }); });
  const prepare = (kind: ProposalKind, payload: Record<string, unknown>, read: string[] = []) => prepareGymProposal(useWorkspace.getState(), { kind, title: 'T', description: '', after: '', payload }, { active: useGymDraft.getState().workout, readWorkoutIds: new Set(read) });
  const enqueue = (id: string, proposal: ReturnType<typeof prepare>) => useWorkspace.getState().enqueueProposals([{ ...proposal, id, threadId: 't', status: 'pending', createdAt: 1 } as PendingProposal]);
  const approve = (id: string) => { useWorkspace.getState().resolveProposal(id, 'approved'); return useWorkspace.getState().pendingProposals.find((item) => item.id === id)!.status; };

  it('creates a routine with library and new exercises only after approval', () => {
    const proposal = prepare('gym.routine.save', { name: 'Pierna', exercises: [{ exercise: 'Sentadilla', targetSets: 4, repRange: '6-8', restSeconds: 150 }, { exercise: 'Salto raro', muscle: 'Piernas', targetSets: 3, repRange: 10 }] });
    expect(proposal.after).toBe('Pierna\n• Sentadilla: 4 × 6-8 · descanso 150 s\n• Salto raro: 3 × 10\nEjercicios nuevos: Salto raro (Piernas)');
    enqueue('p', proposal);
    expect(useWorkspace.getState().routines).toHaveLength(1);
    expect(approve('p')).toBe('approved');
    expect(useWorkspace.getState().routines[1].exercises.map((item) => item.exerciseId)).toEqual([squat, 'x-salto-raro']);
    expect(useWorkspace.getState().exercises.filter((item) => [squat, 'x-salto-raro'].includes(item.id))).toHaveLength(2);
  });
  it('edits a routine, and holds the change back if the user edited it meanwhile', () => {
    enqueue('p', prepare('gym.routine.save', { routineId: 'torso', exercises: [{ exercise: 'Press de banca', targetSets: 5, repRange: '5' }] }));
    enqueue('late', prepare('gym.routine.delete', { routineId: 'torso' }));
    expect(approve('p')).toBe('approved');
    expect(useWorkspace.getState().routines).toEqual([{ ...torso, exercises: [{ exerciseId: bench, targetSets: 5, repRange: '5', restSeconds: 120 }] }]);
    expect(approve('late')).toBe('pending');
    expect(useWorkspace.getState().routines).toHaveLength(1);
  });
  it('corrects a saved workout keeping what was not mentioned', () => {
    expect(() => prepare('gym.workout.save', { workoutId: 'w1' })).toThrow('Read workout w1');
    enqueue('p', prepare('gym.workout.save', { workoutId: 'w1', exercises: [{ exercise: 'Press de banca', sets: [{ weight: 40, reps: 10, type: 'warmup' }, { weight: 62.5, reps: 5, rir: 1 }] }] }, ['w1']));
    expect(approve('p')).toBe('approved');
    const saved = useWorkspace.getState().workouts.find((item) => item.id === 'w1')!;
    expect(saved).toMatchObject({ title: 'Torso', routineId: 'torso', startedAt: '2026-10-05T10:00:00.000Z', endedAt: '2026-10-05T11:00:00.000Z' });
    expect(saved.exercises).toEqual([{ exerciseId: bench, notes: 'nota', restSeconds: 120, sets: [{ id: 'w1-w', weight: 40, reps: 10, completed: true, type: 'warmup' }, { id: 'w1-a', weight: 62.5, reps: 5, rir: 1, completed: true, metrics: { tempo: 3 } }] }]);
  });
  it('records a past workout and deletes another', () => {
    enqueue('new', prepare('gym.workout.save', { title: 'Ayer', startedAt: '2026-11-10T18:00:00+01:00', endedAt: '2026-11-10T19:00:00+01:00', exercises: [{ exercise: 'Sentadilla', sets: [{ weight: 100, reps: 5 }] }] }));
    enqueue('gone', prepare('gym.workout.delete', { workoutId: 'w2' }, ['w2']));
    expect([approve('new'), approve('gone')]).toEqual(['approved', 'approved']);
    const { workouts } = useWorkspace.getState();
    expect(workouts.map((item) => item.id)).not.toContain('w2');
    expect(workouts.at(-1)).toMatchObject({ title: 'Ayer', startedAt: '2026-11-10T17:00:00.000Z', exercises: [{ exerciseId: squat, sets: [{ weight: 100, reps: 5, completed: true }] }] });
  });
  it('moves the history of an exercise to another, or swaps both, only in the workouts shown', () => {
    const both = { ...session('both', '2026-10-08T10:00:00.000Z', bench, 40), exercises: [...session('x', '2026-10-08T10:00:00.000Z', bench, 40).exercises, ...session('y', '2026-10-08T10:00:00.000Z', incline, 30).exercises] };
    useWorkspace.setState({ workouts: [...data().workouts, both] });
    const proposal = prepare('gym.exercise.move', { exercise: 'Press de banca', to: 'Press de banca inclinado', until: '2026-10-31' });
    expect(proposal.before).toBe('Press de banca: 3 entrenos, 9 series\nPress de banca inclinado: 1 entrenos, 3 series');
    expect(proposal.after).toBe('Press de banca: 0 entrenos, 0 series\nPress de banca inclinado: 3 entrenos, 12 series\n5 oct 2026 – 8 oct 2026');
    enqueue('move', proposal);
    expect(approve('move')).toBe('approved');
    const saved = (id: string) => useWorkspace.getState().workouts.find((item) => item.id === id)!.exercises;
    expect(saved('w1')).toEqual([{ ...data().workouts[0].exercises[0], exerciseId: incline }]);
    expect(saved('both').map((log) => [log.exerciseId, log.notes, log.sets.map((set) => set.id)])).toEqual([[incline, 'nota', ['x-w', 'x-a', 'x-b', 'y-w', 'y-a', 'y-b']]]);
    expect(saved('w3')[0].exerciseId).toBe(bench);
    expect(useWorkspace.getState().workouts).toHaveLength(6);

    enqueue('swap', prepare('gym.exercise.move', { exercise: 'Press de banca', to: 'Press de banca inclinado', swap: true }));
    expect(approve('swap')).toBe('approved');
    expect([saved('w1')[0].exerciseId, saved('w3')[0].exerciseId, saved('i1')[0].exerciseId, saved('s1')[0].exerciseId]).toEqual([bench, incline, bench, squat]);

    enqueue('late', prepare('gym.exercise.move', { exercise: 'Sentadilla', to: 'Press de banca' }));
    useWorkspace.getState().removeWorkout('s1');
    expect(approve('late')).toBe('pending');
  });
  it('changes what a name from another app becomes, only in this workspace', () => {
    const [back, biceps] = ['x-dominadas', 'x-dominadas-supinas'];
    const taken = () => recognize('Dominada Supina', allExercises(useWorkspace.getState().exercises));
    expect(taken()).toBe(biceps);
    const proposal = prepare('gym.import.match', { name: 'Dominada Supina', exercise: 'Dominadas de espalda' });
    expect([proposal.before, proposal.after]).toEqual(['Al importar «Dominada Supina»: Dominadas de bíceps', 'Al importar «Dominada Supina»: Dominadas de espalda']);
    expect(taken()).toBe(biceps);
    enqueue('match', proposal); enqueue('late', proposal);
    expect(approve('match')).toBe('approved');
    expect(taken()).toBe(back);
    expect(approve('late')).toBe('pending');
    expect(recognize('Dominada Supina', allExercises([]))).toBe(biceps);
    enqueue('undo', prepare('gym.import.match', { name: 'Dominada Supina', exercise: 'Dominadas de bíceps' }));
    expect(approve('undo')).toBe('approved');
    expect(taken()).toBe(biceps);
    expect(gymOverview(useWorkspace.getState()).content).toContain('Imports from other apps take "Dominada Supina" as Dominadas de bíceps');
  });
  it('starts, fills in, finishes and discards the live session', () => {
    enqueue('start', prepare('gym.session.save', { routineId: 'torso' }));
    expect(approve('start')).toBe('approved');
    expect(useGymDraft.getState().workout).toMatchObject({ routineId: 'torso', exercises: [{ exerciseId: bench, restSeconds: 120 }] });
    expect(() => prepare('gym.session.finish', {})).toThrow('no completed sets');
    enqueue('log', prepare('gym.session.save', { exercises: [{ exercise: 'Press de banca', sets: [{ weight: 72.5, reps: 5, completed: true }, { weight: 72.5, reps: 5 }] }] }));
    expect(approve('log')).toBe('approved');
    enqueue('finish', prepare('gym.session.finish', {}));
    expect(approve('finish')).toBe('approved');
    expect(useGymDraft.getState().workout).toBeNull();
    expect(useWorkspace.getState().workouts.at(-1)!.exercises[0].sets.map((set) => set.weight)).toEqual([72.5]);
    enqueue('again', prepare('gym.session.save', { title: 'Libre' }));
    approve('again');
    enqueue('drop', prepare('gym.session.delete', {}));
    expect(approve('drop')).toBe('approved');
    expect(useGymDraft.getState().workout).toBeNull();
    expect(useWorkspace.getState().workouts).toHaveLength(6);
  });
  it('does not overwrite a session that moved on since the proposal', () => {
    enqueue('start', prepare('gym.session.save', { routineId: 'torso' }));
    useGymDraft.getState().setWorkout(session('live', '2026-11-07T10:00:00.000Z', bench, 72));
    expect(approve('start')).toBe('pending');
    expect(useGymDraft.getState().workout!.id).toBe('live');
  });
  it('refuses invented references and impossible values', () => {
    const sets = [{ weight: 50, reps: 5 }];
    const wrong: Array<[ProposalKind, Record<string, unknown>]> = [
      ['gym.routine.delete', { routineId: 'nope' }], ['gym.workout.delete', {}], ['gym.exercise.create', { name: 'press de banca', muscle: 'Pecho' }],
      ['gym.routine.save', { name: 'X', exercises: [{ exercise: 'Curl marciano', targetSets: 3, repRange: '8' }] }],
      ['gym.routine.save', { name: 'X', exercises: [{ exercise: 'Sentadilla', targetSets: 50, repRange: '8' }] }],
      ['gym.workout.save', { title: 'X', startedAt: 'ayer', exercises: [{ exercise: 'Sentadilla', sets }] }],
      ['gym.workout.save', { title: 'X', startedAt: '2099-01-01T10:00:00Z', exercises: [{ exercise: 'Sentadilla', sets }] }],
      ['gym.workout.save', { title: 'X', startedAt: '2026-11-01', exercises: [{ exercise: 'Sentadilla', sets: [{ weight: -5, reps: 5 }] }] }],
      ['gym.workout.save', { title: 'X', startedAt: '2026-11-01', exercises: [{ exercise: 'Sentadilla', sets }, { exercise: 'sentadilla', sets }] }],
      ['gym.exercise.move', { exercise: 'Press de banca', to: 'press de banca' }], ['gym.exercise.move', { exercise: 'Curl martillo', to: 'Press de banca' }], ['gym.exercise.move', { exercise: 'Press de banca', to: 'Curl marciano' }], ['gym.exercise.move', { exercise: 'Press de banca', to: 'Sentadilla', since: 'ayer' }],
    ];
    for (const [kind, payload] of wrong) expect(() => prepare(kind, payload), JSON.stringify(payload)).toThrow(GymProposalError);
  });
});
