import { gymText, locale } from '../i18n';
import type { Exercise } from '../types';

// Built-in library. An entry is copied into the synced workspace the first time it is used.
const groups: Record<string, Array<[string, string]>> = {
  'Pecho': [['Press de banca', 'Barra'], ['Press de banca inclinado', 'Barra'], ['Press de banca declinado', 'Barra'], ['Press con mancuernas', 'Mancuernas'], ['Press inclinado con mancuernas', 'Mancuernas'], ['Aperturas con mancuernas', 'Mancuernas'], ['Cruce de poleas', 'Polea'], ['Press de pecho en máquina', 'Máquina'], ['Contractora (pec deck)', 'Máquina'], ['Fondos en paralelas', 'Peso corporal'], ['Flexiones', 'Peso corporal']],
  'Espalda': [['Dominadas', 'Peso corporal'], ['Dominadas supinas', 'Peso corporal'], ['Jalón al pecho', 'Polea'], ['Jalón con agarre cerrado', 'Polea'], ['Remo con barra', 'Barra'], ['Remo con mancuerna', 'Mancuernas'], ['Remo en polea baja', 'Polea'], ['Remo en máquina', 'Máquina'], ['Remo en T', 'Barra'], ['Pullover en polea', 'Polea'], ['Peso muerto', 'Barra'], ['Hiperextensiones', 'Peso corporal']],
  'Hombros': [['Press militar', 'Barra'], ['Press de hombros con mancuernas', 'Mancuernas'], ['Press de hombros en máquina', 'Máquina'], ['Press Arnold', 'Mancuernas'], ['Elevaciones laterales', 'Mancuernas'], ['Elevaciones laterales en polea', 'Polea'], ['Elevaciones frontales', 'Mancuernas'], ['Pájaros', 'Mancuernas'], ['Face pull', 'Polea'], ['Deltoide posterior en máquina', 'Máquina'], ['Encogimientos', 'Mancuernas']],
  'Bíceps': [['Curl con barra', 'Barra'], ['Curl con barra Z', 'Barra'], ['Curl con mancuernas', 'Mancuernas'], ['Curl martillo', 'Mancuernas'], ['Curl inclinado', 'Mancuernas'], ['Curl predicador', 'Máquina'], ['Curl en polea', 'Polea'], ['Curl concentrado', 'Mancuernas']],
  'Tríceps': [['Extensión de tríceps en polea', 'Polea'], ['Extensión con cuerda', 'Polea'], ['Press francés', 'Barra'], ['Extensión sobre la cabeza', 'Mancuernas'], ['Press de banca agarre cerrado', 'Barra'], ['Fondos en banco', 'Peso corporal'], ['Patada de tríceps', 'Mancuernas']],
  'Piernas': [['Sentadilla', 'Barra'], ['Sentadilla frontal', 'Barra'], ['Sentadilla búlgara', 'Mancuernas'], ['Sentadilla hack', 'Máquina'], ['Sentadilla goblet', 'Mancuernas'], ['Prensa de piernas', 'Máquina'], ['Zancadas', 'Mancuernas'], ['Extensión de cuádriceps', 'Máquina'], ['Curl femoral tumbado', 'Máquina'], ['Curl femoral sentado', 'Máquina'], ['Peso muerto rumano', 'Barra'], ['Peso muerto rumano con mancuernas', 'Mancuernas'], ['Aductores en máquina', 'Máquina'], ['Abductores en máquina', 'Máquina']],
  'Glúteos': [['Hip thrust', 'Barra'], ['Puente de glúteos', 'Peso corporal'], ['Patada de glúteo en polea', 'Polea'], ['Peso muerto sumo', 'Barra']],
  'Gemelos': [['Elevación de gemelos de pie', 'Máquina'], ['Elevación de gemelos sentado', 'Máquina'], ['Gemelos en prensa', 'Máquina']],
  'Core': [['Plancha', 'Peso corporal'], ['Crunch', 'Peso corporal'], ['Crunch en polea', 'Polea'], ['Elevación de piernas colgado', 'Peso corporal'], ['Rueda abdominal', 'Otro'], ['Giros rusos', 'Peso corporal']],
  'Antebrazo': [['Curl de muñeca', 'Barra'], ['Paseo del granjero', 'Mancuernas']],
};

export const exerciseId = (name: string) => `x-${name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
export const exerciseCatalog: Exercise[] = Object.entries(groups).flatMap(([category, items]) => items.map(([name, equipment]) => ({ id: exerciseId(name), name, category, equipment })));

export const gymLabel = gymText;
/** The first workspaces were created with these exercises, before the library existed. */
export const starterExercises: Record<string, string> = {
  'incline-db': 'x-press-inclinado-con-mancuernas', 'chest-row': 'x-remo-en-maquina',
  'lateral-raise': 'x-elevaciones-laterales', 'calf-raise': 'x-elevacion-de-gemelos-de-pie',
};
const builtIn = new Set([...exerciseCatalog.map((exercise) => exercise.id), ...Object.keys(starterExercises)]);

/** Everything the user can choose, with the library's own names in the interface language. */
export function allExercises(saved: Exercise[]): Exercise[] {
  const ids = new Set(saved.map((exercise) => exercise.id));
  const known = [...saved, ...exerciseCatalog.filter((exercise) => !ids.has(exercise.id))].map((exercise) => builtIn.has(exercise.id) ? { ...exercise, name: gymText(exercise.name) } : exercise);
  // An old starter exercise takes the place of its twin in the library, unless both already hold data.
  const taken = new Set(known.filter((exercise) => exercise.id in starterExercises).map((exercise) => exercise.name));
  return known.filter((exercise) => ids.has(exercise.id) || !taken.has(exercise.name)).sort((a, b) => a.name.localeCompare(b.name, locale));
}
