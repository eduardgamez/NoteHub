import { t } from '../i18n';
import { useState } from 'react';
import { ChevronRight, FileText, Pencil, Plus, Trash2 } from 'lucide-react';
import { useWorkspace } from '../store/useWorkspace';
import type { Project } from '../types';
import { PageHeader } from './PageHeader';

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
  // The gym is a section of its own, so it is not listed with the document projects.
  const projects = allProjects.filter((project) => project.id !== 'gym');
  const documents = Object.values(notes).filter((note) => projects.some((project) => project.id === note.projectId));
  const latest = documents.reduce<typeof documents[number] | undefined>((last, note) => !last || note.updatedAt > last.updatedAt ? note : last, undefined);
  const count = (id: string) => documents.filter((note) => note.projectId === id).length;

  function save(project: Project, change: Partial<Project>) { const next = { ...project, ...change }; if (next.title !== project.title || next.emoji !== project.emoji) updateProject(next); }

  return <main className="page projects-view"><div className="page-column">
    <PageHeader title={t('Proyectos')}>
      <button type="button" className={`round-button ${editing ? 'active' : ''}`} aria-label={editing ? t('Terminar de editar') : t('Editar proyectos')} aria-pressed={editing} onClick={() => { setEditing(!editing); setAdding(false); }}>{editing ? <strong>{t('Listo')}</strong> : <Pencil size={20} />}</button>
      <button type="button" className="round-button primary" aria-label={t('Nuevo proyecto')} onClick={() => { setAdding(true); setEditing(false); }}><Plus size={22} /></button>
    </PageHeader>
    <div className="project-list">
      {projects.map((project) => editing ? <div className="project-item editing" key={project.id}>
        <input className="project-emoji-input" aria-label={t`Símbolo de ${project.title}`} defaultValue={project.emoji} maxLength={8} onFocus={(event) => event.target.select()} onBlur={(event) => save(project, { emoji: event.target.value.trim() || project.emoji })} />
        <input aria-label={t`Nombre de ${project.title}`} defaultValue={project.title} maxLength={80} onBlur={(event) => save(project, { title: event.target.value.trim() || project.title })} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
        <button type="button" className="round-button danger" aria-label={t`Eliminar ${project.title}`} onClick={() => { if (window.confirm(t`¿Eliminar «${project.title}» y todas sus notas?`)) removeProject(project.id); }}><Trash2 size={19} /></button>
      </div> : <button type="button" className="project-item" key={project.id} aria-label={t`Abrir ${project.title}`} onClick={() => openProject(project.id)}>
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
    {latest && !editing && <section className="continue-note"><h2>{t('Seguir con')}</h2><button type="button" onClick={() => setActiveNote(latest.id)}><FileText size={20} /><span><strong>{latest.title}</strong><small>{projects.find((project) => project.id === latest.projectId)?.title}</small></span><ChevronRight size={19} /></button></section>}
  </div></main>;
}
