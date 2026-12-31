import { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { locale, t } from '../../i18n';
import { SheetExit } from '../../lib/pageMotion';
import { preserveFirst } from '../../lib/storage';
import { compareCopy, joinItems, readCopy, type CopyDifference } from '../../store/backupCopy';
import type { RestoredItems } from '../../store/trash';
import { useWorkspace, workspaceDataFrom } from '../../store/useWorkspace';

/** «2 proyectos, 5 notas y 1 evento», or nothing. */
function summary({ projects, folders, notes, calendarEvents, tasks, routines, workouts, exercises, chats, profile }: RestoredItems) {
  const parts = ([
    [projects, t('proyecto'), t('proyectos')], [folders, t('carpeta'), t('carpetas')], [notes, t('nota'), t('notas')], [calendarEvents, t('evento'), t('eventos')],
    [tasks, t('recordatorio'), t('recordatorios')], [routines, t('rutina'), t('rutinas')], [workouts, t('entreno'), t('entrenos')], [exercises, t('ejercicio'), t('ejercicios')], [chats, t('chat'), t('chats')],
  ] as const).filter(([items]) => items?.length).map(([items, one, many]) => `${items!.length} ${items!.length === 1 ? one : many}`);
  return new Intl.ListFormat(locale).format([...parts, ...(profile ? [t('la memoria')] : [])]);
}

/** Loads a file made with «Descargar datos actuales». What exists only here always stays. */
export function RestoreCopy() {
  const input = useRef<HTMLInputElement>(null);
  const [difference, setDifference] = useState<CopyDifference | null>(null);
  async function open(file: File) {
    const copy = readCopy(await file.text().catch(() => ''));
    if (copy) setDifference(compareCopy(workspaceDataFrom(useWorkspace.getState()), copy));
    else window.alert(t('Este archivo no es una copia de NoteHub.'));
  }
  return <>
    <input ref={input} type="file" hidden accept=".json,application/json" aria-label={t('Archivo de la copia')} onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void open(file); event.currentTarget.value = ''; }} />
    <button type="button" className="secondary-button" onClick={() => input.current?.click()}><Upload size={14} />{t('Restaurar una copia')}</button>
    {difference && <RestoreSheet difference={difference} onClose={() => setDifference(null)} />}
  </>;
}

function RestoreSheet({ difference: { missing, changed }, onClose }: { difference: CopyDifference; onClose: () => void }) {
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); }; window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close); }, [onClose]);
  const added = summary(missing), different = summary(changed);
  async function restore() {
    setBusy(true);
    if (replace) try { await preserveFirst(workspaceDataFrom(useWorkspace.getState())); } catch {
      setBusy(false);
      window.alert(t('No se ha podido guardar una copia de lo que tienes ahora, así que no se ha cambiado nada.'));
      return;
    }
    useWorkspace.getState().restoreItems(replace ? joinItems(missing, changed) : missing);
    onClose();
  }
  return <div className="modal-backdrop gym-backdrop" onMouseDown={onClose}><SheetExit leave={onClose} />
    <div className="gym-sheet restore-sheet" role="dialog" aria-label={t('Restaurar una copia')} onMouseDown={(event) => event.stopPropagation()}>
      <div className="gym-sheet-body">
        <h2>{t('Restaurar una copia')}</h2>
        <p>{added ? <>{t('Se añade lo que ahora te falta:')} <strong>{added}</strong>.</> : t('No te falta nada de esta copia.')}</p>
        {different && <div className="permission-grid"><label><span className="settings-switch">{t('Volver también a la versión de la copia')}<small>{t`Ha cambiado desde entonces: ${different}. Se sustituye lo que tienes ahora.`}</small></span><button type="button" className={replace ? 'enabled' : ''} aria-label={t('Volver también a la versión de la copia')} aria-pressed={replace} onClick={() => setReplace(!replace)}><i /></button></label></div>}
      </div>
      <div className="gym-sheet-foot"><button type="button" className="gym-text" onClick={onClose}>{t('Cancelar')}</button><button type="button" className="gym-pill" disabled={busy || !added && !replace} onClick={() => void restore()}>{t('Restaurar')}</button></div>
    </div>
  </div>;
}
