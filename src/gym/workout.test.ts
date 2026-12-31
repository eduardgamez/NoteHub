import { describe, expect, it } from 'vitest';
import { beats, bestSets, completedSets, exerciseHistory, exerciseLog, finishedWorkout, lastSetAt, newWorkout, personalRecords, recordCounts, restsBefore, routineFromWorkout, setInTheWay, tickSet, usualSets, weeklyTotals, workoutVolume } from './workout';
import { lastBodyweight } from './bodyweight';
import type { Workout } from '../types';
const past: Workout = { id: 'past', title: 'Sesión', startedAt: '2026-09-01T10:00:00Z', exercises: [{ exerciseId: 'press', sets: [{ id: 'valid', reps: 8, weight: 20, rir: 2, completed: true }, { id: 'draft', reps: 10, weight: 100, completed: false }] }] };
describe('workout summaries and session creation', () => {
  it('counts only completed sets for volume and records', () => {
    expect(completedSets(past)).toHaveLength(1);
    expect(workoutVolume(past)).toBe(160);
    expect(personalRecords([{ id: 'press', name: 'Press', category: 'Pecho', equipment: 'Mancuernas' }], [past])[0].weight).toBe(20);
  });
  it('prefills a new routine from completed historical sets without marking them complete', () => {
    const log = exerciseLog('press', 3, '8-12', [past]);
    expect(log.sets.map((set) => [set.weight, set.reps, set.completed])).toEqual([[20, 8, false], [20, 8, false], [20, 8, false]]);
    expect(new Set(log.sets.map((set) => set.id)).size).toBe(3);
  });
  it('starts a free workout without any routines', () => {
    expect(newWorkout(undefined, []).exercises).toEqual([]);
    expect(newWorkout(undefined, []).title).toBe('Entrenamiento libre');
  });
  it('saves only completed sets and counts weight records against earlier sessions, ignoring warm-ups', () => {
    const next: Workout = { id: 'next', title: 'Sesión', startedAt: '2026-11-09T10:00:00Z', exercises: [
      { exerciseId: 'press', restSeconds: 120, sets: [{ id: 'w', reps: 5, weight: 60, completed: true, type: 'warmup' }, { id: 'a', reps: 8, weight: 22.5, completed: true }, { id: 'b', reps: 6, weight: 22.5, completed: false }] },
      { exerciseId: 'row', sets: [{ id: 'c', reps: 10, weight: 10, completed: false }] },
    ] };
    expect([...recordCounts([next, past])]).toEqual([['past', 0], ['next', 1]]);
    expect(bestSets([past, next]).get('press')?.weight).toBe(22.5);
    const saved = finishedWorkout(next, '2026-11-09T11:00:00Z');
    expect(saved.exercises.map((log) => [log.exerciseId, log.sets.length])).toEqual([['press', 2]]);
    expect(routineFromWorkout(next, 'routine').exercises.map((item) => [item.exerciseId, item.targetSets, item.restSeconds])).toEqual([['press', 3, 120], ['row', 1, undefined]]);
  });
  it('counts more repetitions as a record: with the best weight, or without added weight where the body is the load', () => {
    const day = (id: string, exerciseId: string, weight: number, reps: number): Workout => ({ id, title: id, startedAt: `2026-12-0${id}T10:00:00Z`, exercises: [{ exerciseId, sets: [{ id, weight, reps, completed: true }] }] });
    const counts = (exerciseId: string, sets: number[][]) => [...recordCounts(sets.map(([weight, reps], index) => day(String(index + 1), exerciseId, weight, reps))).values()];
    expect(counts('press', [[50, 8], [50, 9], [50, 9], [45, 12], [52.5, 5]])).toEqual([0, 1, 0, 0, 1]);
    expect(counts('x-dominadas', [[0, 8], [0, 10], [5, 6], [0, 12]])).toEqual([0, 1, 1, 0]);
    // A weight left empty elsewhere is no record.
    expect(counts('press', [[0, 8], [0, 10], [40, 8]])).toEqual([0, 0, 0]);
    expect(beats('press', { id: 'w', weight: 60, reps: 8, completed: true, type: 'warmup' }, { weight: 50, reps: 8 })).toBe(false);
  });
  it('keeps each appearance of a repeated exercise on its own', () => {
    const log = (weight: number) => ({ exerciseId: 'press', sets: [{ id: `s${weight}`, reps: 8, weight, completed: true }] });
    const day = (id: string, exercises: ReturnType<typeof log>[]): Workout => ({ id, title: id, startedAt: `2026-12-0${id}T10:00:00Z`, exercises });
    const workouts = [day('1', [log(50)]), day('2', [log(60), log(40)])];
    const routine = routineFromWorkout(workouts[1]);
    const next = newWorkout({ ...routine, exercises: [...routine.exercises, routine.exercises[0]] }, workouts);
    expect(next.exercises.map((item) => item.sets[0].weight)).toEqual([60, 40, 40]);
    expect(new Set(next.exercises.map((item) => item.id)).size).toBe(3);
    const entry = (targetSets: number) => ({ exerciseId: 'press', targetSets, repRange: '8' }), other = { id: 'r', name: 'r', exercises: [entry(5)] };
    expect([usualSets('press', [entry(4), entry(2)], workouts, [other]), usualSets('press', [], workouts, [other]), usualSets('press', [], [], [other]), usualSets('row', [], workouts, [other])]).toEqual([2, 1, 5, 3]);
    expect(recordCounts([workouts[0], day('2', [log(60), log(70)])]).get('2')).toBe(1);
    expect(exerciseHistory('press', workouts)).toHaveLength(2);
  });
  it('ticks sets in order, unticks from the last one and lets warm-ups be skipped', () => {
    const sets = (marks: string) => [...marks].map((mark, index) => ({ id: String(index), reps: 8, weight: 20, completed: mark === mark.toUpperCase(), ...(mark.toLowerCase() === 'w' ? { type: 'warmup' as const } : {}) }));
    const first = (marks: string) => sets(marks).map((_, index) => setInTheWay(sets(marks), index)?.id ?? '-').join('');
    expect(first('SSss')).toBe('1--2');
    expect(first('wSs')).toBe('---');
    expect(first('WWSS')).toBe('--3-');
    // A gap left by an older version closes from above.
    expect(first('SsSs')).toBe('2--1');
  });
  it('measures the rest between sets by the clock, across exercises, and forgets a set that is unticked', () => {
    const at = (time: string) => new Date(`2026-12-30T10:${time}Z`).getTime();
    const set = (id: string) => ({ id, reps: 8, weight: 20, completed: false });
    const workout: Workout = { id: 'w', title: 'Sesión', startedAt: '2026-12-30T10:00:00Z', exercises: [
      { exerciseId: 'press', sets: [tickSet(set('a'), true, at('01:00')), tickSet(set('b'), true, at('05:30')), { ...set('old'), completed: true }] },
      { exerciseId: 'row', sets: [tickSet(set('c'), true, at('03:00')), set('d')] },
    ] };
    expect([...restsBefore(workout)]).toEqual([['c', 120], ['b', 150]]);
    expect(lastSetAt(workout)).toBe(at('05:30'));
    expect([...restsBefore(finishedWorkout(workout))]).toEqual([['c', 120], ['b', 150]]);
    const press = workout.exercises[0], unticked = { ...workout, exercises: [{ ...press, sets: press.sets.map((item) => item.id === 'b' ? tickSet(item, false) : item) }, workout.exercises[1]] };
    expect([...restsBefore(unticked)]).toEqual([['c', 120]]);
    expect(lastSetAt(unticked)).toBe(at('03:00'));
    expect(newWorkout(routineFromWorkout(workout), [workout]).exercises.flatMap((log) => log.sets).some((item) => 'completedAt' in item)).toBe(false);
    expect(lastSetAt(past)).toBeUndefined();
  });
  it('groups sessions into Monday-based weeks ending with the current one', () => {
    const recent: Workout = { ...past, id: 'recent', startedAt: '2026-11-09T10:00:00' };
    const earlier: Workout = { ...past, id: 'earlier', startedAt: '2026-11-08T23:00:00' };
    const weeks = weeklyTotals([recent, earlier], 8, new Date('2026-11-15T12:00:00').getTime());
    expect(weeks.slice(-3).map((week) => [week.sessions, week.volume])).toEqual([[0, 0], [1, 160], [1, 160]]);
  });
  it('counts the body weight of each workout, and only where one was given', () => {
    const pullUps = (id: string, startedAt: string, bodyweight?: number): Workout => ({ id, title: id, startedAt, bodyweight, exercises: [
      { exerciseId: 'x-dominadas', sets: [{ id: 'a', reps: 10, weight: 0, completed: true }, { id: 'b', reps: 5, weight: 10, completed: true }] },
      { exerciseId: 'x-flexiones', sets: [{ id: 'c', reps: 10, weight: 0, completed: true }] },
      { exerciseId: 'x-plancha', sets: [{ id: 'd', reps: 60, weight: 0, completed: true }] },
      { exerciseId: 'press', sets: [{ id: 'e', reps: 1, weight: 100, completed: true }] },
    ] });
    const old = pullUps('old', '2026-09-01T10:00:00Z'), first = pullUps('first', '2026-10-01T10:00:00Z', 80), later = pullUps('later', '2026-11-01T10:00:00Z', 75);
    expect(workoutVolume(old)).toBe(150);
    expect(workoutVolume(first)).toBe(80 * 10 + 90 * 5 + 512 + 100);
    expect(lastBodyweight([later, first, old])).toBe(75);
    expect(newWorkout(undefined, [later, first, old]).bodyweight).toBe(75);
    expect('bodyweight' in newWorkout(undefined, [old])).toBe(false);
    expect(exerciseHistory('x-dominadas', [first])[0].volume).toBe(1250);
  });
});
