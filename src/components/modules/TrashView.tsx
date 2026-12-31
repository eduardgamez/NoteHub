import { useMemo } from 'react';
import { Bell, Calendar, Dumbbell, FileText, Folder, ListChecks, Shapes } from 'lucide-react';
import { t } from '../../i18n';
import { format } from '../../lib/dates';
import { navigate } from '../../lib/navigate';
import { daysLeft, visibleTrash } from '../../store/trash';
import { useWorkspace } from '../../store/useWorkspace';
import type { TrashEntry } from '../../types';
import { PageHeader } from '../PageHeader';

const kinds = {
  project: [t('Proyecto'), Shapes], folder: [t('Carpeta'), Folder], note: [t('Nota'), FileText], event: [t('Evento'), Calendar],
  task: [t('Recordatorio'), Bell], routine: [t('Rutina'), ListChecks], workout: [t('Entreno'), Dumbbell],
} as const;

/** What tells apart two items with the same title. */
function detail({ kind, notes, calendarEvents, workouts }: TrashEntry) {
  const count = kind === 'project' || kind === 'folder' ? notes?.length : 0;
  const date = calendarEvents?.[0]?.start ?? workouts?.[0]?.startedAt;
  if (count) return count === 1 ? t('1 nota') : t`${count} notas`;
  return date && format(new Date(date), { day: 'numeric', month: 'short' });
}

export function TrashView() {
  const state = useWorkspace();
  const { trash, projects, folders, notes, calendarEvents, tasks, routines, workouts, restoreTrash } = state;
  const entries = useMemo(() => visibleTrash({ trash, projects, folders, notes, calendarEvents, tasks, routines, workouts }), [trash, projects, folders, notes, calendarEvents, tasks, routines, workouts]);
  return <main className="page"><div className="page-column">
    <PageHeader title={t('Papelera')} onBack={() => navigate('settings')} />
    <div className="trash-list">{entries.map((entry) => {
      const [kind, Icon] = kinds[entry.kind], days = daysLeft(entry), title = entry.title || kind;
      return <div key={entry.id}><Icon size={20} /><span><strong>{title}</strong><small>{[kind, detail(entry), days === 1 ? t('queda 1 día') : t`quedan ${days} días`].filter(Boolean).join(' · ')}</small></span>
        <button type="button" className="secondary-button" aria-label={t`Restaurar ${title}`} onClick={() => restoreTrash(entry.id)}>{t('Restaurar')}</button></div>;
    })}</div>
    {!entries.length && <p className="empty-note">{t('No hay nada en la papelera.')}</p>}
  </div></main>;
}
