import { afterEach, describe, expect, it, vi } from 'vitest';
import { muscleEn } from '../i18n/en';
import { exerciseCatalog } from './catalog';
import { exerciseMuscles, muscleExercises, muscleNames } from './muscles';

afterEach(() => { localStorage.clear(); vi.resetModules(); });

describe('exercise muscles', () => {
  it('covers exactly the library, without a muscle on both sides', () => {
    expect([...muscleExercises].sort()).toEqual(exerciseCatalog.map((exercise) => exercise.name).sort());
    const repeated = exerciseCatalog.filter((exercise) => { const { direct, indirect } = exerciseMuscles(exercise)!; const all = `${direct}, ${indirect}`.toLowerCase().split(', '); return new Set(all).size !== all.length; });
    expect(repeated).toEqual([]);
    expect(muscleNames.filter((name) => !muscleEn[name])).toEqual([]);
  });
  it('knows starter and same-name exercises, and invents nothing for the others', () => {
    expect(exerciseMuscles({ id: 'lateral-raise', name: 'Lateral raise' })?.direct).toBe('Deltoides lateral');
    expect(exerciseMuscles({ id: 'mine', name: 'press de Banca' })).toEqual({ direct: 'Pectoral mayor', indirect: 'Tríceps, deltoides anterior' });
    expect(exerciseMuscles({ id: 'mine', name: 'Algo mío' })).toBeNull();
  });
  it('speaks the language of the app', async () => {
    localStorage.setItem('notehub-language', 'en');
    vi.resetModules();
    const english = await import('./muscles');
    expect(english.exerciseMuscles({ id: 'x-press-de-banca', name: 'Bench press' })).toEqual({ direct: 'Chest (pectoralis major)', indirect: 'Triceps, front deltoid' });
  });
});
