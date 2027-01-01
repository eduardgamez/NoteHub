import { SlidingSet } from '../SlidingSet';
import { useSwipeRows } from '../../gym/swipeRow';
import { TabHeader } from '../PageHeader';
import { movePage, SheetExit, stepAside } from '../../lib/pageMotion';
import { useNarrow } from '../../lib/responsive';
import { WorkoutSheet } from './WorkoutSheet';
import { useDragRows } from '../../lib/dragRows';
import { useSmoothList } from '../../lib/smoothList';
import { askExercise, askedExercise } from '../../lib/navigate';
import { useSwipeBack } from '../../lib/swipeBack';
import { monday } from '../../lib/dates';
import { followWebKeyboard, keepAboveKeyboard } from '../../native/keyboard';
import { locale, t } from '../../i18n';
import { flushSync } from 'react-dom';
import { useEffect, useLayoutEffect, useMemo, useState, useRef, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronLeft, GripVertical, Plus, Timer, Trophy, X } from 'lucide-react';
import { useWorkspace } from '../../store/useWorkspace';
import { useGymDraft } from '../../gym/draft';
import { clock, num } from '../../gym/format';
import { WorkoutCalendar } from './WorkoutCalendar';
import { bodyShare } from '../../gym/bodyweight';
import { allExercises, exerciseCatalog, gymLabel } from '../../gym/catalog';
import {
  DEFAULT_REST, beats, bestSets, completedSets, exerciseHistory, exerciseLog, finishedWorkout, lastSetAt, newWorkout, previousSets,
  recordCounts, recordList, restsBefore, routineFromWorkout, savedSet, setInTheWay, tickSet, turnOf, usualSets, weeklyTotals, workoutMinutes, workoutVolume,
} from '../../gym/workout';
import { useSheetKeyboard } from '../../gym/sheetKeyboard';
import { ExerciseList, ExercisePicker } from './ExercisePicker';
import { exerciseMuscles } from '../../gym/muscles';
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
/** Tells apart the times an exercise is repeated. Those saved before it was possible have no id. */
const entryKey = (items: Array<{ id?: string; exerciseId: string }>, index: number) => items[index].id ?? `${items[index].exerciseId}-${turnOf(items, index)}`;
const exerciseName = (names: ExerciseMap, id: string) => names.get(id)?.name ?? t('Ejercicio');

export function GymView() {
  const state = useWorkspace();
  const { routines, workouts } = state;
  const { workout: active, setWorkout, rest, expanded, setExpanded } = useGymDraft();
  const narrow = useNarrow();
  // While a finger is still bringing this tab in, the workout waits.
  const session = Boolean(active && expanded && state.activeView === 'gym');
  const [tab, setTab] = useState<Tab>(() => askedExercise.id ? 'ejercicios' : 'entrenar');
  const [editing, setEditing] = useState<Routine | null>(null);
  const [detail, setDetail] = useState<string | null>(() => askedExercise.id || null);
  useEffect(() => askExercise(''), []);
  const [correcting, setCorrecting] = useState<Workout | null>(null);
  const shown = session ? active : correcting;
  const [peek, setPeek] = useState<{ workout: string; exercise: string } | null>(null);
  const exercises = useMemo(() => allExercises(state.exercises), [state.exercises]);
  const names: ExerciseMap = useMemo(() => new Map(exercises.map((exercise) => [exercise.id, exercise])), [exercises]);
  const best = useMemo(() => bestSets(workouts), [workouts]);

  // On phones the workout is a panel over this page; on wider screens it takes the page's place.
  const inPlace = narrow ? null : shown;
  // The exercise opened from a workout or a list. What it was opened from stays mounted underneath, so its clocks and what was typed go on.
  const ofWorkout = peek && peek.workout === shown?.id ? names.get(peek.exercise) : undefined, ofList = detail ? names.get(detail) : undefined;
  const peeked = inPlace ? ofWorkout : ofList;
  const page = useRef<HTMLElement>(null), scrolled = useRef(0);
  const peeking = Boolean(peeked);
  useLayoutEffect(() => { page.current!.scrollTop = peeking ? 0 : scrolled.current; }, [peeking]);
  const sheet = useRef<HTMLDivElement>(null), sheetScrolled = useRef(0);
  const sheetPeeking = Boolean(narrow && ofWorkout);
  useLayoutEffect(() => { if (sheet.current) sheet.current.scrollTop = sheetPeeking ? 0 : sheetScrolled.current; }, [sheetPeeking]);
  // Closing a workout goes back to the place of the page it was opened from.
  const inWorkout = Boolean(inPlace), left = useRef(0);
  useLayoutEffect(() => { page.current!.scrollTop = inWorkout ? 0 : left.current; }, [inWorkout]);
  function openWorkout(update: () => void) { left.current = page.current!.scrollTop; sheetScrolled.current = 0; update(); }
  const closeWorkout = (update: () => void) => { sheetScrolled.current = 0; setPeek(null); update(); };
  function openExercise(exercise: string) {
    if (!allExercises(useWorkspace.getState().exercises).some((item) => item.id === exercise)) return;
    (document.activeElement as HTMLElement | null)?.blur();
    if (shown && narrow) sheetScrolled.current = sheet.current!.scrollTop; else scrolled.current = page.current!.scrollTop;
    if (shown) movePage('push', () => setPeek({ workout: shown.id, exercise }), '.workout-body');
    else movePage('push', () => setDetail(exercise));
  }
  const closePeek = () => setPeek(null), closeDetail = () => setDetail(null);
  useSwipeBack(page, '.gym-peek', peeking, inPlace ? closePeek : closeDetail, () => { if (inPlace) setPeek(peek); else setDetail(detail); });
  useSwipeBack(sheet, '.gym-peek', sheetPeeking, closePeek, () => setPeek(peek), '.workout-body');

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
  function start(workout: Workout) { openWorkout(() => { if (!active) setWorkout(workout); setExpanded(true); setTab('entrenar'); setDetail(null); }); }
  function pickTab(id: Tab) {
    const place = (item: Tab) => tabs.findIndex(([other]) => other === item), direction = place(id) - place(tab);
    flushSync(() => { setTab(id); setDetail(null); });
    for (const part of page.current!.querySelectorAll('.gym-column:not([hidden]) > :not(.gym-top, .gym-resume)')) stepAside(part, direction);
  }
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
      next.exercises = next.exercises.map((item, index) => ({ ...item, repRange: routine.exercises.filter((old) => old.exerciseId === item.exerciseId)[turnOf(next.exercises, index)]?.repRange ?? item.repRange }));
      if (shape(next.exercises) !== shape(routine.exercises) && window.confirm(t`¿Actualizar la rutina «${routine.name}» con los cambios?`)) state.upsertRoutine(next);
    }
    left.current = 0;
    if (narrow) page.current!.scrollTop = 0;
    closeWorkout(() => { setWorkout(null); rest(0); setTab('historial'); setDetail(null); });
  }
  const swipeRoutine = useSwipeRows();
  const newRoutine = () => setEditing({ id: crypto.randomUUID(), name: '', exercises: [] });
  const weekStart = monday(new Date()).getTime(), weekWorkouts = workouts.filter((workout) => new Date(workout.startedAt).getTime() >= weekStart).length;
  const closeCorrection = () => closeWorkout(() => setCorrecting(null));
  function saveCorrection(workout: Workout) { keep(workout.exercises.map((log) => log.exerciseId)); state.updateWorkout(workout); closeCorrection(); }
  function saveRoutine(routine: Routine) { keep(routine.exercises.map((item) => item.exerciseId)); state.upsertRoutine(routine); setEditing(null); }

  const detailOf = (exercise: Exercise, backLabel: string, onBack: () => void) => <div className="gym-column gym-peek"><ExerciseDetail key={exercise.id} exercise={exercise} workouts={workouts} backLabel={backLabel} onBack={onBack} /></div>;
  const workoutDetail = ofWorkout && detailOf(ofWorkout, t('Volver al entrenamiento'), () => movePage('pop', closePeek, '.workout-body'));
  const workout = session ? <ActiveWorkout names={names} exercises={exercises} workouts={workouts} best={best} onFinish={finish} onMinimize={() => closeWorkout(() => setExpanded(false))} onExercise={openExercise} onCreate={createExercise} />
    : correcting && <WorkoutCorrection key={correcting.id} saved={correcting} names={names} exercises={exercises} workouts={workouts} onExercise={openExercise} onCreate={createExercise} onClose={closeCorrection} onSave={saveCorrection}
        onRoutine={(workout) => setEditing(routineFromWorkout(workout))}
        onDelete={() => { if (window.confirm(t('¿Eliminar este entrenamiento?'))) { state.removeWorkout(correcting.id); closeCorrection(); } }} />;

  return <main ref={page} className={`page gym-app ${inPlace ? 'gym-session' : ''}`}>
    {inPlace ? workoutDetail : ofList && detailOf(ofList, tab === 'ejercicios' ? t('Volver a ejercicios') : t('Volver'), () => movePage('pop', closeDetail))}
    <div className="gym-column" hidden={peeking}>
      {inPlace && workout}

      {!inPlace && <div className="gym-top">
        <TabHeader title={t('Gimnasio')} subtitle={weekWorkouts === 1 ? t('1 entreno esta semana') : weekWorkouts ? t`${weekWorkouts} entrenos esta semana` : t('Sin entrenos esta semana')} />
        <SlidingSet as="nav" className="gym-nav" aria-label={t('Secciones del gimnasio')}>
          {tabs.map(([id, label]) => <button key={id} className={tab === id ? 'active' : ''} aria-current={tab === id ? 'page' : undefined} onClick={() => pickTab(id)}>{label}{id === 'entrenar' && active && <i />}</button>)}
        </SlidingSet>
      </div>}

      {!inPlace && active && <button type="button" className="gym-resume" onClick={() => openWorkout(() => setExpanded(true))}><span><strong>{active.title}</strong><small>{t('En curso')}</small></span><b>{t('Seguir')}</b></button>}

      {!inPlace && tab === 'entrenar' && <SmoothList>
        <h2>{t('Rutinas')}</h2>
        {routines.map((routine) => <div className="gym-row" key={routine.id} {...swipeRoutine}>
          <div className="gym-row-main">
            <button type="button" className="gym-row-open" aria-label={t`Editar ${routine.name}`} onClick={() => setEditing(structuredClone(routine))}><strong>{routine.name}{routine.exercises.length > 0 && <small>{setCount(routine.exercises.reduce((sum, item) => sum + item.targetSets, 0))}</small>}</strong></button>
            {routine.exercises.length > 0 && <RoutineFigures routine={routine} names={names} onOpen={() => setEditing(structuredClone(routine))} />}
          </div>
          <button className="gym-pill" aria-label={t`Empezar rutina ${routine.name}`} disabled={Boolean(active)} onClick={() => start(newWorkout(routine, workouts))}>{t('Empezar')}</button>
          <button type="button" className="swipe-action" aria-label={t`Borrar ${routine.name}`} onClick={() => { if (window.confirm(t('¿Eliminar esta rutina?'))) state.removeRoutine(routine.id); }}>{t('Borrar')}</button>
        </div>)}
        <button className="gym-start" onClick={newRoutine}><Plus size={18} />{t('Nueva rutina')}</button>
        {!active && <button className="gym-start" onClick={() => start(newWorkout(undefined, workouts))}><Plus size={18} />{t('Entrenamiento vacío')}</button>}
      </SmoothList>}

      {!inPlace && tab === 'historial' && <History workouts={workouts} names={names} onOpen={(workout) => openWorkout(() => setCorrecting(workout))} onExercise={openExercise} />}

      {!inPlace && tab === 'ejercicios' && <ExerciseList exercises={exercises} best={best} onPick={(exercise) => openExercise(exercise.id)} onCreate={createExercise} />}
    </div>

    {narrow && shown && <WorkoutSheet page={sheet}>{workoutDetail}<div className="gym-column" hidden={sheetPeeking}>{workout}</div></WorkoutSheet>}
    {editing && <RoutineEditor routine={editing} workouts={workouts} routines={routines} existing={routines.some((item) => item.id === editing.id)} exercises={exercises} names={names} onCreate={createExercise} onClose={() => setEditing(null)} onSave={saveRoutine}
      onDuplicate={(routine) => saveRoutine({ ...routine, id: crypto.randomUUID(), name: t`${routine.name} (copia)` })}
      onDelete={() => { if (window.confirm(t('¿Eliminar esta rutina?'))) { state.removeRoutine(editing.id); setEditing(null); } }} />}
  </main>;
}

function ActiveWorkout({ names, exercises, workouts, best, onFinish, onMinimize, onExercise, onCreate }: {
  names: ExerciseMap; exercises: Exercise[]; workouts: Workout[]; best: Map<string, WorkoutSet>;
  onFinish: () => void; onMinimize: () => void; onExercise: (id: string) => void; onCreate: (name: string, category: string) => Exercise;
}) {
  const { workout, setWorkout, restUntil, restTotal, rest } = useGymDraft();
  const active = workout!;
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => keepAboveKeyboard(bar.current!.closest<HTMLElement>('.page')!), []);
  const remaining = Math.max(0, Math.round((restUntil - now) / 1000));
  // Not a moment before, or it would silence the sound.
  const over = restUntil > 0 && now >= restUntil;
  useEffect(() => { if (over) { navigator.vibrate?.(200); rest(0); } }, [over, rest]);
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

/** Reminds, right above the keyboard, what the empty bar or machine weighs while a weight is typed. The set keeps the total the user writes. */
function BaseWeight({ exercise, onLeave, onDone }: { exercise: Exercise; onLeave: (to: EventTarget | null) => void; onDone: () => void }) {
  const dock = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  useEffect(() => followWebKeyboard(dock.current!), []);
  function save(value: number) {
    const { exercises, upsertExercise } = useWorkspace.getState();
    const saved = [...exercises, ...exerciseCatalog].find((item) => item.id === exercise.id) ?? exercise;
    upsertExercise({ ...saved, baseWeight: Math.min(500, value) || undefined });
  }
  // Without the default press, the focus goes straight from one field to the other and the keyboard stays up.
  return <div className="gym-base-dock" data-above-keyboard ref={dock}><div className="gym-base" onMouseDown={(event) => { if (event.target !== input.current) event.preventDefault(); }}>
    <label onClick={(event) => { if (event.target !== input.current) input.current?.focus(); }}><span>{t('Peso de la base')}</span><input ref={input} aria-label={t('Peso de la barra o la máquina vacía')} type="number" inputMode="decimal" min="0" max="500" step=".5" placeholder="—" value={exercise.baseWeight ?? ''} onFocus={(event) => event.target.select()} onBlur={(event) => onLeave(event.relatedTarget)}
      onKeyDown={(event) => { if (event.key === 'Enter') onDone(); }}
      onChange={(event) => { const value = numberFrom(event.target); if (Number.isFinite(value) && value >= 0) save(value); }} />kg</label>
    <button type="button" onClick={onDone}>{t('Listo')}</button>
  </div></div>;
}

/** The exercises, sets and notes of a workout, in progress or already finished. */
function WorkoutExercises({ workout: active, names, exercises, workouts, best, finished, onChange, onExercise, onCreate, onDone }: {
  workout: Workout; names: ExerciseMap; exercises: Exercise[]; workouts: Workout[]; best: Map<string, WorkoutSet>; finished?: boolean;
  onChange: (workout: Workout) => void; onExercise: (id: string) => void; onCreate: (name: string, category: string) => Exercise; onDone?: (log: WorkoutExerciseLog) => void;
}) {
  const [resting, setResting] = useState<string | null>(null);
  const [setMenu, setSetMenu] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [weighing, setWeighing] = useState<{ set: string; exercise: string } | null>(null);
  const weighed = weighing ? names.get(weighing.exercise) : undefined;
  // Going to another weight or to the base keeps the bar where it is.
  const leaveWeight = (to: EventTarget | null) => { if (!(to instanceof Element && to.closest('.gym-weight, .gym-base'))) setWeighing(null); };
  const swipe = useSwipeRows();
  const ids = active.exercises.map((log) => log.exerciseId).join();
  const previous = useMemo(() => ids.split(',').map((exerciseId, index, all) => previousSets(exerciseId, workouts, turnOf(all.map((id) => ({ exerciseId: id })), index))), [ids, workouts]);
  const rests = useMemo(() => restsBefore(active), [active]);
  const changeLog = (index: number, update: (log: WorkoutExerciseLog) => WorkoutExerciseLog) => onChange({ ...active, exercises: active.exercises.map((log, i) => i === index ? update(log) : log) });
  const changeSet = (exerciseIndex: number, setIndex: number, change: Partial<WorkoutSet>) => changeLog(exerciseIndex, (log) => ({ ...log, sets: log.sets.map((set, index) => index === setIndex ? { ...set, ...change } : set) }));
  const rows = useRef<HTMLDivElement>(null);
  const noteSeen = useSmoothList(rows);
  const reorder = (from: number, to: number) => onChange({ ...active, exercises: movedItem(active.exercises, from, to) });
  const grip = useDragRows(rows, (from, to) => { noteSeen(); reorder(from, to); });
  const removeSet = (exerciseIndex: number, index: number) => changeLog(exerciseIndex, (entry) => ({ ...entry, sets: entry.sets.filter((_, i) => i !== index) }));
  function toggle(exerciseIndex: number, setIndex: number) {
    const log = active.exercises[exerciseIndex], set = log.sets[setIndex];
    const first = finished ? undefined : setInTheWay(log.sets, setIndex);
    if (first) {
      // Points at the one that goes first instead of doing nothing.
      document.getElementById(`check-${first.id}`)?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.3)' }, { transform: 'scale(1)' }], { duration: 260, iterations: 2, easing: 'ease-in-out' });
      return;
    }
    if (!set.completed && !set.reps && !set.metrics) { document.getElementById(`reps-${set.id}`)?.focus(); return; }
    // Neither filling in a finished workout nor ticking again a set with later ones done says when it was done.
    const next = finished || log.sets.slice(setIndex + 1).some((item) => item.completed) ? { ...set, completed: !set.completed } : tickSet(set, !set.completed);
    changeLog(exerciseIndex, (entry) => ({ ...entry, sets: entry.sets.map((item, index) => index === setIndex ? next : item) }));
    if (!set.completed) onDone?.(log);
  }

  return <>
    <div ref={rows}>{active.exercises.map((log, exerciseIndex) => {
      const last = previous[exerciseIndex] ?? [];
      const id = entryKey(active.exercises, exerciseIndex);
      const record = best.get(log.exerciseId);
      const share = bodyShare(log.exerciseId);
      const title = <><ExerciseFigure exercise={names.get(log.exerciseId)} />{exerciseName(names, log.exerciseId)}{supersetLetter(active, log) && <small className="gym-superset">{t`Superserie ${supersetLetter(active, log)}`}</small>}</>;
      const remove = () => onChange({ ...active, exercises: active.exercises.filter((_, index) => index !== exerciseIndex) });
      let position = 0;
      return <section className="gym-exercise" data-row key={id}>
        <div className="gym-exercise-head">
          <button type="button" className="gym-exercise-name" onClick={() => onExercise(log.exerciseId)}>{title}</button>
          {finished ? <button type="button" className="gym-icon" aria-label={t`Quitar ${exerciseName(names, log.exerciseId)}`} onClick={remove}><X size={17} /></button>
            : <RestButton seconds={log.restSeconds} open={resting === id} onToggle={() => setResting(resting === id ? null : id)} />}
          <Grip name={exerciseName(names, log.exerciseId)} drag={grip} index={exerciseIndex} count={active.exercises.length} onMove={reorder} />
        </div>
        {!finished && resting === id && <RestPanel seconds={log.restSeconds} onChange={(restSeconds) => changeLog(exerciseIndex, (entry) => ({ ...entry, restSeconds }))} onRemove={remove} />}
        <input className="gym-note" aria-label={t('Notas del ejercicio')} placeholder={t('Notas')} value={log.notes ?? ''} onChange={(event) => changeLog(exerciseIndex, (entry) => ({ ...entry, notes: event.target.value }))} />

        {share ? <label className="gym-bodyweight">{t('Peso corporal')}<input aria-label={t('Peso corporal')} type="number" inputMode="decimal" min="0" max="400" step=".1" placeholder="—" value={active.bodyweight ?? ''} onFocus={(event) => event.target.select()}
          onChange={(event) => { const value = numberFrom(event.target); if (Number.isFinite(value) && value >= 0) onChange({ ...active, bodyweight: Math.min(400, value) || undefined }); }} />kg{share < 1 && <small>{t`cuenta el ${Math.round(share * 100)} %`}</small>}</label> : null}

        <div className="gym-set gym-set-head"><span>{t('Serie')}</span><span>{share == null ? 'kg' : '+kg'}</span><span>{t('Reps')}</span><span title={t('Repeticiones en reserva')}>RIR</span><span /></div>
        {log.sets.map((set, index) => {
          if (!set.type) position++;
          const before = last[index];
          const isRecord = set.completed && record != null && beats(log.exerciseId, set, record);
          return <div className={`gym-set ${set.completed ? 'completed' : set.edited ? '' : 'untouched'}`} key={set.id} {...swipe}>
            <button className={`gym-set-number ${set.type ?? ''}`} aria-label={t`Tipo de serie ${index + 1}`} aria-expanded={setMenu === set.id} onClick={() => setSetMenu(setMenu === set.id ? null : set.id)}>{set.type ? typeMark[set.type] : position}</button>
            {rests.has(set.id) && <RestMark seconds={rests.get(set.id)!} />}
            <span className="gym-cell"><input id={`weight-${set.id}`} className={`gym-weight ${canHaveBase(names.get(log.exerciseId)) ? 'with-base' : ''}`} onBlur={(event) => leaveWeight(event.relatedTarget)} aria-label={t`Peso serie ${index + 1}`} type="number" inputMode="decimal" min="0" step=".5" value={set.weight} onFocus={(event) => { setWeighing({ set: set.id, exercise: log.exerciseId }); event.target.select(); }}
              onChange={(event) => { const value = numberFrom(event.target); if (Number.isFinite(value) && value >= 0) changeSet(exerciseIndex, index, { weight: value, edited: true }); }} />{before && before.weight !== set.weight && <small title={t('La vez anterior')}>{num(before.weight)}</small>}</span>
            <span className="gym-cell"><input id={`reps-${set.id}`} aria-label={t`Repeticiones serie ${index + 1}`} type="number" inputMode="numeric" min="0" step="1" value={set.reps} onFocus={(event) => event.target.select()}
              onChange={(event) => { const value = numberFrom(event.target); if (Number.isFinite(value) && value >= 0) changeSet(exerciseIndex, index, { reps: Math.min(999, Math.floor(value)), edited: true }); }} />{before && before.reps !== set.reps && <small title={t('La vez anterior')}>{before.reps}</small>}</span>
            <span className="gym-cell"><input aria-label={t`RIR serie ${index + 1}`} type="number" inputMode="decimal" min="0" max="10" step=".5" value={set.rir ?? ''} onFocus={(event) => event.target.select()}
              onChange={(event) => { const value = numberFrom(event.target); if (Number.isFinite(value) && value >= 0) changeSet(exerciseIndex, index, { rir: event.target.value === '' ? undefined : Math.min(10, Math.round(value * 2) / 2), edited: true }); }} />{before?.rir != null && before.rir !== set.rir && <small title={t('La vez anterior')}>{before.rir}</small>}</span>
            <button className="gym-check" id={`check-${set.id}`} role="checkbox" aria-checked={set.completed} aria-disabled={!finished && Boolean(setInTheWay(log.sets, index)) || undefined} aria-label={t`Completar serie ${index + 1}`} onClick={() => toggle(exerciseIndex, index)}>{isRecord ? <Trophy size={17} /> : <Check size={18} />}</button>
            {isRecord && <p className="gym-record-note">{t('Récord:')} {set.weight > record.weight ? `${num(set.weight - record.weight)} ${t('kg más que tu mejor marca')}` : `${set.reps - record.reps} ${set.reps - record.reps === 1 ? t('repetición más que tu mejor marca') : t('repeticiones más que tu mejor marca')}`}</p>}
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
    })}</div>

    <button className="gym-start" onClick={() => setPicking(true)}><Plus size={16} />{t('Añadir ejercicio')}</button>
    <textarea className="gym-note" aria-label={t('Notas del entrenamiento')} placeholder={t('Notas del entrenamiento')} rows={1} value={active.notes ?? ''} onChange={(event) => onChange({ ...active, notes: event.target.value })} />
    {weighing && weighed && canHaveBase(weighed) && <BaseWeight exercise={weighed} onLeave={leaveWeight} onDone={() => document.getElementById(`weight-${weighing.set}`)?.focus({ preventScroll: true })} />}
    {picking && <ExercisePicker exercises={exercises} onCreate={onCreate} onClose={() => setPicking(false)}
      onAdd={(added) => { onChange({ ...active, exercises: [...active.exercises, ...added.map((id) => { const log = exerciseLog(id, 3, '8', workouts, undefined, active.exercises.filter((item) => item.exerciseId === id).length); return finished ? { ...log, sets: log.sets.map((set) => ({ ...set, completed: true })) } : log; })] }); setPicking(false); }} />}
  </>;
}

// The value of a date and time field is the user's own clock, without a zone.
const localMinute = (iso: string) => { const date = new Date(iso); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

/** A finished workout, opened as in a session but with the clock stopped. Volume and records come from the sets, so they follow by themselves. */
function WorkoutCorrection({ saved, names, exercises, workouts, onExercise, onClose, onSave, onRoutine, onDelete, onCreate }: {
  saved: Workout; names: ExerciseMap; exercises: Exercise[]; workouts: Workout[];
  onExercise: (id: string) => void; onClose: () => void; onSave: (workout: Workout) => void; onRoutine: (workout: Workout) => void; onDelete: () => void; onCreate: (name: string, category: string) => Exercise;
}) {
  const [draft, setDraft] = useState(saved);
  const [start, setStart] = useState(() => localMinute(saved.startedAt));
  const [minutes, setMinutes] = useState(() => saved.endedAt ? String(workoutMinutes(saved)) : '');
  const [initial] = useState({ start, minutes });
  const before = useMemo(() => workouts.filter((workout) => workout.id !== saved.id && workout.startedAt < saved.startedAt), [workouts, saved]);
  const best = useMemo(() => bestSets(before), [before]);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => { const page = bar.current!.closest<HTMLElement>('.page')!; page.scrollTop = 0; return keepAboveKeyboard(page); }, []);
  const [latest] = useState(() => localMinute(new Date().toISOString()));
  const future = start > latest;
  const changed = draft !== saved || start !== initial.start || minutes !== initial.minutes;

  const seconds = minutes !== initial.minutes ? minutes === '' ? null : Number(minutes) * 60 : saved.endedAt ? Math.max(0, Math.round((new Date(saved.endedAt).getTime() - new Date(saved.startedAt).getTime()) / 1000)) : null;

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
      <button type="button" className="round-button" aria-label={t('Cerrar entrenamiento')} onClick={() => { if (!changed || window.confirm(t('¿Descartar los cambios?'))) onClose(); }}><ChevronDown size={23} /></button>
      <div className="gym-session-time">{seconds != null && <strong aria-label={t('Duración')}>{clock(seconds)}</strong>}
        <span>{num(workoutVolume(draft))} kg · {setCount(completedSets(draft).length)}</span></div>
      <button className="gym-pill" disabled={!changed || !start || future || !completedSets(draft).length} onClick={save}>{t('Guardar')}</button>
    </div>
    <div className="gym-session-head"><input aria-label={t('Nombre del entrenamiento')} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></div>
    <div className="gym-when">
      <label>{t('Fecha y hora')}<input type="datetime-local" value={start} max={latest} onChange={(event) => setStart(event.target.value)} /></label>
      <label>{t('Duración (min)')}<input type="number" inputMode="numeric" min="0" max="1440" step="1" placeholder="—" value={minutes} onFocus={(event) => event.target.select()} onChange={(event) => setMinutes(event.target.value === '' ? '' : String(Math.min(1440, Math.max(0, Math.floor(numberFrom(event.target) || 0)))))} /></label>
      {future && <p>{t('La fecha no puede ser futura.')}</p>}
    </div>
    <WorkoutExercises onExercise={onExercise} finished workout={draft} names={names} exercises={exercises} workouts={before} best={best} onChange={setDraft} onCreate={onCreate} />
    <div className="gym-actions gym-finished-actions"><button onClick={() => onRoutine(draft)}>{t('Guardar como rutina')}</button><button className="danger" onClick={onDelete}>{t('Eliminar')}</button></div>
  </>;
}

function History({ workouts, names, onOpen, onExercise }: {
  workouts: Workout[]; names: ExerciseMap; onOpen: (workout: Workout) => void; onExercise: (id: string) => void;
}) {
  const sorted = useMemo(() => [...workouts].sort((a, b) => b.startedAt.localeCompare(a.startedAt)), [workouts]);
  const records = useMemo(() => recordCounts(workouts), [workouts]);
  const weeks = useMemo(() => weeklyTotals(workouts), [workouts]);
  const bests = useMemo(() => recordList(workouts), [workouts]);
  const [allRecords, setAllRecords] = useState(false);
  if (!sorted.length) return <p className="gym-empty">{t('Sin entrenamientos')}</p>;
  const top = Math.max(1, ...weeks.map((week) => week.volume || week.sessions));
  const week = weeks.at(-1)!;
  return <>
    <div className="gym-week">
      <div><strong>{week.sessions}</strong><span>{t('esta semana ·')} {num(week.volume)} kg</span></div>
      <div className="gym-bars" role="img" aria-label={t('Volumen de las últimas 8 semanas')}>{weeks.map((item) => <i key={item.start.getTime()} title={`${item.start.toLocaleDateString(locale, { day: 'numeric', month: 'short' })} · ${item.sessions} · ${num(item.volume)} kg`} style={{ height: `${Math.max(4, 100 * (item.volume || item.sessions) / top)}%` }} />)}</div>
    </div>
    <WorkoutCalendar workouts={workouts} onOpen={(done) => {
      // With several that day, the list is where to choose.
      if (done.length === 1) onOpen(done[0]);
      else document.getElementById(`workout-${done.at(-1)!.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }} />
    {bests.length > 0 && <section className="gym-records" aria-label={t('Récords personales')}><h2><Trophy size={18} />{t('Récords personales')}</h2>
      {bests.slice(0, allRecords ? undefined : 3).map((record) => <button type="button" key={record.exerciseId} onClick={() => onExercise(record.exerciseId)}><ExerciseFigure exercise={names.get(record.exerciseId)} /><span><strong>{exerciseName(names, record.exerciseId)}</strong><small>{day(record.date)}</small></span><b>{setText(record.exerciseId, record.set)}</b></button>)}
      {bests.length > 3 && <button type="button" className="gym-text" onClick={() => setAllRecords(!allRecords)}>{allRecords ? t('Ver menos') : t`Ver los ${bests.length}`}</button>}
    </section>}
    <h2 className="gym-heading">{t('Entrenamientos')}</h2>
    {sorted.map((workout) => {
      const prs = records.get(workout.id) ?? 0;
      return <button type="button" className="gym-entry" id={`workout-${workout.id}`} key={workout.id} onClick={() => onOpen(workout)}>
        <span className="gym-entry-head">
          <strong>{workout.title}</strong>
          <small>{day(workout.startedAt)}, {hour(workout.startedAt)}{workout.endedAt ? ` · ${workoutMinutes(workout)} min` : ''} · {setCount(completedSets(workout).length)}{prs > 0 && <span className="gym-pr"><Trophy size={11} />{prs}</span>}</small>
        </span>
        {workout.exercises.map((log, index) => {
          const done = log.sets.filter((set) => set.completed).length;
          return done > 0 && <span className="gym-entry-line" key={entryKey(workout.exercises, index)}><ExerciseFigure exercise={names.get(log.exerciseId)} /><span>{exerciseName(names, log.exerciseId)}</span><small>{setCount(done)}</small></span>;
        })}
      </button>;
    })}
  </>;
}

type Metric = 'weight' | 'oneRepMax' | 'volume';
const metrics: Array<[Metric, string]> = [['weight', t('Peso máx.')], ['oneRepMax', t('1RM est.')], ['volume', t('Volumen')]];

function ExerciseDetail({ exercise, workouts, backLabel, onBack }: { exercise: Exercise; workouts: Workout[]; backLabel: string; onBack: () => void }) {
  const [metric, setMetric] = useState<Metric>(bodyShare(exercise.id) ? 'volume' : 'weight');
  // The weight of these exercises is only what is added, so an estimated maximum would mean nothing.
  const shownMetrics = bodyShare(exercise.id) == null ? metrics : metrics.filter(([id]) => id !== 'oneRepMax').map(([id, label]): [Metric, string] => [id, id === 'weight' ? t('Peso añadido') : label]);
  const history = useMemo(() => exerciseHistory(exercise.id, workouts), [exercise.id, workouts]);
  const charted = history.slice(0, 12).reverse();
  const muscles = exerciseMuscles(exercise);
  return <>
    <div className="gym-detail-head">
      <button className="gym-icon" aria-label={backLabel} onClick={onBack}><ChevronLeft size={19} /></button>
      <div><h2>{exercise.name}</h2><small>{gymLabel(exercise.category)} · {gymLabel(exercise.equipment)}</small></div>
    </div>
    <ExerciseDemo exercise={exercise} />
    {muscles && <dl className="gym-muscles">
      <div><dt>{t('Músculos directos')}</dt><dd>{muscles.direct}</dd></div>
      <div><dt>{t('Músculos indirectos')}</dt><dd>{muscles.indirect || t('Ninguno destacable')}</dd></div>
    </dl>}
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

function movedItem<T>(items: T[], from: number, to: number) { const next = [...items]; next.splice(to, 0, ...next.splice(from, 1)); return next; }

/** Folds and unfolds the rest of an exercise. It is coloured when one is chosen. */
function RestButton({ seconds, open, onToggle }: { seconds?: number; open: boolean; onToggle: () => void }) {
  return <button type="button" className={`gym-icon gym-rest-button ${seconds ? 'on' : ''}`} aria-label={t('Descanso')} title={t('Descanso')} aria-expanded={open} onClick={onToggle}><Timer size={18} /></button>;
}
function RestPanel({ seconds, onChange, onRemove }: { seconds?: number; onChange: (seconds: number) => void; onRemove: () => void }) {
  return <div className="gym-actions">
    <label>{t('Descanso')} <select aria-label={t('Descanso del ejercicio')} value={seconds ?? DEFAULT_REST} onChange={(event) => onChange(Number(event.target.value))}>{restOptions.map((option) => <option key={option} value={option}>{option ? clock(option) : t('No')}</option>)}</select></label>
    <button type="button" className="danger" onClick={onRemove}>{t('Quitar')}</button>
  </div>;
}
/** Six dots to take an exercise and drag it; the arrow keys move it too. */
function Grip({ name, drag, index, count, onMove }: { name: string; drag: ReturnType<typeof useDragRows>; index: number; count: number; onMove: (from: number, to: number) => void }) {
  return <button type="button" className="gym-grip" aria-label={t`Mover ${name}`} title={t('Arrastrar para cambiar el orden')} {...drag}
    onKeyDown={(event) => { const to = event.key === 'ArrowUp' ? index - 1 : event.key === 'ArrowDown' ? index + 1 : -1; if (to >= 0 && to < count) { event.preventDefault(); onMove(index, to); } }}><GripVertical size={20} /></button>;
}

/** The exercises of a routine as small pictures, in one line that slides sideways when they do not fit. The names are for who cannot see them. */
function RoutineFigures({ routine, names, onOpen }: { routine: Routine; names: ExerciseMap; onOpen: () => void }) {
  const list = routine.exercises.map((item) => exerciseName(names, item.exerciseId)).join(', ');
  return <div className="gym-routine-figures" role="img" aria-label={list} title={list} onClick={onOpen}>
    {routine.exercises.map((item, index) => <ExerciseFigure key={entryKey(routine.exercises, index)} exercise={names.get(item.exerciseId)} />)}
  </div>;
}

function SmoothList({ children }: { children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null);
  useSmoothList(list);
  return <div ref={list}>{children}</div>;
}

function RoutineEditor({ routine, workouts, routines, existing, exercises, names, onClose, onSave, onDuplicate, onDelete, onCreate }: {
  routine: Routine; workouts: Workout[]; routines: Routine[]; existing: boolean; exercises: Exercise[]; names: ExerciseMap; onClose: () => void; onSave: (routine: Routine) => void;
  onDuplicate: (routine: Routine) => void; onDelete: () => void; onCreate: (name: string, category: string) => Exercise;
}) {
  const [draft, setDraft] = useState(() => ({ ...routine, exercises: routine.exercises.map((item) => ({ ...item, id: item.id ?? crypto.randomUUID() })) }));
  const [opened] = useState(draft);
  const close = () => { if (JSON.stringify(draft) === JSON.stringify(opened) || window.confirm(t('¿Descartar los cambios?'))) onClose(); };
  const body = useSheetKeyboard();
  // An exercise opened from here covers the routine, which stays underneath as it was.
  const [peek, setPeek] = useState<string | null>(null);
  const stage = useRef<HTMLDivElement>(null), detail = useRef<HTMLDivElement>(null), detailTop = useRef(0);
  const peeked = peek ? names.get(peek) : undefined, peeking = Boolean(peeked);
  useLayoutEffect(() => { if (peeking) detail.current!.scrollTop = detailTop.current; }, [peeking]);
  function openExercise(exercise: string) {
    (document.activeElement as HTMLElement | null)?.blur();
    detailTop.current = 0;
    movePage('push', () => setPeek(exercise), '.routine-body');
  }
  const leaveExercise = () => movePage('pop', () => setPeek(null), '.routine-body');
  useSwipeBack(stage, '.gym-peek', peeking, () => setPeek(null), () => setPeek(peek), '.routine-body');
  const noteSeen = useSmoothList(body);
  const [resting, setResting] = useState<string | null>(null);
  const reorder = (from: number, to: number) => setDraft((now) => ({ ...now, exercises: movedItem(now.exercises, from, to) }));
  const grip = useDragRows(body, (from, to) => { noteSeen(); reorder(from, to); });
  const [picking, setPicking] = useState(false);
  useEffect(() => { const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { if (peeking) leaveExercise(); else close(); } }; window.addEventListener('keydown', escape); return () => window.removeEventListener('keydown', escape); });
  const change = (index: number, value: Partial<Routine['exercises'][number]>) => setDraft({ ...draft, exercises: draft.exercises.map((item, i) => i === index ? { ...item, ...value } : item) });
  const named = { ...draft, name: draft.name.trim() };
  return <div className="modal-backdrop gym-backdrop" onMouseDown={close}><SheetExit leave={close} />
    <form className="gym-sheet" role="dialog" aria-label={t('Editar rutina')} onMouseDown={(event) => event.stopPropagation()} onSubmit={(event) => { event.preventDefault(); if (named.name) onSave(named); }}>
      <div className="routine-body" ref={stage}>
      <div className="gym-sheet-body" ref={body} inert={peeking}>
        <div className="gym-session-head"><input aria-label={t('Nombre de rutina')} placeholder={t('Nombre de rutina')} autoFocus required value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /><button type="button" className="gym-icon" aria-label={t('Cerrar rutina')} onClick={close}><X size={17} /></button></div>
        {draft.exercises.length > 0 && <div className="gym-routine-line gym-set-head"><span>{t('Ejercicio')}</span><span>{t('Series')}</span><span /><span /></div>}
        {draft.exercises.map((entry, index) => <div data-row key={entry.id}>
          <div className="gym-routine-line">
            <button type="button" className="gym-routine-name" onClick={() => openExercise(entry.exerciseId)}><ExerciseFigure exercise={names.get(entry.exerciseId)} />{exerciseName(names, entry.exerciseId)}</button>
            <input aria-label={t('Series objetivo')} type="number" inputMode="numeric" min="1" max="20" required value={entry.targetSets} onFocus={(event) => event.target.select()} onChange={(event) => change(index, { targetSets: Math.min(20, Math.max(1, numberFrom(event.target))) })} />
            <RestButton seconds={entry.restSeconds} open={resting === entry.id} onToggle={() => setResting(resting === entry.id ? null : entry.id)} />
            <Grip name={exerciseName(names, entry.exerciseId)} drag={grip} index={index} count={draft.exercises.length} onMove={reorder} />
          </div>
          {resting === entry.id && <RestPanel seconds={entry.restSeconds} onChange={(restSeconds) => change(index, { restSeconds })} onRemove={() => setDraft({ ...draft, exercises: draft.exercises.filter((_, i) => i !== index) })} />}
        </div>)}
        <button type="button" className="gym-start" onClick={() => setPicking(true)}><Plus size={16} />{t('Añadir ejercicio')}</button>
      </div>
      <div className="gym-sheet-foot" inert={peeking}>
        {existing && <><button type="button" className="gym-text danger" onClick={onDelete}>{t('Eliminar')}</button><button type="button" className="gym-text" disabled={!named.name} onClick={() => onDuplicate(named)}>{t('Duplicar')}</button></>}
        <button className="gym-pill" type="submit">{t('Guardar')}</button>
      </div>
      {peeked && <div className="gym-sheet-body gym-peek" ref={detail} onScroll={(event) => { detailTop.current = event.currentTarget.scrollTop; }}><ExerciseDetail key={peeked.id} exercise={peeked} workouts={workouts} backLabel={t('Volver a la rutina')} onBack={leaveExercise} /></div>}
      </div>
    </form>
    {picking && <ExercisePicker exercises={exercises} onCreate={onCreate} onClose={() => setPicking(false)}
      onAdd={(ids) => { setDraft({ ...draft, exercises: [...draft.exercises, ...ids.map((exerciseId) => ({ id: crypto.randomUUID(), exerciseId, targetSets: usualSets(exerciseId, draft.exercises, workouts, routines), repRange: '8' }))] }); setPicking(false); }} />}
  </div>;
}
