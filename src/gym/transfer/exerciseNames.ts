import type { Exercise } from '../../types';
import { exerciseCatalog, exerciseKey, libraryId } from '../catalog';

/** Names other apps use, by the name of the library exercise. Equipment that changes the exercise is part of the name. */
const names: Record<string, string[]> = {
  'Press con mancuernas': ['Press de Banca (Mancuerna)', 'Bench Press (Dumbbell)'],
  'Press de banca inclinado': ['Incline Bench Press (Barbell)'],
  'Press de banca declinado': ['Decline Bench Press (Barbell)'],
  'Press inclinado con mancuernas': ['Press de Banca Inclinado (Mancuerna)', 'Incline Bench Press (Dumbbell)'],
  'Press de pecho en máquina': ['Chest Press (Machine)'],
  'Pec deck': ['Mariposa (Pec Deck)', 'Butterfly (Pec Deck)'],
  'Aperturas en máquina': ['Chest Fly (Machine)'],
  'Aperturas con mancuernas': ['Apertura de Pecho (Mancuerna)', 'Chest Fly (Dumbbell)'],
  'Cruce de poleas': ['Cable Fly Crossovers', 'Aperturas (Cable)'],
  'Fondos en paralelas': ['Fondos', 'Fondos de Pecho', 'Fondos de Tríceps', 'Chest Dip', 'Triceps Dip', 'Chest Dip (Weighted)', 'Triceps Dip (Weighted)'],
  'Flexiones': ['Push Up'],
  'Dominadas': ['Dominada', 'Dominada (Con Peso)', 'Dominada (Lastrada)', 'Pull Up', 'Pull Up (Weighted)'],
  'Dominadas supinas': ['Dominada Supina', 'Dominada Supina (Con Peso)', 'Dominada Supina (Lastrada)', 'Chin Up', 'Chin Up (Weighted)'],
  'Jalón al pecho': ['Lat Pulldown (Cable)', 'Lat Pulldown (Machine)', 'Jalón al Pecho (Máquina)'],
  'Jalón con agarre cerrado': ['Lat Pulldown - Close Grip (Cable)', 'Jalón al Pecho - Agarre Cerrado (Cable)'],
  'Remo con barra': ['Remo Inclinado (Barra)', 'Bent Over Row (Barbell)'],
  'Remo con mancuerna': ['Remo (Mancuerna)', 'Remo Inclinado (Mancuerna)', 'Bent Over Row (Dumbbell)', 'Dumbbell Row'],
  'Remo en polea baja': ['Remo Sentado con Cable - Agarre en V (Cable)', 'Seated Cable Row - V Grip (Cable)'],
  'Remo en polea amplio': ['Seated Cable Row - Bar Wide Grip'],
  'Remo en máquina': ['Remo Sentado (Máquina)', 'Seated Row (Machine)'],
  'Remo en T': ['T Bar Row', 'Remo en Barra T'],
  'Hiperextensiones': ['Extensión de Espalda (Hiperextensión)', 'Extensión de Espalda (Hiperextensión con Peso)', 'Back Extension (Hyperextension)', 'Back Extension (Weighted Hyperextension)'],
  'Press militar': ['Press de Hombros (Barra)', 'Press por Encima de la Cabeza (Barra)', 'Overhead Press (Barbell)', 'Shoulder Press (Barbell)'],
  'Press de hombros con mancuernas': ['Overhead Press (Dumbbell)', 'Shoulder Press (Dumbbell)'],
  'Press de hombros en máquina': ['Seated Shoulder Press (Machine)', 'Shoulder Press (Machine)'],
  'Elevaciones laterales': ['Elevación Lateral (Mancuerna)', 'Lateral Raise (Dumbbell)'],
  'Elevaciones laterales en polea': ['Elevación Lateral (Cable)', 'Lateral Raise (Cable)', 'Single Arm Lateral Raise (Cable)'],
  'Elevaciones frontales': ['Elevación Frontal (Mancuerna)', 'Front Raise (Dumbbell)'],
  'Pájaros': ['Rear Delt Reverse Fly (Dumbbell)', 'Apertura Inversa de Deltoides Posterior (Mancuerna)'],
  'Deltoide posterior en máquina': ['Rear Delt Reverse Fly (Machine)', 'Apertura Inversa de Deltoides Posterior (Máquina)'],
  'Encogimientos': ['Encogimiento de Hombros (Mancuerna)', 'Shrug (Dumbbell)'],
  'Curl con barra': ['Curl de Bíceps (Barra)', 'Bicep Curl (Barbell)'],
  'Curl con barra Z': ['Curl de Bíceps (Barra Z)', 'EZ Bar Biceps Curl'],
  'Curl con mancuernas': ['Curl de Bíceps (Mancuerna)', 'Bicep Curl (Dumbbell)'],
  'Curl en polea': ['Curl de Bíceps (Cable)', 'Bicep Curl (Cable)'],
  'Curl martillo': ['Curl de Martillo (Mancuerna)', 'Hammer Curl (Dumbbell)'],
  'Curl inclinado': ['Curl Inclinado Sentado (Mancuerna)', 'Seated Incline Curl (Dumbbell)'],
  'Curl concentrado': ['Curl de Concentración', 'Concentration Curl'],
  'Extensión de tríceps en polea': ['Triceps Pushdown', 'Jalón de Tríceps (Cable)'],
  'Extensión con cuerda': ['Triceps Rope Pushdown', 'Jalón de Tríceps con Cuerda (Cable)'],
  'Press francés': ['Skullcrusher (Barbell)', 'Rompecráneos (Barra)'],
  'Extensión sobre la cabeza': ['Triceps Extension (Dumbbell)', 'Extensión de Tríceps (Mancuerna)'],
  'Extensión sobre la cabeza en polea': ['Overhead Triceps Extension (Cable)', 'Extensión de Tríceps (Cable)'],
  'Press de banca agarre cerrado': ['Press de Banca - Agarre Cerrado (Barra)', 'Bench Press - Close Grip (Barbell)'],
  'Fondos en banco': ['Bench Dip'],
  'Patada de tríceps': ['Patada de Tríceps (Mancuerna)', 'Triceps Kickback (Dumbbell)'],
  'Sentadilla búlgara': ['Bulgarian Split Squat', 'Bulgarian Split Squat (Dumbbell)'],
  'Sentadilla hack': ['Hack Squat (Machine)', 'Squat (Machine)'],
  'Prensa de piernas': ['Press de Piernas (Máquina)', 'Leg Press (Machine)', 'Leg Press Horizontal (Machine)'],
  'Zancadas': ['Zancada (Mancuerna)', 'Lunge (Dumbbell)'],
  'Extensión de cuádriceps': ['Leg Extension (Machine)', 'Extensión de Pierna (Máquina)', 'Extensión de Piernas (Máquina)'],
  'Peso muerto rumano': ['Romanian Deadlift (Barbell)'],
  'Peso muerto rumano con mancuernas': ['Romanian Deadlift (Dumbbell)'],
  'Aductores en máquina': ['Aducción de Cadera (Máquina)', 'Hip Adduction (Machine)'],
  'Abductores en máquina': ['Abducción de Cadera (Máquina)', 'Hip Abduction (Machine)'],
  'Hip thrust': ['Hip Thrust (Barbell)', 'Empuje de Cadera (Barra)'],
  'Peso muerto sumo': ['Sumo Deadlift (Barbell)'],
  'Elevación de gemelos de pie': ['Standing Calf Raise (Machine)'],
  'Gemelos en Smith': ['Standing Calf Raise (Smith)'],
  'Elevación de gemelos sentado': ['Elevación de Gemelos Sentado (Máquina)', 'Seated Calf Raise (Machine)'],
  'Gemelos en prensa': ['Calf Press (Machine)'],
  'Crunch en polea': ['Cable Crunch', 'Crunch (Cable)'],
  'Elevación de piernas en paralelas': ['Leg Raise Parallel Bars'],
  'Giros rusos': ['Russian Twist (Bodyweight)', 'Giro Ruso (Peso Corporal)'],
  'Paseo del granjero': ['Farmers Walk', 'Caminata del Granjero'],
};
const library = new Map(exerciseCatalog.map((exercise) => [exercise.id, exercise]));
export const listed = new Map(Object.entries(names).flatMap(([name, others]) => others.map((other) => [exerciseKey(other), libraryId(name)] as const)));

/** What the words in parentheses mean, and how a name says the same without them. */
const equipment: Array<{ words: RegExp; name?: string; phrases: string[] }> = [
  // A Smith machine is a machine, but not the one a library exercise means.
  { words: /smith|multipower/, phrases: ['en smith'] },
  { words: /^(barra|barbell)$/, name: 'Barra', phrases: ['con barra', 'barbell'] },
  { words: /^(mancuernas?|dumbbells?)$/, name: 'Mancuernas', phrases: ['con mancuernas', 'con mancuerna', 'dumbbell'] },
  { words: /^(cable|polea)$/, name: 'Polea', phrases: ['en polea', 'con cable', 'cable'] },
  { words: /^(maquina|machine)$/, name: 'Máquina', phrases: ['en máquina', 'machine'] },
  { words: /^(peso-corporal|bodyweight)$/, name: 'Peso corporal', phrases: [] },
];
function parts(name: string) {
  const match = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(name);
  return match ? { base: match[1], tool: equipment.find((item) => item.words.test(exerciseKey(match[2]))) } : undefined;
}
export const equipmentOf = (name: string) => parts(name)?.tool?.name ?? 'Otro';

/** The exercise a name from another app stands for. Without a sure answer there is none: the user decides. */
export function recognize(name: string, exercises: Exercise[]): string | undefined {
  const key = exerciseKey(name);
  if (!key) return undefined;
  const chosen = exercises.find((exercise) => exercise.importNames?.some((item) => exerciseKey(item) === key));
  if (chosen) return chosen.id;
  // A library exercise may be shown through its older twin, which then holds the data.
  const shown = (id?: string) => id && (exercises.find((exercise) => exercise.id === id) ?? exercises.find((exercise) => exercise.name === library.get(id)?.name))?.id;
  const own = exercises.find((exercise) => exerciseKey(exercise.name) === key)?.id ?? shown(listed.get(key) ?? libraryId(name));
  if (own) return own;
  const { base, tool } = parts(name) ?? {};
  if (!base || !tool) return undefined;
  const same = libraryId(base);
  if (same && tool.name && library.get(same)?.equipment === tool.name) return shown(same);
  return shown(tool.phrases.flatMap((phrase) => [libraryId(`${base} ${phrase}`), libraryId(`${phrase} ${base}`)]).find(Boolean));
}

/** The exercises to save so that a name from another app stands for this one from now on, in this workspace. */
export function chooseName(name: string, id: string, exercises: Exercise[]): Exercise[] {
  const same = (item: string) => exerciseKey(item) === exerciseKey(name);
  return exercises.flatMap((exercise) => {
    const names = exercise.importNames ?? [], has = names.some(same);
    if (exercise.id === id) return has ? [] : [{ ...exercise, importNames: [...names, name] }];
    return has ? [{ ...exercise, importNames: names.filter((item) => !same(item)) }] : [];
  });
}
