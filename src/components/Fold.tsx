import type { ReactNode } from 'react';
import { usePresence } from '../lib/responsive';

/** Opens downwards and closes upwards, moving what is below it along. */
export function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  const { mounted, closing } = usePresence(open, 220);
  return mounted ? <div className="fold" data-closing={closing || undefined} inert={closing}><div>{children}</div></div> : null;
}
