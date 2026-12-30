import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Laptop, Moon, Search, Settings, Sun, X } from 'lucide-react';
import { aiOpensByDefault, useWorkspace } from '../store/useWorkspace';
import { searchNotes, type NoteMatch } from '../lib/noteSearch';
import { useTheme } from '../hooks/useTheme';

export function AppHeader() {
  const notes = useWorkspace((state) => state.notes);
  const setActiveNote = useWorkspace((state) => state.setActiveNote);
  const setActiveView = useWorkspace((state) => state.setActiveView);
  const setAiOpen = useWorkspace((state) => state.setAiOpen);
  const { theme, followsSystem, chooseTheme, useSystemTheme: restoreSystemTheme } = useTheme();
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const deferredQuery = useDeferredValue(query);
  const results = useMemo(() => searchNotes(Object.values(notes), deferredQuery).slice(0, 8), [notes, deferredQuery]);

  function openResult({ note, titleMatch, blocks }: NoteMatch) {
    setActiveNote(note.id); setAiOpen(aiOpensByDefault()); setQuery(''); setSearchOpen(false);
    if (titleMatch || !blocks.length) return;
    // The document needs a moment to appear before its matching block can be shown.
    const show = (attempt: number) => {
      const element = document.querySelector(`.document-page [data-block-id="${CSS.escape(blocks[0].block.id)}"]`);
      if (element) element.scrollIntoView({ block: 'center' });
      else if (attempt < 20) window.setTimeout(() => show(attempt + 1), 50);
    };
    window.setTimeout(() => show(0), 50);
  }

  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && !searchRef.current?.contains(event.target)) setSearchOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);

  function cycleTheme() {
    if (followsSystem) chooseTheme('light');
    else if (theme === 'light') chooseTheme('dark');
    else restoreSystemTheme();
  }

  return <header className="app-header">
    <button className="header-brand" onClick={() => { setActiveView('calendar'); setAiOpen(false); }} aria-label="NoteHub home"><span className="brand-mark">N</span><strong>NoteHub</strong></button>
    <div ref={searchRef} className="header-search"><Search size={17} /><input type="search" aria-label="Search in notes" placeholder="Search in notes…" value={query} onFocus={() => setSearchOpen(true)} onChange={(event) => { setQuery(event.target.value); setSearchOpen(true); }} />{query && <button aria-label="Clear search" onClick={() => setQuery('')}><X size={14} /></button>}
      {searchOpen && query.trim() && <div className="header-search-results">{results.length ? results.map((result) => <button key={result.note.id} onClick={() => openResult(result)}><span>{result.note.emoji}</span><span className="header-search-result"><span>{result.note.title}</span>{result.blocks[0] && <small>{result.blocks[0].snippet}</small>}</span></button>) : <p>No notes found</p>}</div>}
    </div>
    <div className="header-actions">
      <button onClick={() => setActiveView('settings')} aria-label="Settings" title="Settings"><Settings size={20} /></button>
      <button onClick={() => setActiveView('profile')} aria-label="Perfil personal" title="Perfil personal"><FileText size={20} /></button>
      <button onClick={cycleTheme} aria-label="Change theme" title={followsSystem ? 'System theme' : `${theme} theme`}>{followsSystem ? <Laptop size={20} /> : theme === 'light' ? <Sun size={20} /> : <Moon size={20} />}</button>
    </div>
  </header>;
}
