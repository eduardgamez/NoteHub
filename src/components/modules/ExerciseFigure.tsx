import { t } from '../../i18n';
import { Dumbbell } from 'lucide-react';
import { exerciseFigure } from '../../gym/figures';
import type { Exercise } from '../../types';

const REDUCED = '(prefers-reduced-motion: reduce)';

/** Small moving picture for lists. Decorative: the name is always next to it. */
export function ExerciseFigure({ exercise }: { exercise?: Exercise }) {
  const figure = exercise && exerciseFigure(exercise);
  return <span className="gym-figure" aria-hidden="true">{figure
    ? <picture key={figure.small}><source media={REDUCED} srcSet={figure.still} /><img src={figure.small} alt="" loading="lazy" decoding="async" /></picture>
    : <Dumbbell size={18} />}</span>;
}

export function ExerciseDemo({ exercise }: { exercise: Exercise }) {
  const figure = exerciseFigure(exercise);
  if (!figure) return null;
  return <figure className="gym-demo">
    <picture><source media={REDUCED} srcSet={figure.still} /><img src={figure.animation} alt={t`Movimiento de ${exercise.name}, con los músculos que trabajan en naranja`} /></picture>
    {figure.note && <figcaption>{figure.note}</figcaption>}
    <a href="https://github.com/yupipi93/open-exercises-3d" target="_blank" rel="noreferrer">open-exercises-3d · Z-Anatomy · BodyParts3D · CC BY-SA 4.0</a>
  </figure>;
}
