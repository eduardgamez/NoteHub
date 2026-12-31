import { BrandMark } from './BrandMark';
import { t } from '../i18n';
import { useEffect, useState } from 'react';
import { Brain, Calendar, Dumbbell, Folder, Search, Settings } from 'lucide-react';
import { AIMark } from './AIMark';
import { useGymDraft } from '../gym/draft';
import { useGymOn } from '../gym/section';
import { clock } from '../gym/format';
import { isProjectView, navigate, tabBehind } from '../lib/navigate';
import { movePage } from '../lib/pageMotion';
import { useWorkspace } from '../store/useWorkspace';
import type { AppView } from '../types';
import { SlidingSet } from './SlidingSet';

const tabs = [['calendar', t('Calendario'), Calendar], ['projects', t('Proyectos'), Folder], ['gym', t('Gimnasio'), Dumbbell]] as const;
const tools = [['search', t('Buscar'), Search], ['profile', t('Memoria'), Brain], ['settings', t('Ajustes'), Settings]] as const;
const useTabs = () => { const gymOn = useGymOn(); return gymOn ? tabs : tabs.filter(([id]) => id !== 'gym'); };
const current = (view: AppView): AppView => isProjectView(view) ? 'projects' : view;

export function WorkoutClock() {
  const startedAt = useGymDraft((state) => state.workout?.startedAt);
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  return startedAt ? <>{clock(Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000)))}</> : null;
}

/** Side rail for iPad and computers. */
export function AppRail() {
  const view = useWorkspace((state) => state.activeView);
  const projects = useWorkspace((state) => state.projects);
  const activeProjectId = useWorkspace((state) => state.activeProjectId);
  const openProject = useWorkspace((state) => state.openProject);
  const training = useGymDraft((state) => Boolean(state.workout));
  const shownTabs = useTabs();
  const active = current(view);
  return <nav className={`app-rail ${isProjectView(view) ? 'slim' : ''}`} aria-label={t('Principal')}>
    <div className="app-rail-brand"><BrandMark /><strong>NoteHub</strong></div>
    {shownTabs.map(([id, label, Icon]) => <div className="app-rail-group" key={id}>
      <button title={label} aria-label={label} className={active === id ? 'active' : ''} aria-current={active === id ? 'page' : undefined} onClick={() => navigate(id)}><Icon size={21} /><span>{label}</span>{id === 'gym' && training && <em><WorkoutClock /></em>}</button>
      {id === 'projects' && <div className="app-rail-projects">{projects.filter((project) => project.id !== 'gym').map((project) => <button key={project.id} className={isProjectView(view) && activeProjectId === project.id ? 'active' : ''} aria-label={t`Abrir ${project.title}`} onClick={() => openProject(project.id)}>{project.title}</button>)}</div>}
    </div>)}
    <span className="app-rail-space" />
    {tools.map(([id, label, Icon]) => <button key={id} title={label} aria-label={label} className={active === id ? 'active' : ''} aria-current={active === id ? 'page' : undefined} onClick={() => navigate(id)}><Icon size={21} /><span>{label}</span></button>)}
  </nav>;
}

/** Bottom tabs for phones, with the AI next to them and the running workout above. */
export function AppDock() {
  const view = useWorkspace((state) => state.activeView);
  const setAiOpen = useWorkspace((state) => state.setAiOpen);
  const { workout: draft, expanded, reviewing, setExpanded } = useGymDraft();
  const shownTabs = useTabs();
  const workout = useGymOn() ? draft : null;
  // Settings and search belong to no tab: the highlight stays on the one they were opened from.
  const section = current(view), active = shownTabs.some(([id]) => id === section) ? section : tabBehind();
  if (view === 'note' || view === 'context' || view === 'search' || view === 'gym' && (workout && expanded || reviewing)) return null;
  return <div className="app-dock">
    {workout && <button className="app-dock-workout" onClick={() => movePage('up', () => { setExpanded(true); navigate('gym'); })}><Dumbbell size={18} /><span>{workout.title}</span><strong><WorkoutClock /></strong></button>}
    <div>
      <SlidingSet as="nav" className="app-tabs" aria-label={t('Principal')}>{shownTabs.map(([id, label, Icon]) => <button key={id} className={active === id ? 'active' : ''} aria-current={active === id ? 'page' : undefined} onClick={() => navigate(id)}><Icon size={22} /><span>{label}</span></button>)}</SlidingSet>
      <button className="app-dock-ai ai-panel-opener" aria-label={t('Abrir la IA')} onClick={() => setAiOpen(true)}><AIMark size={21} /></button>
    </div>
  </div>;
}
