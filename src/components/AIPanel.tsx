import { t } from '../i18n';
import { isProjectView } from '../lib/navigate';
import { useWorkspace } from '../store/useWorkspace';
import { AIChat } from './AIChat';

export function AIPanel({ closing = false }: { closing?: boolean }) {
  const inProject = useWorkspace((state) => isProjectView(state.activeView));
  return <aside className="ai-panel" aria-label={t('IA')} data-closing={closing || undefined} inert={closing}><AIChat global={!inProject} compact /></aside>;
}
