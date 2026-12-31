import { SheetExit } from '../../lib/pageMotion';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Download, Plus, Upload } from 'lucide-react';
import { locale, t } from '../../i18n';
import { saveFile } from '../../lib/saveFile';
import { useWorkspace } from '../../store/useWorkspace';
import { allExercises } from '../../gym/catalog';
import { readWorkouts } from '../../gym/transfer/formats';
import { hevyCsv } from '../../gym/transfer/hevy';
import { applyPlan, planImport, type ImportPlan, type Pairing } from '../../gym/transfer/plan';
import type { Exercise } from '../../types';
import { ExerciseFigure } from './ExerciseFigure';
import { ExercisePicker } from './ExercisePicker';

const date = (value: Date) => value.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });

/** Brings workouts from another app and takes them out in the same format. */
export function WorkoutTransfer() {
  const custom = useWorkspace((state) => state.exercises), workouts = useWorkspace((state) => state.workouts);
  const exercises = useMemo(() => allExercises(custom), [custom]);
  const names = useMemo(() => new Map(exercises.map((exercise) => [exercise.id, exercise])), [exercises]);
  function createExercise(name: string, category: string) {
    const exercise = { id: crypto.randomUUID(), name, category: category || t('Otro'), equipment: t('Otro') };
    useWorkspace.getState().addExercise(exercise);
    return exercise;
  }
  const input = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  async function open(file: File) {
    const text = await file.text().catch(() => null);
    if (text == null) { window.alert(t('No se ha podido leer el archivo.')); return; }
    const read = readWorkouts(text);
    if (!read) window.alert(t('Este archivo no tiene un formato conocido. Por ahora se aceptan los CSV de Hevy.'));
    else if (!read.workouts.length) window.alert(t('Este archivo no tiene entrenos que se puedan leer.'));
    else setPlan(planImport(read, workouts, exercises));
  }
  return <div className="gym-transfer">
    <input ref={input} type="file" hidden accept=".csv,text/csv,text/comma-separated-values,text/plain" aria-label={t('Archivo de entrenos')} onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void open(file); event.currentTarget.value = ''; }} />
    <button type="button" className="secondary-button" onClick={() => input.current?.click()}><Download size={14} />{t('Importar entrenos')}</button>
    {workouts.length > 0 && <button type="button" className="secondary-button" onClick={() => void saveFile(`NoteHub-${new Date().toLocaleDateString('sv')}.csv`, 'text/csv', hevyCsv(workouts, exercises))}><Upload size={14} />{t('Exportar entrenos')}</button>}
    {plan && <ImportSheet plan={plan} names={names} onClose={() => setPlan(null)}
      pick={(onPick, onClose) => <ExercisePicker single exercises={exercises} onCreate={createExercise} onClose={onClose} onAdd={([id]) => onPick(id)} />} onSave={(pairing) => {
      const result = applyPlan(plan, pairing, exercises);
      // Library exercises join the synced workspace once they are part of something saved.
      const saved = new Set([...useWorkspace.getState().exercises, ...result.exercises].map((exercise) => exercise.id));
      const used = new Set(result.workouts.flatMap((workout) => workout.exercises.map((log) => log.exerciseId)));
      useWorkspace.getState().importWorkouts(result.workouts, [...result.exercises, ...exercises.filter((exercise) => used.has(exercise.id) && !saved.has(exercise.id))]);
      setPlan(null);
    }} />}
  </div>;
}

/** What the file would add, before anything is saved. */
function ImportSheet({ plan, names, pick, onClose, onSave }: {
  plan: ImportPlan; names: Map<string, Exercise>; pick: (onPick: (id: string) => void, onClose: () => void) => ReactNode; onClose: () => void; onSave: (pairing: Pairing) => void;
}) {
  const [pairing, setPairing] = useState<Pairing>(new Map());
  const [choosing, setChoosing] = useState<string | null>(null);
  useEffect(() => { const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); }; window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close); }, [onClose]);
  const { workouts, repeated, file } = plan;
  const count = workouts.length, starts = workouts.map((workout) => workout.start.getTime());
  const sets = plan.names.reduce((sum, item) => sum + item.sets, 0);
  const unknown = plan.names.filter((item) => !item.known), known = plan.names.filter((item) => item.known);
  const pair = (name: string, id: string | undefined) => setPairing(new Map(pairing).set(name, id));
  const row = ({ name, known: found }: ImportPlan['names'][number]) => {
    const exercise = names.get((pairing.has(name) ? pairing.get(name) : found) ?? '');
    return <button type="button" className="gym-pair" key={name} aria-label={t`Cambiar el ejercicio de ${name}`} onClick={() => setChoosing(name)}>
      {exercise ? <ExerciseFigure exercise={exercise} /> : <span className="gym-figure"><Plus size={18} /></span>}
      <span><strong>{name}</strong><small>{exercise?.name ?? t('Se crea nuevo')}</small></span><ChevronRight size={18} />
    </button>;
  };
  return <div className="modal-backdrop gym-backdrop" onMouseDown={onClose}><SheetExit leave={() => { if (!pairing.size || window.confirm(t('¿Descartar los cambios?'))) onClose(); }} />
    <div className="gym-sheet" role="dialog" aria-label={t('Importar entrenos')} onMouseDown={(event) => event.stopPropagation()}>
      <div className="gym-sheet-body gym-import">
        <h2>{t`Importar de ${file.format.name}`}</h2>
        <p className="gym-import-total">{count === 1 ? t('1 entreno nuevo') : count ? t`${count} entrenos nuevos` : t('No hay entrenos nuevos')}</p>
        {count > 0 && <p>{date(new Date(Math.min(...starts)))} – {date(new Date(Math.max(...starts)))} · {sets} {t('series')}</p>}
        {repeated > 0 && <p>{repeated === 1 ? t('1 ya estaba y no se repite.') : t`${repeated} ya estaban y no se repiten.`}</p>}
        {file.skipped > 0 && <p>{file.skipped === 1 ? t('1 fila sin datos no se importa.') : t`${file.skipped} filas sin datos no se importan.`}</p>}
        {unknown.length > 0 && <><h3>{t('Sin reconocer')} · {unknown.length}</h3><p>{t('Elige a qué ejercicio corresponde cada uno. Los que dejes así se crean nuevos.')}</p>{unknown.map(row)}</>}
        {known.length > 0 && <details><summary>{t('Reconocidos')} · {known.length}<ChevronDown size={18} /></summary>{known.map(row)}</details>}
      </div>
      <div className="gym-sheet-foot"><button type="button" className="gym-text" onClick={onClose}>{t('Cancelar')}</button><button type="button" className="gym-pill" disabled={!count} onClick={() => onSave(pairing)}>{t('Importar')}{count ? ` ${count}` : ''}</button></div>
    </div>
    {choosing != null && pick((id) => { pair(choosing, id); setChoosing(null); }, () => setChoosing(null))}
  </div>;
}
