import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../../i18n';
import { SheetExit } from '../../lib/pageMotion';
import { watchSheetDrag } from '../../lib/sheetDrag';

/** On phones a workout is a panel over the gym, like the AI's: it comes up from the bottom and is dragged down to leave it. */
export function WorkoutSheet({ page, children }: { page: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  const [frame] = useState(() => document.querySelector('.app-frame') ?? document.body);
  const panel = useRef<HTMLElement>(null);
  // The same as its arrow, which minimizes a workout in progress and asks before losing changes in a finished one.
  useEffect(() => watchSheetDrag(panel.current!, '.gym-session-bar, .gym-detail-head', () => panel.current?.querySelector<HTMLElement>('.gym-session-bar > .round-button')?.click()), []);
  return createPortal(<div className="workout-layer"><SheetExit />
    <section ref={panel} className="workout-sheet" role="dialog" aria-label={t('Entrenamiento')}><div className="workout-body"><div ref={page} className="page gym-app gym-session">{children}</div></div></section>
  </div>, frame);
}
