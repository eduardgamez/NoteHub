import { SlidingSet } from '../SlidingSet';
import { useSwipeRows } from '../../gym/swipeRow';
import { TabHeader } from '../PageHeader';
import { monday } from '../../lib/dates';
import { keepAboveKeyboard } from '../../native/keyboard';
import { locale, t } from '../../i18n';
import { Fragment, useEffect, useMemo, useState, useRef, type ReactNode } from 'react';
import { ArrowUp, Check, ChevronDown, ChevronLeft, MoreHorizontal, Plus, Search, Timer, Trophy, X } from 'lucide-react';
import { useWorkspace } from '../../store/useWorkspace';
import { useGymDraft } from '../../gym/draft';
import { clock, num } from '../../gym/format';
import { WorkoutCalendar } from './WorkoutCalendar';
import { bodyShare } from '../../gym/bodyweight';
import { allExercises, exerciseCatalog, gymLabel, matchesExercise } from '../../gym/catalog';
import {
  DEFAULT_REST, bestWeights, canTick, completedSets, exerciseHistory, exerciseLog, finishedWorkout, lastSetAt, newWorkout, previousSets,
  recordCounts, recordList, restsBefore, routineFromWorkout, savedSet, tickSet, weeklyTotals, workoutMinutes, workoutVolume,
} from '../../gym/workout';
import { WorkoutTransfer } from './WorkoutTransfer';
import { ExerciseDemo, ExerciseFigure } from './ExerciseFigure';
import type { Exercise, Routine, Workout, WorkoutExerciseLog, WorkoutSet, WorkoutSetType } from '../../types';

type Tab = 'entrenar' | 'historial' | 'ejercicios';
type ExerciseMap = Map<string, Exercise>;
const tabs: Array<[Tab, string]> = [['entrenar', t('Entrenar')], ['historial', t('Historial')], ['ejercicios', t('Ejercicios')]];
const day = (iso: string) => new Date(iso).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
const hour = (iso: string) => new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
// On body weight exercises the weight is what was added, so none at all is not "0 kg".
// Time and distance come from other apps; they stand in for the repetitions a set does not have.
const effort = (set: WorkoutSet) => set.reps || !set.metrics ? '' : [set.metrics.duration_seconds && clock(set.metrics.duration_seconds), set.metrics.distance_km && `${num(set.metrics.distance_km)} km`].filter(Boolean).join(' · ');
const setText = (id: string, set: WorkoutSet) => effort(set) ? `${set.weight ? `${num(set.weight)} kg · ` : ''}${effort(set)}` : bodyShare(id) == null ? `${num(set.weight)} kg × ${set.reps}` : set.weight ? `+${num(set.weight)} kg × ${set.reps}` : `${set.reps} ${t('reps')}`;
const setShort = (id: string, set: WorkoutSet) => effort(set) || `${bodyShare(id) == null ? num(set.weight) : set.weight ? `+${num(set.weight)}` : ''}×${set.reps}`;
const typeMark: Record<WorkoutSetType, string> = { warmup: 'C', failure: 'F', drop: 'D' };
const typeNames: Array<[WorkoutSetType | undefined, string]> = [[undefined, t('Normal')], ['warmup', t('Calentamiento')], ['failure', t('Al fallo')], ['drop', t('Drop set')]];
const restOptions = [0, 30, 45, 60, 90, 120, 150, 180, 240, 300];
/** "A", "B"… for the exercises of a superset; nothing for one that is alone. */
function supersetLetter(workout: Workout, log: WorkoutExerciseLog) {
  if (log.superset == null || workout.exercises.filter((item) => item.superset === log.superset).length < 2) return '';
  return String.fromCharCode(65 + [...new Set(workout.exercises.flatMap((item) => item.superset ?? []))].indexOf(log.superset) % 26);
}
const setCount = (count: number) => `${count} ${count === 1 ? t('serie') : t('series')}`;
// A cleared number falls back to 0; without this, typing after it reads "097.5".
const numberFrom = (input: HTMLInputElement) => { if (/^0+\d/.test(input.value)) input.value = input.value.replace(/^0+(?=\d)/, ''); return Number(input.value); };
const RestMark = ({ seconds }: { seconds: number }) => <span className="gym-rest" title={t('Descanso antes de esta serie')}><Timer size={11} aria-hidden />{clock(seconds)}</span>;
// Bars, machines and exercises of unknown equipment can weigh something before they are loaded.
const canHaveBase = (exercise?: Exercise) => Boolean(exercise && (exercise.baseWeight || bodyShare(exercise.id) == null && !['Mancuernas', 'Polea', 'Peso corporal'].includes(exercise.equipment)));
const exerciseName = (names: ExerciseMap, id: string) => names.get(id)?.name ?? t('Ejercicio');

export function GymView() {
  const state = useWorkspace();
  const { routines, workouts } = state;
  const { workout: active, setWorkout, rest, expanded, setExpanded } = useGymDraft();
  const session = Boolean(active && expanded);
  const [tab, setTab] = useState<Tab>('entrenar');
  const [editing, setEditing] = useState<Routine | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState<Workout | null>(null);
  const shown = session || correcting;
  const exercises = useMemo(() => allExercises(state.exercises), [state.exercises]);
  const names: ExerciseMap = useMemo(() => new Map(exercises.map((exercise) => [exercise.id, exercise])), [exercises]);
  const best = useMemo(() => bestWeights(workouts), [workouts]);

  // Library exercises join the synced workspace once they are part of something saved.
  function keep(ids: string[]) {
    for (const id of new Set(ids)) {
      const builtIn = !state.exercises.some((exercise) => exercise.id === id) && exerciseCatalog.find((exercise) => exercise.id === id);
      if (builtIn) state.addExercise(builtIn);
    }
  }
  function createExercise(name: string, category: string) {
    const exercise = { id: crypto.randomUUID(), name, category: category || t('Otro'), equipment: t('Otro') };
    state.addExercise(exercise);
    return exercise;
  }
  function start(workout: Workout) { if (!active) setWorkout(workout); setExpanded(true); setTab('entrenar'); setDetail(null); }
  function finish() {
    if (!active) return;
    if (active.exercises.some((log) => log.sets.some((set) => !set.completed)) && !window.confirm(t('Hay series sin completar. ¿Terminar igualmente?'))) return;
    const saved = finishedWorkout(active);
    keep(saved.exercises.map((log) => log.exerciseId));
    state.addWorkout(saved);
    // Compare what was planned in the session, not what was completed, so a skipped set never shrinks the routine.
    const routine = routines.find((item) => item.id === saved.routineId);
    if (routine) {
      const shape = (items: Array<{ exerciseId: string; targetSets: number; restSeconds?: number }>) => items.map((item) => `${item.exerciseId}:${item.targetSets}:${item.restSeconds ?? DEFAULT_REST}`).join();
      const next = routineFromWorkout(active, routine.id, routine.name);
      next.exercises = next.exercises.map((item) => ({ ...item, repRange: routine.exercises.find((old) => old.exerciseId === item.exerciseId)?.repRange ?? item.repRange }));
      if (shape(next.exercises) !== shape(routine.exercises) && window.confirm(t`¿Actualizar la rutina «${routine.name}» con los cambios?`)) state.upsertRoutine(next);
    }
    setWorkout(null); rest(0); setTab('historial'); setOpened(saved.id);
  }
  const weekStart = monday(new Date()).getTime(), weekWorkouts = workouts.filter((workout) => new Date(workout.startedAt).getTime() >= weekStart).length;
  function closeCorrection(id: string) { setCorrecting(null); requestAnimationFrame(() => document.getElementById(`workout-${id}`)?.scrollIntoView({ block: 'center' })); }
  function saveCorrection(workout: Workout) { keep(workout.exercises.map((log) => log.exerciseId)); state.updateWorkout(workout); closeCorrection(workout.id); }
  function saveRoutine(routine: Routine) { keep(routine.exercises.map((item) => item.exerciseId)); state.upsertRoutine(routine); setEditing(null); }

  return <main className={`page gym-app ${session || correcting ? 'gym-session' : ''}`}>
    <div className="gym-column">
      {!session && correcting && <WorkoutCorrection key={correcting.id} saved={correcting} names={names} exercises={exercises} workouts={workouts} onCreate={createExercise} onClose={() => closeCorrection(correcting.id)} onSave={saveCorrection} />}

      {!shown && <div className="gym-top">
        <TabHeader title={t('Gimnasio')} subtitle={weekWorkouts === 1 ? t('1 entreno esta semana') : weekWorkouts ? t`${weekWorkouts} entrenos esta semana` : t('Sin entrenos esta semana')} addLabel={t('Nueva rutina')} onAdd={() => setEditing({ id: crypto.randomUUID(), name: '', exercises: [] })} />
        <SlidingSet as="nav" className="gym-nav" aria-label={t('Secciones del gimnasio')}>
          {tabs.map(([id, label]) => <button key={id} className={tab === id ? 'active' : ''} aria-current={tab === id ? 'page' : undefined} onClick={() => { setTab(id); setDetail(null); }}>{label}{id === 'entrenar' && active && <i />}</button>)}
        </SlidingSet>
      </div>}

      {session && <ActiveWorkout names={names} exercises={exercises} workouts={workouts} best={best} onFinish={finish} onMinimize={() => setExpanded(false)} onExercise={(id) => { setExpanded(false); setTab('ejercicios'); setDetail(id); }} onCreate={createExercise} />}

      {!shown && active && <button type="button" className="gym-resume" onClick={() => setExpanded(true)}><span><strong>{active.title}</strong><small>{t('En curso')}</small></span><b>{t('Seguir')}</b></button>}

      {!shown && tab === 'entrenar' && <>
        <h2>{t('Rutinas')}</h2>
        {routines.map((routine) => <div className="gym-row" key={routine.id}>
          <button className="gym-row-main" aria-label={t`Editar ${routine.name}`} onClick={() => setEditing(structuredClone(routine))}>
            <strong>{routine.name}</strong>
            <small>{routine.exercises.map((item) => exerciseName(names, item.exerciseId)).join(', ')}</small>
          </button>
          <button className="gym-pill" aria-label={t`Empezar rutina ${routine.name}`} disabled={Boolean(active)} onClick={() => start(newWorkout(routine, workouts))}>{t('Empezar')}</button>
        </div>)}
        {!active && <button className="gym-start" onClick={() => start(newWorkout(undefined, workouts))}><Plus size={18} />{t('Entrenamiento vacío')}</button>}
      </>}

      {!shown && tab === 'historial' && <History workouts={workouts} transfer={<WorkoutTransfer exercises={exercises} names={names} workouts={workouts} pick={(onPick, onClose) => <ExercisePicker single exercises={exercises} exclude={[]} onCreate={createExercise} onClose={onClose} onAdd={([id]) => onPick(id)} />} />} names={names} opened={opened} onOpen={setOpened} onExercise={(id) => { setTab('ejercicios'); setDetail(id); }} onToggle={(id) => setOpened(opened === id ? null : id)}
        onEdit={setCorrecting}
        onRepeat={(workout) => start({ ...newWorkout(routineFromWorkout(workout), workouts), title: workout.title, routineId: workout.routineId })}
        onRoutine={(workout) => setEditing(routineFromWorkout(workout))}
        onDelete={(workout) => { if (window.confirm(t('¿Eliminar este entrenamiento?'))) state.removeWorkout(workout.id); }} />}

      {!shown && tab === 'ejercicios' && (detail && names.get(detail)
        ? <ExerciseDetail exercise={names.get(detail)!} workouts={workouts} onBack={() => setDetail(null)} />
        : <ExerciseList exercises={exercises} best={best} onPick={(exercise) => setDetail(exercise.id)} onCreate={createExercise} />)}
    </div>

    {editing && <RoutineEditor routine={editing} existing={routines.some((item) => item.id === editing.id)} exercises={exercises} names={names} onCreate={createExercise} onClose={() => setEditing(null)} onSave={saveRoutine}
      onDuplicate={(routine) => saveRoutine({ ...routine, id: crypto.randomUUID(), name: t`${routine.name} (copia)` })}
      onDelete={() => { if (window.confirm(t('¿Eliminar esta rutina?'))) { state.removeRoutine(editing.id); setEditing(null); } }} />}
  </main>;
}

function ActiveWorkout({ names, exercises, workouts, best, onFinish, onMinimize, onExercise, onCreate }: {
  names: ExerciseMap; exercises: Exercise[]; workouts: Workout[]; best: Map<string, number>;
  onFinish: () => void; onMinimize: () => void; onExercise: (id: string) => void; onCreate: (name: string, category: string) => Exercise;
}) {
  const { workout, setWorkout, restUntil, restTotal, rest } = useGymDraft();
  const active = workout!;
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => keepAboveKeyboard(bar.current!.closest<HTMLElement>('.page')!), []);
  const remaining = Math.max(0, Math.round((restUntil - now) / 1000));
  useEffect(() => { if (restUntil && !remaining) { navigator.vibrate?.(200); rest(0); } }, [restUntil, remaining, rest]);
  const done = completedSets(active).length;
  const last = lastSetAt(active);

  function adjustRest(delta: number) { const next = remaining + delta; setNow(Date.now()); rest(next, Math.max(next, (restTotal || remaining) + delta)); }

  return <>
    <div className="gym-session-bar" ref={bar}>
      <button type="button" className="round-button" aria-label={t('Minimizar entrenamiento')} onClick={onMinimize}><ChevronDown size={23} /></button>
      <div className="gym-session-time"><strong aria-label={t('Duración')}>{clock(Math.max(0, Math.floor((now - new Date(active.startedAt).getTime()) / 1000)))}</strong>
        <span>{num(workoutVolume(active))} kg · {setCount(done)}</span></div>
      {last != null && <div className="gym-since" role="timer" aria-label={t('Tiempo desde la última serie')} title={t('Tiempo desde la última serie')}><Timer size={17} aria-hidden />{clock(Math.max(0, Math.floor((now - last) / 1000)))}</div>}
      <button className="gym-pill" disabled={!done} onClick={onFinish}>{t('Terminar')}</button>
    </div>
    <div className="gym-session-head"><input aria-label={t('Nombre del entrenamiento')} value={active.title} onChange={(event) => setWorkout({ ...active, title: event.target.value })} /></div>

    <WorkoutExercises workout={active} names={names} exercises={exercises} workouts={workouts} best={best} onChange={setWorkout} onExercise={onExercise} onCreate={onCreate}
      onDone={(log) => { setNow(Date.now()); rest(log.restSeconds ?? DEFAULT_REST); }} />
    <button className="gym-text danger" onClick={() => { if (window.confirm(t('¿Descartar este entrenamiento?'))) { setWorkout(null); rest(0); } }}>{t('Descartar entrenamiento')}</button>

    {remaining > 0 && <div className="gym-restbar" role="timer" aria-label={t('Descanso')}>
      <i style={{ width: `${Math.min(100, 100 * remaining / (restTotal || remaining))}%` }} />
      <button aria-label={t('Quitar 15 segundos')} onClick={() => adjustRest(-15)}>−15</button>
      <strong>{clock(remaining)}</strong>
      <button aria-label={t('Añadir 15 segundos')} onClick={() => adjustRest(15)}>+15</button>
      <button onClick={() => rest(0)}>{t('Saltar')}</button>
    </div>}
  </>;
}

/** Reminds what the empty bar or machine weighs while a weight is typed. The set keeps the total the user writes. */
function BaseWeight({ exercise }: { exercise: Exercise }) {
  function save(value: number) {
    const { exercises, upsertExercise } = useWorkspace.getState();
    const saved = [...exercises, ...exerciseCatalog].find((item) => item.id === exercise.id) ?? exercise;
    upsertExercise({ ...saved, baseWeight: Math.min(500, value) || undefined });
  }
  return <label className="gym-base">{t('Base')}<input aria-label={t('Peso de la barra o la máquina vacía')} type="number" inputMode="decimal" min="0" max="500" step=".5" placeholder="—" value={exercise.baseWeight ?? ''} onFocus={(event) => event.target.select()}
    onChange={(event) => { const value = numberFrom(event.target); if (Number.isFinite(value) && value >= 0) save(value); }} /></label>;
}

/** The exercises, sets and notes of a workout, in progress or already finished. */
function WorkoutExercises({ workout: active, names, exercises, workouts, best, finished, onChange, onExercise, onCreate, onDone }: {
  workout: Workout; names: ExerciseMap; exercises: Exercise[]; workouts: Workout[]; best: Map<string, number>; finished?: boolean;
  onChange: (workout: Workout) => void; onExercise?: (id: string) => void; onCreate: (name: string, category: string) => Exercise; onDone?: (log: WorkoutExerciseLog) => void;
}) {
  const [actions, setActions] = useState<string | null>(null);
  const [setMenu, setSetMenu] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [weighing, setWeighing] = useState<string | null>(null);
  const swipe = useSwipeRows();
  const ids = active.exercises.map((log) => log.exerciseId).join();
  const previous = useMemo(() => new Map(ids.split(',').filter(Boolean).map((id) => [id, previousSets(id, workouts)])), [ids, workouts]);
  const rests = useMemo(() => restsBefore(active), [active]);
  const changeLog = (index: number, update: (log: WorkoutExerciseLog) => WorkoutExerciseLog) => onChange({ ...active, exercises: active.exercises.map((log, i) => i === index ? update(log) : log) });
  const changeSet = (exerciseIndex: number, setIndex: number, change: Partial<WorkoutSet>) => changeLog(exerciseIndex, (log) => ({ ...log, sets: log.sets.map((set, index) => index === setIndex ? { ...set, ...change } : set) }));
  function move(index: number, direction: number) {
    if (!active.exercises[index + direction]) return;
    const logs = [...active.exercises]; [logs[index], logs[index + direction]] = [logs[index + direction], logs[index]];
    onChange({ ...active, exercises: logs });
  }
  const removeSet = (exerciseIndex: number, index: number) => changeLog(exerciseIndex, (entry) => ({ ...entry, sets: entry.sets.filter((_, i) => i !== index) }));
  function toggle(exerciseIndex: number, setIndex: number) {
    const log = active.exercises[exerciseIndex], set = log.sets[setIndex];
    if (!finished && !set.completed && !canTick(log.sets, setIndex)) return;
    if (!set.completed && !set.reps && !set.metrics) { document.getElementById(`reps-${set.id}`)?.focus(); return; }
    // Neither filling in a finished workout nor ticking again a set with later ones done says when it was done.
    const next = finished || log.sets.slice(setIndex + 1).some((item) => item.completed) ? { ...set, completed: !set.completed } : tickSet(set, !set.completed);
    changeLog(exerciseIndex, (entry) => ({ ...entry, sets: entry.sets.map((item, index) => index === setIndex ? next : item) }));
    if (!set.completed) onDone?.(log);
  }

  return <>
    {active.exercises.map((log, exerciseIndex) => {
      const last = previous.get(log.exerciseId) ?? [];
      const record = best.get(log.exerciseId);
      const share = bodyShare(log.exerciseId);
      const title = <><ExerciseFigure exercise={names.get(log.exerciseId)} />{exerciseName(names, log.exerciseId)}{supersetLetter(active, log) && <small className="gym-superset">{t`Superserie ${supersetLetter(active, log)}`}</small>}</>;
      const exercise = names.get(log.exerciseId);
      let position = 0;
      return <section className="gym-exercise" key={log.exerciseId}>
        <div className="gym-exercise-head">
          {onExercise ? <button className="gym-exercise-name" onClick={() => onExercise(log.exerciseId)}>{title}</button> : <div className="gym-exercise-name">{title}</div>}
          <button className="gym-icon" aria-label={t('Opciones del ejercicio')} aria-expanded={actions === log.exerciseId} onClick={() => setActions(actions === log.exerciseId ? null : log.exerciseId)}><MoreHorizontal size={17} /></button>
        </div>
        {actions === log.exerciseId && <div className="gym-actions">
          {!finished && <label>{t('Descanso')} <select aria-label={t('Descanso del ejercicio')} value={log.restSeconds ?? DEFAULT_REST} onChange={(event) => changeLog(exerciseIndex, (entry) => ({ ...entry, restSeconds: Number(event.target.value) }))}>{restOptions.map((seconds) => <option key={seconds} value={seconds}>{seconds ? clock(seconds) : t('No')}</option>)}</select></label>}
          <button disabled={!exerciseIndex} onClick={() => move(exerciseIndex, -1)}>{t('Subir')}</button>
          <button disabled={exerciseIndex === active.exercises.length - 1} onClick={() => move(exerciseIndex, 1)}>{t('Bajar')}</button>
          <button className="danger" onClick={() => { onChange({ ...active, exercises: active.exercises.filter((_, index) => index !== exerciseIndex) }); setActions(null); }}>{t('Quitar')}</button>
        </div>}
        <input className="gym-note" aria-label={t('Notas del ejercicio')} placeholder={t('Notas')} value={log.notes ?? ''} onChange={(event) => changeLog(exerciseIndex, (entry) => ({ ...entry, notes: event.target.value }))} />

        {share ? <label className="gym-bodyweight">{t('Peso corporal')}<input aria-label={t('Peso corporal')} type="number" inputMode="decimal" min="0" max="400" step=".1" placeholder="—" value={active.bodyweight ?? ''} onFocus={(event) => event.target.select()}
          onChange={(event) => { const value = numberFrom(event.target); if (Number.isFinite(value) && value >= 0) onChange({ ...active, bodyweight: Math.min(400, value) || undefined }); }} />kg{share < 1 && <small>{t`cuenta el ${Math.round(share * 100)} %`}</small>}</label> : null}

        <div className="gym-set gym-set-head">{log.sets[0] && rests.has(log.sets[0].id) ? <RestMark seconds={rests.get(log.sets[0].id)!} /> : <span>{t('Serie')}</span>}<span>{share == null ? 'kg' : '+kg'}</span><span>{t('Reps')}</span><span title={t('Repeticiones en reserva')}>RIR</span><span /></div>
        {log.sets.map((set, index) => {
          if (!set.type) position++;
          const before = last[index];
          const isRecord = set.completed && set.type !== 'warmup' && record != null && set.weight > record;
          return <div className={`gym-set ${finished && set.completed ? '' : set.completed ? 'completed' : set.edited ? '' : 'untouched'}`} key={set.id} {...swipe}>
            <button className={`gym-set-number ${set.type ?? ''}`} aria-label={t`Tipo de serie ${index + 1}`} aria-expanded={setMenu === set.id} onClick={() => setSetMenu(setMenu === set.id ? null : set.id)}>{set.type ? typeMark[set.type] : position}</button>
            {index > 0 && rests.has(set.id) && <RestMark seconds={rests.get(set.id)!} />}
            <span className="gym-cell" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setWeighing(null); }}>{weighing === set.id && exercise && canHaveBase(exercise) && <BaseWeight exercise={exercise} />}<input aria-label={t`Peso serie ${index + 1}`} type="number" inputMode="decimal" min="0" step=".5" value={set.weight} onFocus={(event) => { setWeighing(set.id); event.target.select(); }}
              onChange={(event) => { const value = numberFrom(event.target); if (Number.isFinite(value) && value >= 0) changeSet(exerciseIndex, index, { weight: value, edited: true }); }} />{before && before.weight !== set.weight && <small title={t('La vez anterior')}>{num(before.weight)}</small>}</span>
            <span className="gym-cell"><input id={`reps-${set.id}`} aria-label={t`Repeticiones serie ${index + 1}`} type="number" inputMode="numeric" min="0" step="1" value={set.reps} onFocus={(event) => event.target.select()}
              onChange={(event) => { const value = numberFrom(event.target); if (Number.isFinite(value) && value >= 0) changeSet(exerciseIndex, index, { reps: Math.min(999, Math.floor(value)), edited: true }); }} />{before && before.reps !== set.reps && <small title={t('La vez anterior')}>{before.reps}</small>}</span>
            <span className="gym-cell"><input aria-label={t`RIR serie ${index + 1}`} type="number" inputMode="decimal" min="0" max="10" step=".5" value={set.rir ?? ''} onFocus={(event) => event.target.select()}
              onChange={(event) => { const value = numberFrom(event.target); if (Number.isFinite(value) && value >= 0) changeSet(exerciseIndex, index, { rir: event.target.value === '' ? undefined : Math.min(10, Math.round(value * 2) / 2), edited: true }); }} />{before?.rir != null && before.rir !== set.rir && <small title={t('La vez anterior')}>{before.rir}</small>}</span>
            {finished && set.completed
              ? <button className="gym-icon gym-set-remove" aria-label={t`Eliminar serie ${index + 1}`} onClick={() => removeSet(exerciseIndex, index)}><X size={17} /></button>
              : <button className="gym-check" role="checkbox" aria-checked={set.completed} aria-disabled={!finished && !set.completed && !canTick(log.sets, index) || undefined} aria-label={t`Completar serie ${index + 1}`} onClick={() => toggle(exerciseIndex, index)}>{isRecord ? <Trophy size={17} /> : <Check size={18} />}</button>}
            {isRecord && <p className="gym-record-note">{t('Récord:')} {num(set.weight - record!)} {t('kg más que tu mejor marca')}</p>}
            <button type="button" className="swipe-action" aria-label={t`Borrar serie ${index + 1}`} onClick={() => removeSet(exerciseIndex, index)}>{t('Borrar')}</button>
            {setMenu === set.id && <>
              <div className="gym-menu-shade" onClick={() => setSetMenu(null)} />
              <div className="gym-menu" role="menu">
                {typeNames.map(([type, label]) => <button role="menuitem" key={label} className={set.type === type ? 'active' : ''} onClick={() => { changeSet(exerciseIndex, index, { type }); setSetMenu(null); }}>{label}</button>)}
                <button role="menuitem" className="danger" onClick={() => { removeSet(exerciseIndex, index); setSetMenu(null); }}>{t('Eliminar serie')}</button>
              </div>
            </>}
          </div>;
        })}
        <button className="gym-add-set" onClick={() => changeLog(exerciseIndex, (entry) => ({ ...entry, sets: [...entry.sets, { ...(entry.sets.at(-1) ?? { weight: 0, reps: 8, rir: 2 }), id: crypto.randomUUID(), completed: Boolean(finished), completedAt: undefined, edited: false }] }))}><Plus size={14} />{t('Añadir serie')}</button>
      </section>;
    })}

    <button className="gym-start" onClick={() => setPicking(true)}><Plus size={16} />{t('Añadir ejercicio')}</button>
    <textarea className="gym-note" aria-label={t('Notas del entrenamiento')} placeholder={t('Notas del entrenamiento')} rows={1} value={active.notes ?? ''} onChange={(event) => onChange({ ...active, notes: event.target.value })} />
    {picking && <ExercisePicker exercises={exercises} exclude={active.exercises.map((log) => log.exerciseId)} onCreate={onCreate} onClose={() => setPicking(false)}
      onAdd={(added) => { onChange({ ...active, exercises: [...active.exercises, ...added.map((id) => { const log = exerciseLog(id, 3, '8', workouts); return finished ? { ...log, sets: log.sets.map((set) => ({ ...set, completed: true })) } : log; })] }); setPicking(false); }} />}
  </>;
}

// The value of a date and time field is the user's own clock, without a zone.
const localMinute = (iso: string) => { const date = new Date(iso); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

/** Changes a finished workout. Volume and records come from the sets, so they follow by themselves. */
function WorkoutCorrection({ saved, names, exercises, workouts, onClose, onSave, onCreate }: {
  saved: Workout; names: ExerciseMap; exercises: Exercise[]; workouts: Workout[];
  onClose: () => void; onSave: (workout: Workout) => void; onCreate: (name: string, category: string) => Exercise;
}) {
  const [draft, setDraft] = useState(saved);
  const [start, setStart] = useState(() => localMinute(saved.startedAt));
  const [minutes, setMinutes] = useState(() => saved.endedAt ? String(workoutMinutes(saved)) : '');
  const [initial] = useState({ start, minutes });
  const before = useMemo(() => workouts.filter((workout) => workout.id !== saved.id && workout.startedAt < saved.startedAt), [workouts, saved]);
  const best = useMemo(() => bestWeights(before), [before]);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => { const page = bar.current!.closest<HTMLElement>('.page')!; page.scrollTop = 0; return keepAboveKeyboard(page); }, []);
  const [latest] = useState(() => localMinute(new Date().toISOString()));
  const future = start > latest;
  const changed = draft !== saved || start !== initial.start || minutes !== initial.minutes;

  function save() {
    const empty = draft.exercises.flatMap((log) => log.sets).find((set) => set.completed && !set.reps && !set.metrics);
    if (empty) { document.getElementById(`reps-${empty.id}`)?.focus(); return; }
    // Untouched times keep their seconds, and moving the start keeps how long it lasted.
    const startedAt = start === initial.start ? saved.startedAt : new Date(start).toISOString();
    const length = minutes !== initial.minutes ? minutes === '' ? null : Number(minutes) * 60000 : saved.endedAt ? new Date(saved.endedAt).getTime() - new Date(saved.startedAt).getTime() : null;
    const next: Workout = { ...draft, title: draft.title.trim() || saved.title, startedAt, exercises: draft.exercises.filter((log) => log.sets.length).map((log) => ({ ...log, sets: log.sets.map(savedSet) })) };
    if (length == null) delete next.endedAt; else next.endedAt = new Date(new Date(startedAt).getTime() + length).toISOString();
    onSave(next);
  }

  return <>
    <div className="gym-session-bar" ref={bar}>
      <button type="button" className="round-button" aria-label={t('Cancelar')} onClick={() => { if (!changed || window.confirm(t('¿Descartar los cambios?'))) onClose(); }}><X size={21} /></button>
      <span>{num(workoutVolume(draft))} kg · {setCount(completedSets(draft).length)}</span>
      <button className="gym-pill" disabled={!start || future || !completedSets(draft).length} onClick={save}>{t('Guardar')}</button>
    </div>
    <div className="gym-session-head"><input aria-label={t('Nombre del entrenamiento')} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></div>
    <div className="gym-when">
      <label>{t('Fecha y hora')}<input type="datetime-local" value={start} max={latest} onChange={(event) => setStart(event.target.value)} /></label>
      <label>{t('Duración (min)')}<input type="number" inputMode="numeric" min="0" max="1440" step="1" placeholder="—" value={minutes} onFocus={(event) => event.target.select()} onChange={(event) => setMinutes(event.target.value === '' ? '' : String(Math.min(1440, Math.max(0, Math.floor(numberFrom(event.target) || 0)))))} /></label>
      {future && <p>{t('La fecha no puede ser futura.')}</p>}
    </div>
    <WorkoutExercises finished workout={draft} names={names} exercises={exercises} workouts={before} best={best} onChange={setDraft} onCreate={onCreate} />
  </>;
}

function History({ workouts, transfer, names, opened, onToggle, onOpen, onExercise, onEdit, onRepeat, onRoutine, onDelete }: {
  workouts: Workout[]; transfer: ReactNode; names: ExerciseMap; opened: string | null; onToggle: (id: string) => void; onOpen: (id: string) => void; onExercise: (id: string) => void;
  onEdit: (workout: Workout) => void; onRepeat: (workout: Workout) => void; onRoutine: (workout: Workout) => void; onDelete: (workout: Workout) => void;
}) {
  const sorted = useMemo(() => [...workouts].sort((a, b) => b.startedAt.localeCompare(a.startedAt)), [workouts]);
  const records = useMemo(() => recordCounts(workouts), [workouts]);
  const weeks = useMemo(() => weeklyTotals(workouts), [workouts]);
  const bests = useMemo(() => recordList(workouts), [workouts]);
  const [allRecords, setAllRecords] = useState(false);
  if (!sorted.length) return <><p className="gym-empty">{t('Sin entrenamientos')}</p>{transfer}</>;
  const top = Math.max(1, ...weeks.map((week) => week.volume || week.sessions));
  const week = weeks.at(-1)!;
  return <>
    <div className="gym-week">
      <div><strong>{week.sessions}</strong><span>{t('esta semana ·')} {num(week.volume)} kg</span></div>
      <div className="gym-bars" role="img" aria-label={t('Volumen de las últimas 8 semanas')}>{weeks.map((item) => <i key={item.start.getTime()} title={`${item.start.toLocaleDateString(locale, { day: 'numeric', month: 'short' })} · ${item.sessions} · ${num(item.volume)} kg`} style={{ height: `${Math.max(4, 100 * (item.volume || item.sessions) / top)}%` }} />)}</div>
    </div>
    <WorkoutCalendar workouts={workouts} opened={opened} onOpen={(id) => { onOpen(id); requestAnimationFrame(() => document.getElementById(`workout-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })); }} />
    {bests.length > 0 && <section className="gym-records" aria-label={t('Récords personales')}><h2><Trophy size={18} />{t('Récords personales')}</h2>
      {bests.slice(0, allRecords ? undefined : 3).map((record) => <button type="button" key={record.exerciseId} onClick={() => onExercise(record.exerciseId)}><ExerciseFigure exercise={names.get(record.exerciseId)} /><span><strong>{exerciseName(names, record.exerciseId)}</strong><small>{day(record.date)}</small></span><b>{setText(record.exerciseId, record.set)}</b></button>)}
      {bests.length > 3 && <button type="button" className="gym-text" onClick={() => setAllRecords(!allRecords)}>{allRecords ? t('Ver menos') : t`Ver los ${bests.length}`}</button>}
    </section>}
    <div className="gym-history-head"><h2 className="gym-heading">{t('Entrenamientos')}</h2>{transfer}</div>
    {sorted.map((workout) => {
      const open = opened === workout.id;
      const prs = records.get(workout.id) ?? 0;
      const rests = open ? restsBefore(workout) : null;
      return <article className="gym-entry" id={`workout-${workout.id}`} key={workout.id}>
        <button className="gym-entry-head" aria-expanded={open} onClick={() => onToggle(workout.id)}>
          <strong>{workout.title}</strong>
          <small>{day(workout.startedAt)}, {hour(workout.startedAt)}{workout.endedAt ? ` · ${workoutMinutes(workout)} min` : ''} · {num(workoutVolume(workout))} kg · {setCount(completedSets(workout).length)}{prs > 0 && <span className="gym-pr"><Trophy size={11} />{prs}</span>}</small>
        </button>
        {workout.exercises.map((log) => {
          const done = log.sets.filter((set) => set.completed);
          if (!done.length) return null;
          const bestSet = done.reduce((a, b) => b.weight > a.weight || b.weight === a.weight && b.reps > a.reps ? b : a);
          return <div className="gym-entry-line" key={log.exerciseId}>
            <ExerciseFigure exercise={names.get(log.exerciseId)} />
            <span>{open ? exerciseName(names, log.exerciseId) : `${done.length} × ${exerciseName(names, log.exerciseId)}`}{open && supersetLetter(workout, log) && <small className="gym-superset">{t`Superserie ${supersetLetter(workout, log)}`}</small>}</span>
            <small>{open ? done.map((set, index) => <Fragment key={set.id}>{rests?.has(set.id) ? <> <RestMark seconds={rests.get(set.id)!} /> </> : index > 0 && ' · '}<span className="gym-entry-set">{set.type ? `${typeMark[set.type]} ` : ''}{setShort(log.exerciseId, set)}</span></Fragment>) : setText(log.exerciseId, bestSet)}</small>
          </div>;
        })}
        {open && <>
          {workout.notes && <p className="gym-entry-notes">{workout.notes}</p>}
          {workout.bodyweight && workout.exercises.some((log) => bodyShare(log.exerciseId)) ? <p className="gym-entry-notes">{t('Peso corporal')}: {num(workout.bodyweight)} kg</p> : null}
          <div className="gym-actions"><button onClick={() => onEdit(workout)}>{t('Editar')}</button><button onClick={() => onRepeat(workout)}>{t('Repetir')}</button><button onClick={() => onRoutine(workout)}>{t('Guardar como rutina')}</button><button className="danger" onClick={() => onDelete(workout)}>{t('Eliminar')}</button></div>
        </>}
      </article>;
    })}
  </>;
}

function ExerciseList({ exercises, best, selected, exclude, onPick, onCreate }: {
  exercises: Exercise[]; best?: Map<string, number>; selected?: string[]; exclude?: string[];
  onPick: (exercise: Exercise) => void; onCreate: (name: string, category: string) => Exercise;
}) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const groups = useMemo(() => [...new Set(exercises.map((exercise) => gymLabel(exercise.category)))], [exercises]);
  const text = query.trim().toLowerCase();
  const visible = exercises.filter((exercise) => !exclude?.includes(exercise.id) && (!group || gymLabel(exercise.category) === group) && matchesExercise(exercise, text));
  return <>
    <label className="gym-search"><Search size={16} /><input aria-label={t('Buscar ejercicios')} placeholder={t('Buscar')} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    <div className="gym-chips">{groups.map((name) => <button type="button" key={name} className={group === name ? 'active' : ''} aria-pressed={group === name} onClick={() => setGroup(group === name ? '' : name)}>{name}</button>)}</div>
    <div className="gym-list">
      {visible.map((exercise) => {
        const chosen = selected?.includes(exercise.id);
        return <button type="button" className={`gym-row-main gym-list-row ${chosen ? 'chosen' : ''}`} aria-pressed={selected ? chosen : undefined} key={exercise.id} onClick={() => onPick(exercise)}>
          <ExerciseFigure exercise={exercise} />
          <span><strong>{exercise.name}</strong><small>{gymLabel(exercise.category)} · {gymLabel(exercise.equipment)}</small></span>
          {chosen ? <Check size={16} /> : best?.get(exercise.id) ? <em>{bodyShare(exercise.id) == null ? '' : '+'}{num(best.get(exercise.id)!)} kg</em> : null}
        </button>;
      })}
      {text && !exercises.some((exercise) => exercise.name.toLowerCase() === text) && <button type="button" className="gym-text" onClick={() => { onPick(onCreate(query.trim(), group)); setQuery(''); }}><Plus size={14} />{t`Crear «${query.trim()}»`}</button>}
    </div>
  </>;
}

/** Keeps a sheet and its fields above the on-screen keyboard. */
function useSheetKeyboard() {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => keepAboveKeyboard(body.current!, body.current!.closest<HTMLElement>('.modal-backdrop')!), []);
  return body;
}

function ExercisePicker({ single, exercises, exclude, onAdd, onClose, onCreate }: { /** Picking one is enough and closes the sheet. */ single?: boolean; exercises: Exercise[]; exclude: string[]; onAdd: (ids: string[]) => void; onClose: () => void; onCreate: (name: string, category: string) => Exercise }) {
  const [selected, setSelected] = useState<string[]>([]);
  const body = useSheetKeyboard();
  // Captured first so Escape closes only this sheet when it sits above the routine editor.
  useEffect(() => { const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopImmediatePropagation(); onClose(); } }; window.addEventListener('keydown', close, true); return () => window.removeEventListener('keydown', close, true); }, [onClose]);
  return <div className="modal-backdrop gym-backdrop" onMouseDown={(event) => { event.stopPropagation(); onClose(); }}>
    <div className="gym-sheet" role="dialog" aria-label={single ? t('Elegir ejercicio') : t('Añadir ejercicios')} onMouseDown={(event) => event.stopPropagation()}>
      <div className="gym-sheet-body" ref={body}>
        <ExerciseList exercises={exercises} exclude={exclude} selected={selected} onCreate={onCreate} onPick={(exercise) => single ? onAdd([exercise.id]) : setSelected(selected.includes(exercise.id) ? selected.filter((id) => id !== exercise.id) : [...selected, exercise.id])} />
      </div>
      <div className="gym-sheet-foot"><button type="button" className="gym-text" onClick={onClose}>{t('Cancelar')}</button>{!single && <button type="button" className="gym-pill" disabled={!selected.length} onClick={() => onAdd(selected)}>{t('Añadir')}{selected.length ? ` ${selected.length}` : ''}</button>}</div>
    </div>
  </div>;
}

type Metric = 'weight' | 'oneRepMax' | 'volume';
const metrics: Array<[Metric, string]> = [['weight', t('Peso máx.')], ['oneRepMax', t('1RM est.')], ['volume', t('Volumen')]];

function ExerciseDetail({ exercise, workouts, onBack }: { exercise: Exercise; workouts: Workout[]; onBack: () => void }) {
  const [metric, setMetric] = useState<Metric>(bodyShare(exercise.id) ? 'volume' : 'weight');
  // The weight of these exercises is only what is added, so an estimated maximum would mean nothing.
  const shownMetrics = bodyShare(exercise.id) == null ? metrics : metrics.filter(([id]) => id !== 'oneRepMax').map(([id, label]): [Metric, string] => [id, id === 'weight' ? t('Peso añadido') : label]);
  const history = useMemo(() => exerciseHistory(exercise.id, workouts), [exercise.id, workouts]);
  const charted = history.slice(0, 12).reverse();
  return <>
    <div className="gym-detail-head">
      <button className="gym-icon" aria-label={t('Volver a ejercicios')} onClick={onBack}><ChevronLeft size={19} /></button>
      <div><h2>{exercise.name}</h2><small>{gymLabel(exercise.category)} · {gymLabel(exercise.equipment)}</small></div>
    </div>
    <ExerciseDemo exercise={exercise} />
    {history.length ? <>
      <SlidingSet className="gym-figures">{shownMetrics.map(([id, label]) => <button key={id} className={metric === id ? 'active' : ''} aria-pressed={metric === id} onClick={() => setMetric(id)}><span>{label}</span><strong>{num(Math.max(...history.map((entry) => entry[id])))}<small> kg</small></strong></button>)}</SlidingSet>
      <LineChart values={charted.map((entry) => entry[metric])} />
      <div className="gym-chart-range"><span>{day(charted[0].workout.startedAt)}</span><span>{day(charted.at(-1)!.workout.startedAt)}</span></div>
      {history.map((entry) => <div className="gym-entry-line" key={entry.workout.id}><span>{day(entry.workout.startedAt)}</span><small>{entry.sets.map((set) => setShort(exercise.id, set)).join(' · ')}</small></div>)}
    </> : <p className="gym-empty">{t('Sin registros')}</p>}
  </>;
}

function LineChart({ values }: { values: number[] }) {
  const max = Math.max(...values), min = Math.min(...values);
  const span = max - min || 1;
  const at = values.map((value, index) => ({ x: values.length === 1 ? 250 : 8 + index * 484 / (values.length - 1), y: 112 - (value - min) / span * 96 }));
  return <svg className="gym-chart" viewBox="0 0 500 124" role="img" aria-label={t('Evolución del ejercicio')}>
    <polyline fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" points={at.map((point) => `${point.x},${point.y}`).join(' ')} />
    {at.map((point, index) => <circle key={index} cx={point.x} cy={point.y} r={index === at.length - 1 ? 4.5 : 3} fill="var(--accent)"><title>{num(values[index])} kg</title></circle>)}
  </svg>;
}

function RoutineEditor({ routine, existing, exercises, names, onClose, onSave, onDuplicate, onDelete, onCreate }: {
  routine: Routine; existing: boolean; exercises: Exercise[]; names: ExerciseMap; onClose: () => void; onSave: (routine: Routine) => void;
  onDuplicate: (routine: Routine) => void; onDelete: () => void; onCreate: (name: string, category: string) => Exercise;
}) {
  const [draft, setDraft] = useState(routine);
  const body = useSheetKeyboard();
  const [picking, setPicking] = useState(false);
  useEffect(() => { const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); }; window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close); }, [onClose]);
  const change = (index: number, value: Partial<Routine['exercises'][number]>) => setDraft({ ...draft, exercises: draft.exercises.map((item, i) => i === index ? { ...item, ...value } : item) });
  const named = { ...draft, name: draft.name.trim() };
  return <div className="modal-backdrop gym-backdrop" onMouseDown={onClose}>
    <form className="gym-sheet" role="dialog" aria-label={t('Editar rutina')} onMouseDown={(event) => event.stopPropagation()} onSubmit={(event) => { event.preventDefault(); if (named.name) onSave(named); }}>
      <div className="gym-sheet-body" ref={body}>
        <div className="gym-session-head"><input aria-label={t('Nombre de rutina')} placeholder={t('Nombre de rutina')} autoFocus required value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /><button type="button" className="gym-icon" aria-label={t('Cerrar rutina')} onClick={onClose}><X size={17} /></button></div>
        {draft.exercises.length > 0 && <div className="gym-routine-line gym-set-head"><span>{t('Ejercicio')}</span><span>{t('Series')}</span><span>{t('Reps')}</span><span /><span /></div>}
        {draft.exercises.map((entry, index) => <div className="gym-routine-line" key={entry.exerciseId}>
          <span><ExerciseFigure exercise={names.get(entry.exerciseId)} />{exerciseName(names, entry.exerciseId)}</span>
          <input aria-label={t('Series objetivo')} type="number" inputMode="numeric" min="1" max="20" required value={entry.targetSets} onFocus={(event) => event.target.select()} onChange={(event) => change(index, { targetSets: Math.min(20, Math.max(1, numberFrom(event.target))) })} />
          <input aria-label={t('Rango de repeticiones')} required value={entry.repRange} onFocus={(event) => event.target.select()} onChange={(event) => change(index, { repRange: event.target.value })} />
          <button type="button" className="gym-icon" disabled={!index} aria-label={t('Subir ejercicio de rutina')} onClick={() => { const next = [...draft.exercises]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; setDraft({ ...draft, exercises: next }); }}><ArrowUp size={14} /></button>
          <button type="button" className="gym-icon" aria-label={t('Quitar ejercicio de rutina')} onClick={() => setDraft({ ...draft, exercises: draft.exercises.filter((_, i) => i !== index) })}><X size={14} /></button>
        </div>)}
        <button type="button" className="gym-start" onClick={() => setPicking(true)}><Plus size={16} />{t('Añadir ejercicio')}</button>
      </div>
      <div className="gym-sheet-foot">
        {existing && <><button type="button" className="gym-text danger" onClick={onDelete}>{t('Eliminar')}</button><button type="button" className="gym-text" disabled={!named.name} onClick={() => onDuplicate(named)}>{t('Duplicar')}</button></>}
        <button className="gym-pill" type="submit">{t('Guardar')}</button>
      </div>
    </form>
    {picking && <ExercisePicker exercises={exercises} exclude={draft.exercises.map((item) => item.exerciseId)} onCreate={onCreate} onClose={() => setPicking(false)}
      onAdd={(ids) => { setDraft({ ...draft, exercises: [...draft.exercises, ...ids.map((exerciseId) => ({ exerciseId, targetSets: 3, repRange: '8-12' }))] }); setPicking(false); }} />}
  </div>;
}
