import { beforeEach, expect, it, vi } from 'vitest';
import { useGymDraft } from '../gym/draft';
import { applyNativeAction } from './actions';
import { pendingSets } from './workout';
vi.mock('../lib/storage', () => ({ loadWorkspace: vi.fn(), scheduleSave: vi.fn(), preserveInBackground: vi.fn() }));
vi.mock('../sync/syncEngine', () => ({ syncEngine: { publish: vi.fn() } }));
const set = (id: string, completed = false, reps = 8) => ({ id, weight: 60, reps, completed });
beforeEach(() => useGymDraft.setState({ restUntil: 0, workout: { id: 'w', title: 'Empuje', startedAt: '2026-12-30T10:00:00Z', exercises: [{ exerciseId: 'bench', restSeconds: 120, sets: [set('a', true), set('b'), set('empty', false, 0)] }, { exerciseId: 'row', sets: [set('c')] }] } }));

it('gives the widget the sets still to do, with their place in the exercise', () => {
  expect(pendingSets(useGymDraft.getState().workout!, [{ id: 'bench', name: 'Press de banca', category: 'Pecho', equipment: 'Barra' }] as never)).toEqual([
    { id: 'b', exerciseId: 'bench', exercise: 'Press de banca', number: 2, total: 3, weight: 60, reps: 8, rest: 120, figure: 'press-de-banca-still.webp' },
    { id: 'c', exerciseId: 'row', exercise: 'Ejercicio', number: 1, total: 1, weight: 60, reps: 8, rest: 0 },
  ]);
});

it('keeps back the sets that wait for one without repetitions', () => {
  useGymDraft.setState({ workout: { id: 'w', title: 'Empuje', startedAt: '2026-12-30T10:00:00Z', exercises: [{ exerciseId: 'bench', sets: [set('a'), set('empty', false, 0), set('b')] }, { exerciseId: 'row', sets: [set('c')] }] } });
  expect(pendingSets(useGymDraft.getState().workout!, []).map((item) => item.id)).toEqual(['a', 'c']);
  const warmup = { ...set('warm'), type: 'warmup' as const };
  const sets = (done: boolean) => pendingSets({ id: 'w', title: '', startedAt: '', exercises: [{ exerciseId: 'bench', sets: [warmup, set('a', done), set('b')] }] }, []).map((item) => item.id);
  expect([sets(false), sets(true)]).toEqual([['warm', 'a', 'b'], ['b']]);
});

it('completes the set ticked on the widget once and counts the rest from that moment', () => {
  const now = Date.now(), action = { id: 'x', targetId: 'workout:w', kind: 'check' as const, itemId: 'b', done: true, at: now / 1000 - 30 };
  applyNativeAction(action);
  const { workout, restUntil } = useGymDraft.getState();
  expect(workout!.exercises[0].sets[1].completed).toBe(true);
  expect(Math.abs(new Date(workout!.exercises[0].sets[1].completedAt!).getTime() - (now - 30_000))).toBeLessThan(5);
  expect(Math.abs(restUntil - now - 90_000)).toBeLessThan(1500);
  useGymDraft.getState().rest(0);
  applyNativeAction(action);
  expect(useGymDraft.getState().restUntil).toBe(0);
  applyNativeAction({ ...action, targetId: 'workout:other', itemId: 'c' });
  expect(useGymDraft.getState().workout!.exercises[1].sets[0].completed).toBe(false);
  // An exercise without a chosen rest starts no countdown.
  applyNativeAction({ ...action, itemId: 'c', at: Date.now() / 1000 });
  expect(useGymDraft.getState().workout!.exercises[1].sets[0].completed).toBe(true);
  expect(useGymDraft.getState().restUntil).toBe(0);
});
