import { t } from '../i18n';
import { useState, type MouseEvent as ReactMouseEvent } from 'react';
import { ChevronRight, FileText, Pencil, Trash2 } from 'lucide-react';
import { useWorkspace } from '../store/useWorkspace';
import { movePage } from '../lib/pageMotion';
import { useHold } from '../lib/useHold';
import type { Project } from '../types';
import { NoteMenu } from './NoteMenu';
import { TabHeader } from './PageHeader';

export function ProjectsView() {
  const allProjects = useWorkspace((state) => state.projects);
  const notes = useWorkspace((state) => state.notes);
  const addProject = useWorkspace((state) => state.addProject);
  const updateProject = useWorkspace((state) => state.updateProject);
  const removeProject = useWorkspace((state) => state.removeProject);
  const openProject = useWorkspace((state) => state.openProject);
  const setActiveNote = useWorkspace((state) => state.setActiveNote);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const hold = useHold('button.project-item', () => { setEditing(true); setAdding(false); });
  // Holding the document to go on with opens the same menu as in its project.
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const renameNote = useWorkspace((state) => state.renameNote);
  const holdNote = useHold('.continue-note button', (row, x, y) => { if (row.dataset.note) setMenu({ id: row.dataset.note, x: x - 20, y: y + 20 }); });
  // The gym is a section of its own, so it is not listed with the document projects.
  const projects = allProjects.filter((project) => project.id !== 'gym');
  const documents = Object.values(notes).filter((note) => projects.some((project) => project.id === note.projectId));
  const latest = documents.reduce<typeof documents[number] | undefined>((last, note) => !last || note.updatedAt > last.updatedAt ? note : last, undefined);
  const count = (id: string) => documents.filter((note) => note.projectId === id).length;

  function save(project: Project, change: Partial<Project>) { const next = { ...project, ...change }; if (next.title !== project.title || next.emoji !== project.emoji) updateProject(next); }

  const touchMenu = (event: ReactMouseEvent) => { if ((event.nativeEvent as globalThis.PointerEvent).pointerType === 'touch') event.preventDefault(); };

  return <main className="page projects-view"><div className="page-column">
    <TabHeader title={t('Proyectos')} subtitle={documents.length === 1 ? t('1 documento') : t`${documents.length} documentos`} addLabel={t('Nuevo proyecto')} onAdd={() => { setAdding(true); setEditing(false); }}>
      <button type="button" className={`round-button ${editing ? 'active' : ''}`} aria-label={editing ? t('Terminar de editar') : t('Editar proyectos')} aria-pressed={editing} onClick={() => { setEditing(!editing); setAdding(false); }}>{editing ? <strong>{t('Listo')}</strong> : <Pencil size={20} />}</button>
    </TabHeader>
    <div className="project-list" {...hold} onContextMenu={touchMenu}>
      {projects.map((project) => editing ? <div className="project-item editing" key={project.id}>
        <input className="project-emoji-input" aria-label={t`Símbolo de ${project.title}`} defaultValue={project.emoji} maxLength={8} onFocus={(event) => event.target.select()} onBlur={(event) => save(project, { emoji: event.target.value.trim() || project.emoji })} />
        <input aria-label={t`Nombre de ${project.title}`} defaultValue={project.title} maxLength={80} onBlur={(event) => save(project, { title: event.target.value.trim() || project.title })} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
        <button type="button" className="round-button danger" aria-label={t`Eliminar ${project.title}`} onClick={() => { if (window.confirm(t`¿Eliminar «${project.title}» y todas sus notas?`)) removeProject(project.id); }}><Trash2 size={19} /></button>
      </div> : <button type="button" className="project-item" key={project.id} aria-label={t`Abrir ${project.title}`} onClick={() => movePage('push', () => openProject(project.id))}>
        <span className="project-emoji">{project.emoji}</span><strong>{project.title}</strong><small>{count(project.id) || ''}</small><ChevronRight size={19} />
      </button>)}
      {adding && <form className="project-item editing" onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget), title = String(data.get('title')).trim();
        if (title) addProject({ id: crypto.randomUUID(), title, emoji: String(data.get('emoji')).trim() || '📁', context: [] });
        setAdding(false);
      }} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.requestSubmit(); }} onKeyDown={(event) => { if (event.key === 'Escape') setAdding(false); }}>
        <input className="project-emoji-input" name="emoji" aria-label={t('Símbolo del proyecto nuevo')} defaultValue="📁" maxLength={8} onFocus={(event) => event.target.select()} />
        <input name="title" aria-label={t('Nombre del proyecto nuevo')} placeholder={t('Nombre del proyecto')} autoFocus maxLength={80} />
        <button type="submit" className="soft-button">{t('Crear')}</button>
      </form>}
      {!projects.length && !adding && <p className="empty-note">{t('Aún no hay proyectos.')}</p>}
    </div>
    {latest && !editing && <section className="continue-note" {...holdNote} onContextMenu={touchMenu}><h2>{t('Seguir con')}</h2>{renaming === latest.id
      ? <div className="tree-draft-row"><FileText size={20} /><input autoFocus aria-label={t('Cambiar nombre')} defaultValue={latest.title} onFocus={(event) => event.target.select()} onBlur={(event) => { const title = event.target.value.trim(); if (title && title !== latest.title) renameNote(latest.id, title); setRenaming(null); }} onKeyDown={(event) => { if (event.key === 'Escape') event.currentTarget.value = latest.title; if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur(); }} /></div>
      : <button type="button" data-note={latest.id} onClick={() => movePage('push', () => setActiveNote(latest.id))}><FileText size={20} /><span><strong>{latest.title}</strong><small>{projects.find((project) => project.id === latest.projectId)?.title}</small></span><ChevronRight size={19} /></button>}</section>}
    {menu && notes[menu.id] && <NoteMenu note={notes[menu.id]} x={menu.x} y={menu.y} onClose={() => setMenu(null)} onRename={() => setRenaming(menu.id)} />}
  </div></main>;
}
