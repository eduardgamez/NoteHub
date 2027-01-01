import { t } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Folder, FolderInput, Pencil, Trash2 } from 'lucide-react';
import { useWorkspace } from '../store/useWorkspace';
import type { Note } from '../types';

type Place = { projectId: string; folderId?: string; title: string; emoji?: string; depth: number };

/** The options of a document, the same in its project and in «Seguir con». Renaming is left to the row that shows it. */
export function NoteMenu({ note, x, y, onClose, onRename, onMoved }: { note: Note; x: number; y: number; onClose: () => void; onRename: () => void; onMoved?: (folderId?: string) => void }) {
  const projects = useWorkspace((state) => state.projects);
  const allFolders = useWorkspace((state) => state.folders);
  const duplicateNote = useWorkspace((state) => state.duplicateNote);
  const moveNote = useWorkspace((state) => state.moveNote);
  const removeNote = useWorkspace((state) => state.removeNote);
  const [moving, setMoving] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null), close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  useEffect(() => {
    const closeOutside = (event: PointerEvent) => { if (event.target instanceof Node && !menuRef.current?.contains(event.target)) close.current(); };
    const closeEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') close.current(); };
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('keydown', closeEscape);
    return () => { document.removeEventListener('pointerdown', closeOutside, true); document.removeEventListener('keydown', closeEscape); };
  }, []);

  // Where a document can go: this project first, each one followed by its folders. The gym has no documents of its own to show.
  const places = projects.filter((item) => item.id !== 'gym' || item.id === note.projectId).sort((a, b) => Number(b.id === note.projectId) - Number(a.id === note.projectId)).flatMap((item) => {
    const own = allFolders.filter((folder) => folder.projectId === item.id);
    const inside = (parentId: string | undefined, depth: number): Place[] => own.filter((folder) => parentId ? folder.parentId === parentId : !own.some((parent) => parent.id === folder.parentId))
      .flatMap((folder) => [{ projectId: item.id, folderId: folder.id, title: folder.title, depth }, ...inside(folder.id, depth + 1)]);
    return [{ projectId: item.id, title: item.title, emoji: item.emoji, depth: 0 }, ...inside(undefined, 1)];
  });
  const folderId = allFolders.some((folder) => folder.projectId === note.projectId && folder.id === note.folderId) ? note.folderId : undefined;
  const isHere = (place: Place) => note.projectId === place.projectId && place.folderId === folderId;
  const placesHeight = Math.min(places.length * 42 + 12, window.innerHeight * .6);

  return createPortal(moving ? <div ref={menuRef} className="project-context-menu places" role="menu" aria-label={t('Mover a…')} style={{ left: Math.max(8, Math.min(x, window.innerWidth - 268)), top: Math.max(8, Math.min(y, window.innerHeight - placesHeight - 24)) }}>
    {places.map((place) => <button role="menuitem" key={place.folderId ?? place.projectId} disabled={isHere(place)} style={{ paddingLeft: 12 + place.depth * 16 }} onClick={() => { onClose(); onMoved?.(place.folderId); moveNote(note.id, place.projectId, place.folderId); }}>{place.folderId ? <Folder size={15} /> : <i>{place.emoji}</i>}<span>{place.title}</span>{isHere(place) && <Check size={15} />}</button>)}
  </div> : <div ref={menuRef} className="project-context-menu" role="menu" aria-label={t('Opciones')} style={{ left: Math.max(8, Math.min(x, window.innerWidth - 198)), top: Math.max(8, Math.min(y, window.innerHeight - 190)) }}>
    <button role="menuitem" onClick={() => { onClose(); onRename(); }}><Pencil size={15} />{t('Cambiar nombre')}</button>
    <button role="menuitem" onClick={() => { onClose(); duplicateNote(note.id); }}><Copy size={15} />{t('Duplicar')}</button>
    {places.length > 1 && <button role="menuitem" onClick={() => setMoving(true)}><FolderInput size={15} />{t('Mover a…')}</button>}
    <button role="menuitem" className="danger" onClick={() => { onClose(); if (window.confirm(t`¿Eliminar «${note.title}»?`)) removeNote(note.id); }}><Trash2 size={15} />{t('Eliminar')}</button>
  </div>, document.body);
}
