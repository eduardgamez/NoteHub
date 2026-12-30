import { t } from '../../i18n';
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { navigate } from '../../lib/navigate';
import { useWorkspace } from '../../store/useWorkspace';
import { PageHeader } from '../PageHeader';

export function ContextView() {
  const project = useWorkspace((state) => state.projects.find((item) => item.id === state.activeProjectId));
  const allFolders = useWorkspace((state) => state.folders);
  const setContextItem = useWorkspace((state) => state.setContextItem);
  const removeContextItem = useWorkspace((state) => state.removeContextItem);
  const setFolderContextItem = useWorkspace((state) => state.setFolderContextItem);
  const removeFolderContextItem = useWorkspace((state) => state.removeFolderContextItem);
  const [scope, setScope] = useState('');
  const [draft, setDraft] = useState({ label: '', value: '' });
  if (!project) return null;
  const folders = allFolders.filter((item) => item.projectId === project.id);
  const folder = folders.find((item) => item.id === scope);
  const items = folder?.context ?? project.context;
  const save = (item: { id: string; label: string; value: string }) => folder ? setFolderContextItem(folder.id, item) : setContextItem(project.id, item);

  function add(event: React.FormEvent) {
    event.preventDefault(); if (!draft.label.trim() || !draft.value.trim()) return;
    save({ id: crypto.randomUUID(), label: draft.label.trim(), value: draft.value.trim() });
    setDraft({ label: '', value: '' });
  }

  return <main className="page context-view"><div className="page-column">
    <PageHeader title={t('Lo que sabe la IA')} onBack={() => navigate('project')} />
    <p className="page-intro">{t('Datos de')} {project.title} {t('que la IA tiene en cuenta en este proyecto.')}</p>
    {folders.length > 0 && <div className="context-scopes" role="group" aria-label={t('Proyecto o carpeta')}><button type="button" aria-pressed={!folder} onClick={() => setScope('')}>{t('Todo el proyecto')}</button>
      {folders.map((item) => <button type="button" aria-pressed={folder?.id === item.id} onClick={() => setScope(item.id)} key={item.id}>{item.title}</button>)}</div>}
    <div className="context-fields">{items.map((item) => <div className="context-field" key={item.id}><input className="context-label" value={item.label} aria-label={t('Dato')} onChange={(event) => save({ ...item, label: event.target.value })} /><input value={item.value} aria-label={t`Valor de ${item.label}`} onChange={(event) => save({ ...item, value: event.target.value })} /><button type="button" className="round-button danger" aria-label={t`Eliminar ${item.label}`} onClick={() => folder ? removeFolderContextItem(folder.id, item.id) : removeContextItem(project.id, item.id)}><Trash2 size={17} /></button></div>)}
      {!items.length && <p className="empty-note">{t('Todavía no hay datos.')}</p>}</div>
    <form className="context-add" onSubmit={add}><input placeholder={t('Dato, por ejemplo Examen')} aria-label={t('Dato nuevo')} value={draft.label} onChange={(event) => setDraft({ ...draft, label: event.target.value })} /><input placeholder={t('Valor, por ejemplo 21 de enero')} aria-label={t('Valor nuevo')} value={draft.value} onChange={(event) => setDraft({ ...draft, value: event.target.value })} /><button className="soft-button"><Plus size={17} /> {t('Añadir')}</button></form>
  </div></main>;
}
