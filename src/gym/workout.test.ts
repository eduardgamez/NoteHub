import { describe, expect, it } from 'vitest';
import { bestWeights, canTick, completedSets, exerciseHistory, exerciseLog, finishedWorkout, lastSetAt, newWorkout, personalRecords, recordCounts, restsBefore, routineFromWorkout, tickSet, weeklyTotals, workoutVolume } from './workout';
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
    expect(bestWeights([past, next]).get('press')).toBe(22.5);
    const saved = finishedWorkout(next, '2026-11-09T11:00:00Z');
    expect(saved.exercises.map((log) => [log.exerciseId, log.sets.length])).toEqual([['press', 2]]);
    expect(routineFromWorkout(next, 'routine').exercises.map((item) => [item.exerciseId, item.targetSets, item.restSeconds])).toEqual([['press', 3, 120], ['row', 1, undefined]]);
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
    expect([true, true, true]).toEqual([0, 1, 2].map((index) => canTick(press.sets, index)));
    expect(canTick(unticked.exercises[0].sets, 2)).toBe(false);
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
