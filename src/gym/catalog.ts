import { gymText, locale } from '../i18n';
import { gymEn } from '../i18n/en';
import type { Exercise } from '../types';

// Built-in library. An entry is copied into the synced workspace the first time it is used.
// Workouts and routines point to the id, so a renamed exercise carries its first name to keep it.
const groups: Record<string, Array<[name: string, equipment: string, firstName?: string]>> = {
  'Pecho': [['Press de banca', 'Barra'], ['Press de banca inclinado', 'Barra'], ['Press de banca declinado', 'Barra'], ['Press con mancuernas', 'Mancuernas'], ['Press inclinado con mancuernas', 'Mancuernas'], ['Aperturas con mancuernas', 'Mancuernas'], ['Cruce de poleas', 'Polea'], ['Press de pecho en máquina', 'Máquina'], ['Pec deck', 'Máquina', 'Contractora (pec deck)'], ['Aperturas en máquina', 'Máquina'], ['Fondos en paralelas', 'Peso corporal'], ['Flexiones', 'Peso corporal']],
  'Espalda': [['Dominadas de espalda', 'Peso corporal', 'Dominadas'], ['Jalón al pecho', 'Polea'], ['Jalón con agarre cerrado', 'Polea'], ['Remo con barra', 'Barra'], ['Remo con mancuerna', 'Mancuernas'], ['Remo en polea estrecho', 'Polea', 'Remo en polea baja'], ['Remo en polea amplio', 'Polea'], ['Remo en máquina', 'Máquina'], ['Remo en T', 'Barra'], ['Pullover en polea', 'Polea'], ['Peso muerto', 'Barra'], ['Hiperextensiones', 'Peso corporal']],
  'Hombros': [['Press militar', 'Barra'], ['Press de hombros con mancuernas', 'Mancuernas'], ['Press de hombros en máquina', 'Máquina'], ['Press Arnold', 'Mancuernas'], ['Elevaciones laterales', 'Mancuernas'], ['Elevaciones laterales en polea', 'Polea'], ['Elevaciones frontales', 'Mancuernas'], ['Pájaros', 'Mancuernas'], ['Face pull', 'Polea'], ['Deltoide posterior en máquina', 'Máquina'], ['Encogimientos', 'Mancuernas']],
  'Bíceps': [['Curl con barra', 'Barra'], ['Curl con barra Z', 'Barra'], ['Curl con mancuernas', 'Mancuernas'], ['Curl martillo', 'Mancuernas'], ['Curl inclinado', 'Mancuernas'], ['Curl predicador', 'Máquina'], ['Curl en polea', 'Polea'], ['Curl concentrado', 'Mancuernas'], ['Curl Zottman', 'Mancuernas'], ['Dominadas de bíceps', 'Peso corporal', 'Dominadas supinas']],
  'Tríceps': [['Tríceps en polea con barra', 'Polea', 'Extensión de tríceps en polea'], ['Tríceps en polea con cuerda', 'Polea', 'Extensión con cuerda'], ['Press francés', 'Barra'], ['Extensión sobre la cabeza', 'Mancuernas'], ['Extensión sobre la cabeza en polea', 'Polea'], ['Press de banca agarre cerrado', 'Barra'], ['Fondos en banco', 'Peso corporal'], ['Patada de tríceps', 'Mancuernas']],
  'Piernas': [['Sentadilla', 'Barra'], ['Sentadilla frontal', 'Barra'], ['Sentadilla búlgara', 'Mancuernas'], ['Sentadilla hack', 'Máquina'], ['Sentadilla goblet', 'Mancuernas'], ['Prensa de piernas', 'Máquina'], ['Zancadas', 'Mancuernas'], ['Extensión de cuádriceps', 'Máquina'], ['Curl femoral tumbado', 'Máquina'], ['Curl femoral sentado', 'Máquina'], ['Peso muerto rumano', 'Barra'], ['Peso muerto rumano con mancuernas', 'Mancuernas'], ['Aductores en máquina', 'Máquina'], ['Abductores en máquina', 'Máquina']],
  'Glúteos': [['Hip thrust', 'Barra'], ['Puente de glúteos', 'Peso corporal'], ['Patada de glúteo en polea', 'Polea'], ['Peso muerto sumo', 'Barra']],
  'Gemelos': [['Gemelos de pie', 'Máquina', 'Elevación de gemelos de pie'], ['Gemelos en Smith', 'Máquina'], ['Gemelos sentado', 'Máquina', 'Elevación de gemelos sentado'], ['Gemelos en prensa', 'Máquina']],
  'Core': [['Plancha', 'Peso corporal'], ['Crunch', 'Peso corporal'], ['Crunch en polea', 'Polea'], ['Elevación de piernas en barra', 'Peso corporal', 'Elevación de piernas colgado'], ['Elevación de piernas en paralelas', 'Peso corporal'], ['Rueda abdominal', 'Otro'], ['Giros rusos', 'Peso corporal']],
  'Antebrazo': [['Curl de muñeca con barra', 'Barra', 'Curl de muñeca'], ['Curl de muñeca con mancuernas', 'Mancuernas'], ['Extensión de muñeca con barra', 'Barra'], ['Extensión de muñeca con mancuernas', 'Mancuernas'], ['Paseo del granjero', 'Mancuernas']],
};

/** Other names people use for the same exercise, for the search and for the AI. */
const aliases: Record<string, string[]> = {
  'x-contractora-pec-deck': ['Contractora de pecho', 'Mariposa', 'Butterfly'],
  'x-aperturas-en-maquina': ['Apertura en máquina para pecho', 'Machine chest fly'],
  'x-aperturas-con-mancuernas': ['Apertura de pecho con mancuerna', 'Aperturas en banco plano', 'Aperturas tumbado en banco'],
  'x-press-de-banca-inclinado': ['Press inclinado con barra'],
  'x-cruce-de-poleas': ['Cables cruzados', 'Cables cruzados para pecho', 'Cruces en polea', 'Cable fly'],
  'x-dominadas-supinas': ['Dominada supina', 'Dominada para bíceps', 'Dominadas de espalda y bíceps palmas a la cara', 'Chin-up'],
  'x-dominadas': ['Dominadas pronas', 'Dominada supina para espalda', 'Dominadas de espalda y bíceps palmas hacia fuera', 'Pull-up'],
  'x-remo-en-polea-baja': ['Remo sentado con cable', 'Remo sentado con cable agarre estrecho', 'Remo Gironda', 'Seated cable row'],
  'x-remo-en-polea-amplio': ['Remo sentado con cable agarre amplio', 'Remo en polea agarre ancho', 'Wide seated cable row'],
  'x-hiperextensiones': ['Extensión de espalda', 'Extensiones lumbares', 'Espalda baja', 'Hiperextensión con peso', 'Hyperextension'],
  'x-elevaciones-laterales-en-polea': ['Elevación lateral a un brazo', 'Elevación lateral con cable', 'One-arm cable lateral raise'],
  'x-curl-inclinado': ['Bíceps en banco inclinado', 'Curl en banco inclinado'],
  'x-extension-de-triceps-en-polea': ['Jalón de tríceps en polea', 'Jalón de tríceps con agarre recto', 'Tríceps con barra recta'],
  'x-extension-con-cuerda': ['Jalón de tríceps con cuerda'],
  'x-extension-sobre-la-cabeza': ['Extensión de tríceps por encima de la cabeza', 'Extensión tras nuca'],
  'x-extension-sobre-la-cabeza-en-polea': ['Extensión de tríceps por encima de la cabeza con cable', 'Extensión tras nuca en polea'],
  'x-sentadilla': ['Sentadilla con barra', 'Sentadilla trasera', 'Back squat'],
  'x-sentadilla-hack': ['Sentadilla en máquina', 'Sentadilla inclinada en máquina', 'Hack'],
  'x-extension-de-cuadriceps': ['Extensión de pierna', 'Extensiones de piernas'],
  'x-curl-femoral-tumbado': ['Curl de piernas acostado', 'Curl de pierna tumbado'],
  'x-curl-femoral-sentado': ['Curl de piernas sentado', 'Curl de pierna sentado'],
  'x-gemelos-en-smith': ['Elevación de gemelos de pie en Smith', 'Elevación de gemelos en multipower'],
  'x-gemelos-en-prensa': ['Press de pantorrilla', 'Elevación de gemelos en prensa'],
  'x-elevacion-de-piernas-colgado': ['Levantamiento de piernas en barra', 'Abdominales en barra'],
  'x-elevacion-de-piernas-en-paralelas': ['Elevación de piernas en barras paralelas', 'Abdominales en paralelas', 'Silla romana'],
  'x-curl-de-muneca': ['Curl de muñeca palmas arriba con barra', 'Wrist curl'],
  'x-curl-de-muneca-con-mancuernas': ['Curl de muñeca palmas arriba con mancuernas'],
  'x-extension-de-muneca-con-barra': ['Extensión de muñeca sentado con barra', 'Curl de muñeca inverso con barra'],
  'x-extension-de-muneca-con-mancuernas': ['Extensión de muñeca sentado con mancuernas', 'Curl de muñeca inverso con mancuernas'],
};

export const exerciseKey = (name: string) => name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const exerciseId = (name: string) => `x-${exerciseKey(name)}`;
export const exerciseCatalog: Exercise[] = Object.entries(groups).flatMap(([category, items]) => items.map(([name, equipment, firstName]) => ({ id: exerciseId(firstName ?? name), name, category, equipment })));
const library = new Map(exerciseCatalog.map((exercise) => [exercise.id, exercise]));

/** The first workspaces were created with these exercises, before the library existed. */
export const starterExercises: Record<string, string> = {
  'incline-db': 'x-press-inclinado-con-mancuernas', 'chest-row': 'x-remo-en-maquina',
  'lateral-raise': 'x-elevaciones-laterales', 'calf-raise': 'x-elevacion-de-gemelos-de-pie',
};

/** Every name a library exercise answers to, current and old, in both languages. */
export const otherNames = (id: string) => { const own = library.get(id) ?? library.get(starterExercises[id]); return own ? [own.name, gymEn[own.name], own.id.slice(2), ...(aliases[own.id] ?? [])] : []; };
const byName = new Map(exerciseCatalog.flatMap((exercise) => otherNames(exercise.id).map((name) => [exerciseKey(name), exercise.id] as const)));
/** The library exercise that goes by this name, if any. */
export const libraryId = (name: string) => byName.get(exerciseKey(name));

const fillers = new Set(['a', 'al', 'con', 'de', 'del', 'el', 'en', 'la', 'las', 'los', 'para', 'por', 'un', 'una', 'the', 'with', 'on']);
/** Accents, word order and small words do not matter; every other word must begin a word of the exercise. */
export function matchesExercise(exercise: Exercise, query: string) {
  const words = exerciseKey(query).split('-').filter(Boolean);
  const wanted = words.filter((word) => !fillers.has(word));
  const text = [exercise.name, gymText(exercise.category), gymText(exercise.equipment), ...otherNames(exercise.id)].map((name) => `-${exerciseKey(name)}`).join('');
  return (wanted.length ? wanted : words).every((word) => text.includes(`-${word}`));
}

export const gymLabel = gymText;
/** The library decides the name and muscle of its exercises: a saved copy may hold older ones. */
function shownName(exercise: Exercise) {
  if (exercise.id === 'chest-row') return gymText(exercise.name);
  return gymText((library.get(exercise.id) ?? library.get(starterExercises[exercise.id]))?.name ?? '') || exercise.name;
}

/** Everything the user can choose, with the library's own names in the interface language. */
export function allExercises(saved: Exercise[]): Exercise[] {
  const ids = new Set(saved.map((exercise) => exercise.id));
  const known = [...saved, ...exerciseCatalog.filter((exercise) => !ids.has(exercise.id))].map((exercise) => ({ ...exercise, name: shownName(exercise), category: library.get(exercise.id)?.category ?? exercise.category }));
  // An old starter exercise takes the place of its twin in the library, unless both already hold data.
  const taken = new Set(known.filter((exercise) => exercise.id in starterExercises).map((exercise) => exercise.name));
  return known.filter((exercise) => ids.has(exercise.id) || !taken.has(exercise.name)).sort((a, b) => a.name.localeCompare(b.name, locale));
}
