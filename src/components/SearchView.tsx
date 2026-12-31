import { useGymOn } from '../gym/section';
import { t } from '../i18n';
import { useDeferredValue, useMemo, useState } from 'react';
import { Bell, CalendarDays, Dumbbell, FileText, Search, X } from 'lucide-react';
import { allExercises, gymLabel } from '../gym/catalog';
import { useGymDraft } from '../gym/draft';
import { capital, format, time } from '../lib/dates';
import type { NoteMatch } from '../lib/noteSearch';
import { isAllDayReminder, reminderDate } from '../lib/reminderTime';
import { searchWorkspace, type SearchResult } from '../lib/workspaceSearch';
import { askedExercise, navigate, tabBehind } from '../lib/navigate';
import { movePage } from '../lib/pageMotion';
import { useNarrow } from '../lib/responsive';
import { useNotificationNavigation } from '../native/navigation';
import { useWorkspace } from '../store/useWorkspace';
import type { ChatSession } from '../types';
import { AIMark } from './AIMark';
import { PageHeader } from './PageHeader';

const icons = { note: <FileText size={19} />, event: <CalendarDays size={19} />, task: <Bell size={19} />, exercise: <Dumbbell size={19} />, chat: <AIMark size={19} /> };
function dateText(value: string | undefined, allDay = false) {
  const date = value ? reminderDate(value) : undefined;
  if (!date || Number.isNaN(date.getTime())) return t('Sin fecha');
  const day = capital(format(date, { weekday: 'short', day: 'numeric', month: 'short', ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }));
  return allDay ? day : `${day} · ${time(date)}`;
}
const projectOf = (session: ChatSession) => session.scope.startsWith('project:') ? session.scope.slice(8) : undefined;

export function SearchView() {
  const notes = useWorkspace((state) => state.notes);
  const projects = useWorkspace((state) => state.projects);
  const events = useWorkspace((state) => state.calendarEvents);
  const tasks = useWorkspace((state) => state.tasks);
  const savedExercises = useWorkspace((state) => state.exercises);
  const chatSessions = useWorkspace((state) => state.chatSessions);
  const messages = useWorkspace((state) => state.chatThreads);
  const narrow = useNarrow();
  const gymOn = useGymOn();
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const source = useMemo(() => ({
    notes: Object.values(notes).filter((note) => gymOn || note.projectId !== 'gym'), events, tasks, messages,
    exercises: gymOn ? allExercises(savedExercises) : [],
    // The gym shows the general chats, so one of its own could not be opened.
    chats: Object.values(chatSessions).filter((session) => { const id = projectOf(session); return !id || id !== 'gym' && projects.some((project) => project.id === id); }),
  }), [notes, events, tasks, messages, savedExercises, chatSessions, projects, gymOn]);
  const results = useMemo(() => searchWorkspace(source, deferredQuery), [source, deferredQuery]);

  function openNote({ note, titleMatch, blocks }: NoteMatch) {
    movePage('push', () => useWorkspace.getState().setActiveNote(note.id));
    if (titleMatch || !blocks.length) return;
    // The document needs a moment to appear before its matching block can be shown.
    const show = (attempt: number) => {
      const element = document.querySelector(`.document-page [data-block-id="${CSS.escape(blocks[0].block.id)}"]`);
      if (element) element.scrollIntoView({ block: 'center' });
      else if (attempt < 20) window.setTimeout(() => show(attempt + 1), 50);
    };
    window.setTimeout(() => show(0), 50);
  }

  function openChat(session: ChatSession) {
    const projectId = projectOf(session), state = useWorkspace.getState();
    if (projectId) state.openProject(projectId);
    state.selectChatSession(session.scope, session.id);
    state.setAiOpen(true);
  }

  function openResult(result: SearchResult) {
    if (result.kind === 'note') openNote(result.match);
    else if (result.kind === 'chat') openChat(result.session);
    else if (result.kind === 'exercise') {
      askedExercise.id = result.id;
      // A workout in progress waits behind its bar instead of covering the exercise.
      useGymDraft.getState().setExpanded(false);
      navigate('gym');
    } else { navigate('calendar'); useNotificationNavigation.setState({ request: { id: crypto.randomUUID(), targetId: `${result.kind}:${result.id}` } }); }
  }

  const titleOf = (result: SearchResult) => result.kind === 'note' ? result.match.note.title : result.kind === 'event' ? result.event.title : result.kind === 'task' ? result.task.title : result.kind === 'exercise' ? result.exercise.name : result.session.title === 'New chat' ? t('Chat nuevo') : result.session.title;
  const projectTitle = (id?: string) => projects.find((project) => project.id === id)?.title;
  function detailOf(result: SearchResult) {
    if (result.kind === 'note') return result.snippet ?? projectTitle(result.match.note.projectId);
    if (result.kind === 'exercise') return gymLabel(result.exercise.category);
    if (result.kind === 'chat') return result.snippet ?? projectTitle(projectOf(result.session)) ?? t('Chat');
    const date = result.kind === 'event' ? dateText(result.event.start) : dateText(result.task.due, isAllDayReminder(result.task));
    return result.snippet ? `${date} · ${result.snippet}` : date;
  }

  return <main className="page search-view"><div className="page-column">
    <PageHeader title={t('Buscar')} onBack={narrow ? () => navigate(tabBehind()) : undefined} />
    <label className="search-field"><Search size={19} /><input type="search" autoFocus aria-label={t('Buscar en todo')} placeholder={t('Buscar en todo')} value={query} onChange={(event) => setQuery(event.target.value)} />{query && <button type="button" aria-label={t('Borrar búsqueda')} onClick={() => setQuery('')}><X size={17} /></button>}</label>
    <div className="search-results">{query.trim() && (results.length ? results.map((result) => <button type="button" key={`${result.kind}:${result.id}`} data-kind={result.kind} onClick={() => openResult(result)}>{icons[result.kind]}<span><strong>{titleOf(result)}</strong><small>{detailOf(result)}</small></span></button>) : <p className="empty-note">{t('No hay nada con ese texto.')}</p>)}</div>
  </div></main>;
}
