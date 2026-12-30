import { language } from '../i18n';
import { muscleEn } from '../i18n/en';
import type { Exercise } from '../types';
import { exerciseCatalog, libraryId, starterExercises } from './catalog';

// Muscles of every library exercise, by its name: the ones that make the movement, then the ones that help or hold the position.
const muscles: Record<string, [direct: string, indirect: string]> = {
  // Pecho
  'Press de banca': ['Pectoral mayor', 'Tríceps, Deltoides anterior'],
  'Press de banca inclinado': ['Pectoral superior, Deltoides anterior', 'Tríceps'],
  'Press de banca declinado': ['Pectoral inferior', 'Tríceps, Deltoides anterior'],
  'Press con mancuernas': ['Pectoral mayor', 'Tríceps, Deltoides anterior'],
  'Press inclinado con mancuernas': ['Pectoral superior, Deltoides anterior', 'Tríceps'],
  'Aperturas con mancuernas': ['Pectoral mayor', 'Deltoides anterior, Bíceps'],
  'Cruce de poleas': ['Pectoral mayor', 'Deltoides anterior'],
  'Press de pecho en máquina': ['Pectoral mayor', 'Tríceps, Deltoides anterior'],
  'Pec deck': ['Pectoral mayor', 'Deltoides anterior'],
  'Aperturas en máquina': ['Pectoral mayor', 'Deltoides anterior'],
  'Fondos en paralelas': ['Pectoral inferior, Tríceps', 'Deltoides anterior'],
  'Flexiones': ['Pectoral mayor', 'Tríceps, Deltoides anterior, Serrato anterior, Recto abdominal'],
  // Espalda
  'Dominadas de espalda': ['Dorsal ancho', 'Bíceps, Braquial, Redondo mayor, Romboides, Trapecio medio e inferior'],
  'Jalón al pecho': ['Dorsal ancho', 'Bíceps, Braquial, Redondo mayor, Romboides, Trapecio medio e inferior'],
  'Jalón con agarre cerrado': ['Dorsal ancho', 'Bíceps, Braquial, Redondo mayor, Romboides, Trapecio medio e inferior'],
  'Remo con barra': ['Dorsal ancho, Romboides, Trapecio medio e inferior', 'Bíceps, Braquial, Deltoides posterior, Erectores de la columna'],
  'Remo con mancuerna': ['Dorsal ancho, Romboides, Trapecio medio e inferior', 'Bíceps, Braquial, Deltoides posterior'],
  'Remo en polea estrecho': ['Dorsal ancho, Romboides, Trapecio medio e inferior', 'Bíceps, Braquial, Deltoides posterior, Erectores de la columna'],
  'Remo en polea amplio': ['Romboides, Trapecio medio e inferior, Dorsal ancho', 'Deltoides posterior, Bíceps, Braquial, Erectores de la columna'],
  'Remo en máquina': ['Dorsal ancho, Romboides, Trapecio medio e inferior', 'Bíceps, Braquial, Deltoides posterior'],
  'Remo en T': ['Dorsal ancho, Romboides, Trapecio medio e inferior', 'Bíceps, Braquial, Deltoides posterior, Erectores de la columna'],
  'Pullover en polea': ['Dorsal ancho', 'Redondo mayor, Tríceps, Pectoral mayor'],
  'Peso muerto': ['Glúteo mayor, Isquiotibiales, Erectores de la columna', 'Cuádriceps, Aductores, Trapecio, Dorsal ancho, Flexores del antebrazo'],
  'Hiperextensiones': ['Erectores de la columna', 'Glúteo mayor, Isquiotibiales'],
  // Hombros
  'Press militar': ['Deltoides anterior', 'Deltoides lateral, Tríceps, Pectoral superior, Trapecio'],
  'Press de hombros con mancuernas': ['Deltoides anterior', 'Deltoides lateral, Tríceps, Pectoral superior, Trapecio'],
  'Press de hombros en máquina': ['Deltoides anterior', 'Deltoides lateral, Tríceps, Pectoral superior'],
  'Press Arnold': ['Deltoides anterior', 'Deltoides lateral, Tríceps, Pectoral superior, Trapecio'],
  'Elevaciones laterales': ['Deltoides lateral', 'Supraespinoso, Deltoides anterior, Trapecio'],
  'Elevaciones laterales en polea': ['Deltoides lateral', 'Supraespinoso, Deltoides anterior, Trapecio'],
  'Elevaciones frontales': ['Deltoides anterior', 'Deltoides lateral, Pectoral superior, Trapecio'],
  'Pájaros': ['Deltoides posterior', 'Romboides, Trapecio medio e inferior'],
  'Face pull': ['Deltoides posterior', 'Romboides, Trapecio medio e inferior, Rotadores externos del hombro'],
  'Deltoide posterior en máquina': ['Deltoides posterior', 'Romboides, Trapecio medio e inferior'],
  'Encogimientos': ['Trapecio superior', 'Elevador de la escápula, Flexores del antebrazo'],
  // Bíceps
  'Curl con barra': ['Bíceps', 'Braquial, Braquiorradial, Flexores del antebrazo'],
  'Curl con barra Z': ['Bíceps', 'Braquial, Braquiorradial, Flexores del antebrazo'],
  'Curl con mancuernas': ['Bíceps', 'Braquial, Braquiorradial, Flexores del antebrazo'],
  'Curl martillo': ['Braquial, Braquiorradial, Bíceps', 'Flexores del antebrazo'],
  'Curl inclinado': ['Bíceps', 'Braquial, Braquiorradial'],
  'Curl predicador': ['Bíceps, Braquial', 'Braquiorradial'],
  'Curl en polea': ['Bíceps', 'Braquial, Braquiorradial, Flexores del antebrazo'],
  'Curl concentrado': ['Bíceps', 'Braquial, Braquiorradial'],
  'Curl Zottman': ['Bíceps, Braquiorradial, Braquial', 'Flexores del antebrazo, Extensores del antebrazo'],
  'Dominadas de bíceps': ['Bíceps, Dorsal ancho', 'Braquial, Redondo mayor, Romboides, Trapecio medio e inferior'],
  // Tríceps
  'Tríceps en polea con barra': ['Tríceps', ''],
  'Tríceps en polea con cuerda': ['Tríceps', ''],
  'Press francés': ['Tríceps', ''],
  'Extensión sobre la cabeza': ['Tríceps', ''],
  'Extensión sobre la cabeza en polea': ['Tríceps', ''],
  'Press de banca agarre cerrado': ['Tríceps', 'Pectoral mayor, Deltoides anterior'],
  'Fondos en banco': ['Tríceps', 'Pectoral mayor, Deltoides anterior'],
  'Patada de tríceps': ['Tríceps', 'Deltoides posterior'],
  // Piernas
  'Sentadilla': ['Cuádriceps, Glúteo mayor', 'Aductores, Isquiotibiales, Erectores de la columna'],
  'Sentadilla frontal': ['Cuádriceps', 'Glúteo mayor, Aductores, Erectores de la columna, Recto abdominal'],
  'Sentadilla búlgara': ['Cuádriceps, Glúteo mayor', 'Aductores, Isquiotibiales, Glúteo medio'],
  'Sentadilla hack': ['Cuádriceps', 'Glúteo mayor, Aductores'],
  'Sentadilla goblet': ['Cuádriceps', 'Glúteo mayor, Aductores, Erectores de la columna, Recto abdominal'],
  'Prensa de piernas': ['Cuádriceps', 'Glúteo mayor, Aductores, Isquiotibiales'],
  'Zancadas': ['Cuádriceps, Glúteo mayor', 'Aductores, Isquiotibiales, Glúteo medio'],
  'Extensión de cuádriceps': ['Cuádriceps', ''],
  'Curl femoral tumbado': ['Isquiotibiales', 'Gemelos'],
  'Curl femoral sentado': ['Isquiotibiales', 'Gemelos'],
  'Peso muerto rumano': ['Isquiotibiales, Glúteo mayor', 'Erectores de la columna, Aductores, Flexores del antebrazo'],
  'Peso muerto rumano con mancuernas': ['Isquiotibiales, Glúteo mayor', 'Erectores de la columna, Aductores, Flexores del antebrazo'],
  'Aductores en máquina': ['Aductores', ''],
  'Abductores en máquina': ['Glúteo medio, Glúteo menor', 'Tensor de la fascia lata, Glúteo mayor'],
  // Glúteos
  'Hip thrust': ['Glúteo mayor', 'Isquiotibiales, Cuádriceps, Aductores'],
  'Puente de glúteos': ['Glúteo mayor', 'Isquiotibiales, Erectores de la columna'],
  'Patada de glúteo en polea': ['Glúteo mayor', 'Isquiotibiales'],
  'Peso muerto sumo': ['Glúteo mayor, Cuádriceps, Aductores', 'Isquiotibiales, Erectores de la columna, Trapecio, Flexores del antebrazo'],
  // Gemelos
  'Gemelos de pie': ['Gemelos', 'Sóleo'],
  'Gemelos en Smith': ['Gemelos', 'Sóleo'],
  'Gemelos sentado': ['Sóleo', 'Gemelos'],
  'Gemelos en prensa': ['Gemelos', 'Sóleo'],
  // Core
  'Plancha': ['Recto abdominal, Transverso abdominal', 'Oblicuos, Glúteo mayor, Serrato anterior'],
  'Crunch': ['Recto abdominal', 'Oblicuos'],
  'Crunch en polea': ['Recto abdominal', 'Oblicuos'],
  'Elevación de piernas en barra': ['Recto abdominal, Flexores de la cadera', 'Oblicuos, Flexores del antebrazo'],
  'Elevación de piernas en paralelas': ['Recto abdominal, Flexores de la cadera', 'Oblicuos'],
  'Rueda abdominal': ['Recto abdominal', 'Oblicuos, Transverso abdominal, Dorsal ancho'],
  'Giros rusos': ['Oblicuos', 'Recto abdominal, Flexores de la cadera'],
  // Antebrazo
  'Curl de muñeca con barra': ['Flexores del antebrazo', ''],
  'Curl de muñeca con mancuernas': ['Flexores del antebrazo', ''],
  'Extensión de muñeca con barra': ['Extensores del antebrazo', ''],
  'Extensión de muñeca con mancuernas': ['Extensores del antebrazo', ''],
  'Paseo del granjero': ['Flexores del antebrazo, Trapecio superior', 'Oblicuos, Recto abdominal, Erectores de la columna, Cuádriceps, Glúteo mayor'],
};

const byId = new Map(exerciseCatalog.map((exercise) => [exercise.id, muscles[exercise.name]]));
/** Written as a sentence: only the first muscle keeps its capital. */
const sentence = (list: string) => list.split(', ').map((name, index) => { const shown = language === 'en' ? muscleEn[name] ?? name : name; return index ? shown.toLowerCase() : shown; }).join(', ');

/** Muscles of a library exercise, or of one of your own that has the same name. Null when they are not known. */
export function exerciseMuscles(exercise: Pick<Exercise, 'id' | 'name'>) {
  const found = byId.get(exercise.id) ?? byId.get(starterExercises[exercise.id]) ?? byId.get(libraryId(exercise.name) ?? '');
  return found ? { direct: sentence(found[0]), indirect: found[1] ? sentence(found[1]) : '' } : null;
}

/** For the tests: every name used above, and the exercises it is written for. */
export const muscleNames = [...new Set(Object.values(muscles).flat().flatMap((list) => list.split(', ')).filter(Boolean))];
export const muscleExercises = Object.keys(muscles);
