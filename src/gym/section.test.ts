import { beforeEach, expect, it, vi } from 'vitest';
import { useWorkspace } from '../store/useWorkspace';
import { useGymDraft } from './draft';
import { gymIsOn, resumeWorkout, setGymOn } from './section';
vi.mock('../lib/storage', () => ({ loadWorkspace: vi.fn(), scheduleSave: vi.fn(), preserveInBackground: vi.fn() }));
vi.mock('../sync/syncEngine', () => ({ syncEngine: { publish: vi.fn() } }));

beforeEach(() => useGymDraft.setState({ restUntil: Date.now() + 60_000, workout: { id: 'w', title: 'Empuje', startedAt: '2026-12-30T10:00:00.000Z', exercises: [] } }));

it('is on until it is turned off, and turning it off deletes nothing', () => {
  expect(gymIsOn()).toBe(true);
  const { workouts, routines, exercises } = useWorkspace.getState();
  setGymOn(false);
  expect(gymIsOn()).toBe(false);
  expect(useWorkspace.getState()).toMatchObject({ workouts, routines, exercises });
  expect(useGymDraft.getState().workout?.id).toBe('w');
  setGymOn(true);
  expect(gymIsOn()).toBe(true);
});

it('does not count the time a workout spent hidden', () => {
  // Hidden after 20 minutes and back two hours later: 20 minutes again.
  const now = Date.parse('2026-12-30T12:20:00Z');
  resumeWorkout(Date.parse('2026-12-30T10:20:00Z'), now);
  expect(now - Date.parse(useGymDraft.getState().workout!.startedAt)).toBe(20 * 60_000);
  expect(useGymDraft.getState().restUntil).toBe(0);
});
