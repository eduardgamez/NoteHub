import { useEffect, useMemo, useState } from 'react';
import { Check, Plus, Search } from 'lucide-react';
import { t } from '../../i18n';
import { bodyShare } from '../../gym/bodyweight';
import { gymLabel, matchesExercise } from '../../gym/catalog';
import { num } from '../../gym/format';
import { useSheetKeyboard } from '../../gym/sheetKeyboard';
import { SheetExit } from '../../lib/pageMotion';
import type { Exercise, WorkoutSet } from '../../types';
import { ExerciseFigure } from './ExerciseFigure';

export function ExerciseList({ exercises, best, selected, onPick, onCreate }: {
  exercises: Exercise[]; best?: Map<string, WorkoutSet>; selected?: string[];
  onPick: (exercise: Exercise) => void; onCreate: (name: string, category: string) => Exercise;
}) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const groups = useMemo(() => {
    const all = [...new Set(exercises.map((exercise) => gymLabel(exercise.category)))], core = gymLabel('Core'), glutes = gymLabel('Glúteos');
    return all.includes(core) && all.includes(glutes) ? all.filter((name) => name !== core).flatMap((name) => name === glutes ? [core, name] : [name]) : all;
  }, [exercises]);
  const text = query.trim().toLowerCase();
  const visible = exercises.filter((exercise) => (!group || gymLabel(exercise.category) === group) && matchesExercise(exercise, text));
  return <>
    <label className="gym-search"><Search size={16} /><input aria-label={t('Buscar ejercicios')} placeholder={t('Buscar')} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    <div className="gym-chips">{groups.map((name) => <button type="button" key={name} className={group === name ? 'active' : ''} aria-pressed={group === name} onClick={() => setGroup(group === name ? '' : name)}>{name}</button>)}</div>
    <div className="gym-list">
      {visible.map((exercise) => {
        const record = best?.get(exercise.id);
        const chosen = selected?.includes(exercise.id);
        return <button type="button" className={`gym-row-main gym-list-row ${chosen ? 'chosen' : ''}`} aria-pressed={selected ? chosen : undefined} key={exercise.id} onClick={() => onPick(exercise)}>
          <ExerciseFigure exercise={exercise} />
          <span><strong>{exercise.name}</strong><small>{gymLabel(exercise.category)} · {gymLabel(exercise.equipment)}</small></span>
          {selected ? <Check size={16} visibility={chosen ? undefined : 'hidden'} /> : record ? <em>{record.weight ? `${bodyShare(exercise.id) == null ? '' : '+'}${num(record.weight)} kg` : `${record.reps} ${t('reps')}`}</em> : null}
        </button>;
      })}
      {text && !exercises.some((exercise) => exercise.name.toLowerCase() === text) && <button type="button" className="gym-text" onClick={() => { onPick(onCreate(query.trim(), group)); setQuery(''); }}><Plus size={14} />{t`Crear «${query.trim()}»`}</button>}
    </div>
  </>;
}

export function ExercisePicker({ single, exercises, onAdd, onClose, onCreate }: { /** Picking one is enough and closes the sheet. */ single?: boolean; exercises: Exercise[]; onAdd: (ids: string[]) => void; onClose: () => void; onCreate: (name: string, category: string) => Exercise }) {
  const [selected, setSelected] = useState<string[]>([]);
  const body = useSheetKeyboard();
  // Captured first so Escape closes only this sheet when it sits above the routine editor.
  useEffect(() => { const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopImmediatePropagation(); onClose(); } }; window.addEventListener('keydown', close, true); return () => window.removeEventListener('keydown', close, true); }, [onClose]);
  return <div className="modal-backdrop gym-backdrop" onMouseDown={(event) => { event.stopPropagation(); onClose(); }}><SheetExit leave={() => { if (!selected.length || window.confirm(t('¿Descartar los cambios?'))) onClose(); }} />
    <div className="gym-sheet" role="dialog" aria-label={single ? t('Elegir ejercicio') : t('Añadir ejercicios')} onMouseDown={(event) => event.stopPropagation()}>
      <div className="gym-sheet-body" ref={body}>
        <ExerciseList exercises={exercises} selected={selected} onCreate={onCreate} onPick={(exercise) => single ? onAdd([exercise.id]) : setSelected(selected.includes(exercise.id) ? selected.filter((id) => id !== exercise.id) : [...selected, exercise.id])} />
      </div>
      <div className="gym-sheet-foot"><button type="button" className="gym-text" onClick={onClose}>{t('Cancelar')}</button>{!single && <button type="button" className="gym-pill" disabled={!selected.length} onClick={() => onAdd(selected)}>{t('Añadir')}{selected.length ? ` ${selected.length}` : ''}</button>}</div>
    </div>
  </div>;
}
