import { BrandMark } from './components/BrandMark';
import { t } from './i18n';
import { useEffect, useState } from 'react';
import { ArrowLeft, Files } from 'lucide-react';
import { AIMark } from './components/AIMark';
import { AIPanel } from './components/AIPanel';
import { AppDock, AppRail } from './components/AppNav';
import { CanvasWorkspace } from './components/CanvasWorkspace';
import { PanelResizer, savedPanelWidths } from './components/PanelResizer';
import { ProjectsView } from './components/ProjectsView';
import { PWAStatus } from './components/PWAStatus';
import { SearchView } from './components/SearchView';
import { Sidebar } from './components/Sidebar';
import { CalendarView } from './components/modules/CalendarView';
import { GymView } from './components/modules/GymView';
import { ProfileView } from './components/modules/ProfileView';
import { SettingsView } from './components/modules/SettingsView';
import { TrashView } from './components/modules/TrashView';
import { useGymDraft } from './gym/draft';
import { useGymOn, useGymSwitch } from './gym/section';
import { useRestSound } from './gym/restSound';
import { watchChatLifecycle } from './lib/chatLifecycle';
import { watchEdgeBack } from './lib/edgeBack';
import { isProjectView, navigate } from './lib/navigate';
import { watchOutsideTapBlur } from './lib/outsideTapBlur';
import { watchPanelDismiss } from './lib/panelDismiss';
import { watchKeyboardDrag } from './lib/keyboardDrag';
import { useNarrow, usePresence } from './lib/responsive';
import { usePageSwipe, type TabView } from './lib/pageSwipe';
import { NativeRuntime } from './native/NativeRuntime';
import { useWorkspace, workspaceDataFrom } from './store/useWorkspace';
import { syncEngine } from './sync/syncEngine';
import type { AppView } from './types';

/** Back to the project's folders. What was being written is saved as its field loses the focus, which also lowers the keyboard. */
function backToProject() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  navigate('project');
}

const TABS: readonly TabView[] = ['calendar', 'projects', 'gym'], TABS_WITHOUT_GYM = TABS.slice(0, 2);
const pageOf = (view: AppView) => view === 'calendar' ? <CalendarView /> : view === 'projects' ? <ProjectsView /> : view === 'gym' ? <GymView />
  : view === 'profile' ? <ProfileView /> : view === 'settings' ? <SettingsView /> : view === 'trash' ? <TrashView /> : view === 'search' ? <SearchView /> : null;

export function App() {
  const hydrate = useWorkspace((state) => state.hydrate);
  const hydrated = useWorkspace((state) => state.hydrated);
  const cloudUnavailable = useWorkspace((state) => state.cloudUnavailable);
  const applyRemote = useWorkspace((state) => state.applyRemote);
  const aiOpen = useWorkspace((state) => state.aiOpen);
  const setAiOpen = useWorkspace((state) => state.setAiOpen);
  const sidebarOpen = useWorkspace((state) => state.sidebarOpen);
  const setSidebarOpen = useWorkspace((state) => state.setSidebarOpen);
  const activeView = useWorkspace((state) => state.activeView);
  const activeProjectId = useWorkspace((state) => state.activeProjectId);
  const notes = useWorkspace((state) => state.notes);
  const activeNoteId = useWorkspace((state) => state.activeNoteId);
  const gymOn = useGymOn();
  const training = useGymDraft((state) => Boolean(state.workout && state.expanded)) && gymOn;
  useGymSwitch();
  useRestSound();
  const narrow = useNarrow();

  useEffect(() => { void hydrate(); }, [hydrate]);
  useEffect(() => { if (hydrated && useWorkspace.getState().activeView === 'calendar' && window.innerWidth >= 1000) useWorkspace.getState().setAiOpen(true); }, [hydrated]);
  useEffect(() => watchOutsideTapBlur(), []);
  useEffect(() => watchKeyboardDrag(), []);
  useEffect(() => watchPanelDismiss((panel) => { const state = useWorkspace.getState(); if (panel === 'sidebar') state.setSidebarOpen(false); else state.setAiOpen(false); }), []);
  useEffect(() => watchEdgeBack(() => { const state = useWorkspace.getState(); return state.activeView === 'note' && state.tool === 'select'; }, backToProject), []);
  useEffect(() => watchChatLifecycle(() => useWorkspace.setState({ activeChatIds: {}, aiTextSelection: null })), []);
  useEffect(() => hydrated ? syncEngine.subscribe(applyRemote, () => workspaceDataFrom(useWorkspace.getState()), (cursor) => useWorkspace.getState().finishSyncRecovery(cursor), () => useWorkspace.getState().finishSyncCheck()) : undefined, [applyRemote, hydrated]);

  useEffect(() => {
    const fitPanels = () => {
      const state = useWorkspace.getState();
      if (window.innerWidth <= 820 && state.aiOpen && state.sidebarOpen) state.setSidebarOpen(false);
    };
    fitPanels();
    window.addEventListener('resize', fitPanels);
    return () => window.removeEventListener('resize', fitPanels);
  }, [aiOpen, sidebarOpen]);

  const beside = usePageSwipe(narrow, gymOn ? TABS : TABS_WITHOUT_GYM);
  const projectView = isProjectView(activeView);
  // On phones the project itself is a page with its folders. It stays under the open document, so going back finds it as it was.
  const projectStack = narrow && projectView;
  const projectPage = narrow && activeView === 'project';
  const sidebar = usePresence(projectView && !narrow && sidebarOpen);
  const noteLayer = usePresence(narrow && activeView === 'note', 220);
  // The document slides in only over its project, not when it opens from the search or another section.
  const [shownView, setShownView] = useState(activeView);
  const [slidesIn, setSlidesIn] = useState(false);
  if (shownView !== activeView) { setShownView(activeView); setSlidesIn(shownView === 'project'); }
  const ai = usePresence(aiOpen);

  if (!hydrated) return <div className="loading-screen"><BrandMark /><span role="status">{cloudUnavailable ? t('No se han podido descargar tus notas. Comprueba la conexión; NoteHub seguirá intentándolo.') : t('Abriendo…')}</span></div>;

  const hasActiveDocument = notes[activeNoteId]?.projectId === activeProjectId;
  const aiOpener = <button type="button" className={`ai-panel-toggle ai-panel-opener ${projectView ? '' : 'low'}`} onClick={() => setAiOpen(true)} aria-label={t('Abrir la IA')} title={t('Abrir la IA')}><AIMark size={19} /></button>;
  const showSidebar = sidebar.mounted && projectView && !narrow;
  return <div className={`app-frame ${narrow ? 'narrow' : 'wide'} view-${activeView} ${training ? 'training' : ''}`}>
    {!narrow && <AppRail />}
    <div className={`project-layout ${sidebarOpen ? '' : 'sidebar-collapsed'} ${aiOpen ? '' : 'ai-collapsed'}`} style={savedPanelWidths()}>
      {showSidebar && <Sidebar closing={sidebar.closing} />}
      {showSidebar && !sidebar.closing && <PanelResizer panel="sidebar" />}
      <section className="project-workspace" key={projectView ? 'project' : activeView} data-view={activeView}>
        {activeView === 'gym' && !gymOn ? null : pageOf(activeView)}
        {projectStack && <Sidebar key={activeProjectId} page behind={!projectPage} />}
        {projectView && (!projectPage || noteLayer.closing) && <div className="project-layer" data-enters={slidesIn || undefined} data-closing={projectPage || undefined} inert={projectPage}>
          {hasActiveDocument ? <CanvasWorkspace /> : <div className="project-empty"><h1>{t('Proyecto vacío')}</h1><p>{t('Crea la primera nota con el botón de documento.')}</p></div>}
          {narrow && <button type="button" className="project-sidebar-toggle" onClick={backToProject} aria-label={t('Volver al proyecto')} title={t('Volver al proyecto')}><ArrowLeft size={22} /></button>}
          {!narrow && !sidebarOpen && <button type="button" className="project-sidebar-toggle" onClick={() => setSidebarOpen(true)} aria-label={t('Abrir documentos')} title={t('Abrir documentos')}><Files size={20} /></button>}
          {!aiOpen && aiOpener}
        </div>}
        {!aiOpen && !narrow && !projectView && aiOpener}
      </section>
      {/* The same key as when it is the open one, so the page the finger brings in is not drawn again on arrival. */}
      {beside && beside !== activeView && <section className="project-workspace" key={beside} data-view={beside} data-beside inert>{pageOf(beside)}{beside === 'project' && <Sidebar key={activeProjectId} page />}</section>}
      {narrow && ai.mounted && <div className="panel-shade" data-closing={!aiOpen || undefined} />}
      {ai.mounted && <AIPanel closing={ai.closing} />}
      {aiOpen && <PanelResizer panel="ai" />}
    </div>
    {narrow && <AppDock />}
    <NativeRuntime /><PWAStatus />
  </div>;
}
