import { t } from '../i18n';
import { exerciseCatalog, exerciseId } from './catalog';
import type { Exercise } from '../types';

// Files in public/exercises, named after the library id without its "x-". Credits are in that folder.
const available = new Set(exerciseCatalog.map((exercise) => exercise.id));

// The first workspaces were created with these exercises, before the library existed.
const starter: Record<string, string> = {
  'incline-db': 'x-press-inclinado-con-mancuernas', 'chest-row': 'x-remo-en-maquina',
  'lateral-raise': 'x-elevaciones-laterales', 'calf-raise': 'x-elevacion-de-gemelos-de-pie',
};

// Where the collection has no exact match, the detail says what differs.
const notes: Record<string, string> = {
  'x-jalon-al-pecho': t('En el dibujo el agarre es estrecho y supino. Con agarre ancho, el recorrido es el mismo.'),
  'x-remo-con-mancuerna': t('En el dibujo se hace con las dos manos a la vez.'),
  'x-press-arnold': t('El dibujo no muestra el giro: empieza con las palmas hacia ti y gíralas al subir.'),
  'x-deltoide-posterior-en-maquina': t('En el dibujo se hace en poleas.'),
  'x-hip-thrust': t('En el dibujo se hace con mancuerna.'),
  'x-paseo-del-granjero': t('En el dibujo se abraza un disco. Lleva una mancuerna en cada mano, con los brazos estirados.'),
};

/** Animation of a library exercise, or of one of your own that has the same name. */
export function exerciseFigure(exercise: Pick<Exercise, 'id' | 'name'>) {
  const id = [exercise.id, starter[exercise.id], exerciseId(exercise.name)].find((item) => item && available.has(item));
  if (!id) return null;
  const base = `${import.meta.env.BASE_URL}exercises/${id.slice(2)}`;
  return { animation: `${base}.webp`, small: `${base}-small.webp`, still: `${base}-still.webp`, note: notes[id] };
}
