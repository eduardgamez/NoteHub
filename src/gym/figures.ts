import { exerciseCatalog, libraryId, starterExercises } from './catalog';
import type { Exercise } from '../types';

// Files in public/exercises, named after the library id without its "x-". Credits are in that folder.
const available = new Set(exerciseCatalog.map((exercise) => exercise.id));

const anatomy = { name: 'open-exercises-3d · Z-Anatomy · BodyParts3D · CC BY-SA 4.0', url: 'https://github.com/yupipi93/open-exercises-3d' };
const free = { name: 'free-exercise-3d · CC0', url: 'https://github.com/webmatehq/free-exercise-3d' };
const fromFree = new Set(['aperturas-en-maquina', 'dominadas-supinas', 'jalon-al-pecho', 'remo-con-mancuerna', 'press-arnold', 'deltoide-posterior-en-maquina', 'hip-thrust', 'paseo-del-granjero', 'extension-sobre-la-cabeza-en-polea-baja', 'elevacion-de-piernas-en-paralelas', 'curl-zottman', 'gemelos-en-smith', 'remo-en-polea-amplio', 'extension-de-muneca-con-barra', 'extension-de-muneca-con-mancuernas']);

// Redrawn animations: devices keep each file by its name, so a new drawing needs a new one.
const redrawn: Record<string, string> = { 'extension-sobre-la-cabeza-en-polea': 'extension-sobre-la-cabeza-en-polea-baja' };

/** Animation of a library exercise, or of one of your own that has the same name. */
export function exerciseFigure(exercise: Pick<Exercise, 'id' | 'name'>) {
  const id = [exercise.id, starterExercises[exercise.id], libraryId(exercise.name)].find((item) => item && available.has(item));
  if (!id) return null;
  const name = id.slice(2), file = redrawn[name] ?? name, base = `${import.meta.env.BASE_URL}exercises/${file}`;
  return { animation: `${base}.webp`, small: `${base}-small.webp`, still: `${base}-still.webp`, credit: fromFree.has(file) ? free : anatomy };
}
