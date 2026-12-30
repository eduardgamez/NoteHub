import { useEffect, useRef } from 'react';
import { t } from '../i18n';
import { isProjectView } from '../lib/navigate';
import { useNarrow } from '../lib/responsive';
import { keepAboveKeyboard, keepAboveWebKeyboard } from '../native/keyboard';
import { useWorkspace } from '../store/useWorkspace';
import { AIChat } from './AIChat';

export function AIPanel({ closing = false }: { closing?: boolean }) {
  const inProject = useWorkspace((state) => isProjectView(state.activeView));
  const narrow = useNarrow();
  const panel = useRef<HTMLElement>(null);
  // On phones the sheet stays where it is and the conversation gives up the space the keyboard needs.
  useEffect(() => {
    if (!narrow || !panel.current) return;
    const native = keepAboveKeyboard(panel.current.querySelector<HTMLElement>('.ai-thread')!, panel.current), web = keepAboveWebKeyboard(panel.current);
    return () => { native(); web(); };
  }, [narrow]);
  return <aside ref={panel} className="ai-panel" aria-label={t('IA')} data-closing={closing || undefined} inert={closing}><AIChat global={!inProject} compact /></aside>;
}
