import { useGymOn } from '../gym/section';
import { t } from '../i18n';
import { useDeferredValue, useMemo, useState } from 'react';
import { FileText, Search, X } from 'lucide-react';
import { searchNotes, type NoteMatch } from '../lib/noteSearch';
import { navigate, tabBehind } from '../lib/navigate';
import { movePage } from '../lib/pageMotion';
import { useNarrow } from '../lib/responsive';
import { useWorkspace } from '../store/useWorkspace';
import { PageHeader } from './PageHeader';

export function SearchView() {
  const notes = useWorkspace((state) => state.notes);
  const projects = useWorkspace((state) => state.projects);
  const setActiveNote = useWorkspace((state) => state.setActiveNote);
  const narrow = useNarrow();
  const gymOn = useGymOn();
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const results = useMemo(() => searchNotes(Object.values(notes).filter((note) => gymOn || note.projectId !== 'gym'), deferredQuery).slice(0, 20), [notes, deferredQuery, gymOn]);

  function openResult({ note, titleMatch, blocks }: NoteMatch) {
    movePage('push', () => setActiveNote(note.id));
    if (titleMatch || !blocks.length) return;
    // The document needs a moment to appear before its matching block can be shown.
    const show = (attempt: number) => {
      const element = document.querySelector(`.document-page [data-block-id="${CSS.escape(blocks[0].block.id)}"]`);
      if (element) element.scrollIntoView({ block: 'center' });
      else if (attempt < 20) window.setTimeout(() => show(attempt + 1), 50);
    };
    window.setTimeout(() => show(0), 50);
  }

  return <main className="page search-view"><div className="page-column">
    <PageHeader title={t('Buscar')} onBack={narrow ? () => navigate(tabBehind()) : undefined} />
    <label className="search-field"><Search size={19} /><input type="search" autoFocus aria-label={t('Buscar en las notas')} placeholder={t('Buscar en las notas')} value={query} onChange={(event) => setQuery(event.target.value)} />{query && <button type="button" aria-label={t('Borrar búsqueda')} onClick={() => setQuery('')}><X size={17} /></button>}</label>
    <div className="search-results">{query.trim() && (results.length ? results.map((result) => <button type="button" key={result.note.id} onClick={() => openResult(result)}><FileText size={19} /><span><strong>{result.note.title}</strong><small>{result.blocks[0]?.snippet ?? projects.find((project) => project.id === result.note.projectId)?.title}</small></span></button>) : <p className="empty-note">{t('No hay notas con ese texto.')}</p>)}</div>
  </div></main>;
}
