import { BrandMark } from './BrandMark';
import { t } from '../i18n';
import type { ReactNode } from 'react';
import { ChevronLeft, Plus, Settings } from 'lucide-react';
import { goHome, navigate } from '../lib/navigate';
import { movePage } from '../lib/pageMotion';
import { useNarrow } from '../lib/responsive';

export function PageHeader({ title, onBack, backLabel = t('Volver'), children }: { title: ReactNode; onBack?: () => void; backLabel?: string; children?: ReactNode }) {
  return <header className="page-header">
    {onBack && <button type="button" className="round-button page-back" aria-label={backLabel} onClick={() => movePage('pop', onBack)}><ChevronLeft size={24} /></button>}
    <h1>{title}</h1>
    {children && <div className="page-actions">{children}</div>}
  </header>;
}

/** The same header for Calendar, Projects and Gym, so that nothing jumps from one tab to the next. */
export function TabHeader({ title, subtitle, addLabel, onAdd, children }: { title: string; subtitle: string; addLabel?: string; onAdd?: () => void; children?: ReactNode }) {
  const narrow = useNarrow();
  return <header className="page-header tab-header">
    {narrow && <button type="button" className="brand-button" aria-label={t('Ir a hoy')} onClick={goHome}><BrandMark /></button>}
    <div className="tab-title"><h1>{title}</h1><p>{subtitle}</p></div>
    <div className="page-actions">
      {children}
      {narrow && <button type="button" className="round-button" aria-label={t('Ajustes')} onClick={() => movePage('push', () => navigate('settings'))}><Settings size={21} /></button>}
      {onAdd && <button type="button" className="round-button primary" aria-label={addLabel} title={addLabel} onClick={onAdd}><Plus size={22} /></button>}
    </div>
  </header>;
}
