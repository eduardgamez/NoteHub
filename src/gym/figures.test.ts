import { describe, expect, it } from 'vitest';
import { exerciseCatalog } from './catalog';
import { exerciseFigure } from './figures';

const files = new Set(Object.keys(import.meta.glob('/public/exercises/*.webp')));

describe('exercise animations', () => {
  it('has every file for every library exercise', () => {
    const missing = exerciseCatalog.flatMap((exercise) => { const figure = exerciseFigure(exercise)!; return [figure.animation, figure.small, figure.still]; }).filter((path) => !files.has(`/public${path}`));
    expect(missing).toEqual([]);
  });
  it('finds starter and same-name exercises, and leaves the others without one', () => {
    expect(exerciseFigure({ id: 'lateral-raise', name: 'Lateral raise' })?.small).toContain('elevaciones-laterales');
    expect(exerciseFigure({ id: 'mine', name: 'press de Banca' })?.small).toContain('press-de-banca-small');
    expect(exerciseFigure({ id: 'mine', name: 'Algo mío' })).toBeNull();
  });
});
