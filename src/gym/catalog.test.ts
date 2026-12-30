import { describe, expect, it } from 'vitest';
import { allExercises, exerciseCatalog, exerciseId, libraryId, matchesExercise } from './catalog';

const asked: Array<[string, string]> = [
  ['apertura en máquina para pecho', 'Aperturas en máquina'], ['apertura de pecho con mancuerna banco tumbado', 'Aperturas con mancuernas'], ['pec deck', 'Pec deck'], ['press de banca inclinado', 'Press de banca inclinado'], ['cables cruzados para pecho', 'Cruce de poleas'],
  ['extension de triceps por encima de la cabeza cable', 'Extensión sobre la cabeza en polea'], ['jalón de triceps en polea con agarre recto', 'Tríceps en polea con barra'],
  ['elevación lateral a un brazo (cable)', 'Elevaciones laterales en polea'], ['sentadilla con barra', 'Sentadilla'], ['sentadilla en máquina', 'Sentadilla hack'], ['extensión de pierna', 'Extensión de cuádriceps'],
  ['curl de piernas acostado', 'Curl femoral tumbado'], ['curl de piernas sentado', 'Curl femoral sentado'], ['elevación de gemelos de pie en smith', 'Gemelos en Smith'], ['press de pantorrilla', 'Gemelos en prensa'],
  ['levantamiento de piernas en barra', 'Elevación de piernas en barra'], ['elevación de piernas en barras paralelas', 'Elevación de piernas en paralelas'], ['dominada supina', 'Dominadas de espalda'], ['dominada supina', 'Dominadas de bíceps'], ['dominada para biceps', 'Dominadas de bíceps'], ['dominadas biceps', 'Dominadas de espalda'], ['dominadas espalda', 'Dominadas de bíceps'],
  ['extensión de espalda', 'Hiperextensiones'], ['hiperextensión con peso', 'Hiperextensiones'], ['jalón al pecho', 'Jalón al pecho'], ['remo sentado con cable agarre amplio', 'Remo en polea amplio'], ['remo sentado con cable estrecho', 'Remo en polea estrecho'],
  ['curl martillo', 'Curl martillo'], ['curl zottman', 'Curl Zottman'], ['biceps en banco inclinado', 'Curl inclinado'],
  ['extensión de muñeca sentado barra', 'Extensión de muñeca con barra'], ['extensión de muñeca sentado mancuernas', 'Extensión de muñeca con mancuernas'],
  ['curl de muñeca palmas arriba barra', 'Curl de muñeca con barra'], ['curl de muñeca palmas arriba mancuernas', 'Curl de muñeca con mancuernas'],
];

describe('exercise library', () => {
  it('finds every exercise by the words the user has for it', () => {
    const missed = asked.filter(([query, name]) => !exerciseCatalog.some((exercise) => exercise.name === name && matchesExercise(exercise, query)));
    expect(missed).toEqual([]);
  });
  it('has no repeated ids, and no name that stands for two exercises', () => {
    expect(new Set(exerciseCatalog.map((exercise) => exercise.id)).size).toBe(exerciseCatalog.length);
    expect(exerciseCatalog.filter((exercise) => libraryId(exercise.name) !== exercise.id)).toEqual([]);
  });
  it('keeps the id of renamed exercises, so their history and routines stay', () => {
    for (const [before, now] of [['Dominadas', 'Dominadas de espalda'], ['Dominadas supinas', 'Dominadas de bíceps'], ['Contractora (pec deck)', 'Pec deck'], ['Remo en polea baja', 'Remo en polea estrecho'], ['Extensión de tríceps en polea', 'Tríceps en polea con barra'], ['Extensión con cuerda', 'Tríceps en polea con cuerda'], ['Elevación de gemelos de pie', 'Gemelos de pie'], ['Elevación de gemelos sentado', 'Gemelos sentado'], ['Elevación de piernas colgado', 'Elevación de piernas en barra'], ['Curl de muñeca', 'Curl de muñeca con barra']]) {
      const saved = { id: exerciseId(before), name: before, category: 'Pecho', equipment: 'Otro' };
      expect(allExercises([saved]).filter((exercise) => exercise.id === saved.id || exercise.name === now).map((exercise) => exercise.name)).toEqual([now]);
      expect(libraryId(before)).toBe(saved.id);
    }
  });
});
