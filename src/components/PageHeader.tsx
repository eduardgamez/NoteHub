import { t } from '../i18n';
import type { ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';

export function PageHeader({ title, onBack, backLabel = t('Volver'), children }: { title: ReactNode; onBack?: () => void; backLabel?: string; children?: ReactNode }) {
  return <header className="page-header">
    {onBack && <button type="button" className="round-button page-back" aria-label={backLabel} onClick={onBack}><ChevronLeft size={24} /></button>}
    <h1>{title}</h1>
    {children && <div className="page-actions">{children}</div>}
  </header>;
}
