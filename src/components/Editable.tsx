import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type HTMLAttributes } from 'react';
import { flushSync } from 'react-dom';
import { flushSave } from '../lib/storage';

const PAUSE = 1500, LONGEST = 10_000;

interface EditableProps extends Omit<HTMLAttributes<HTMLElement>, 'onBlur' | 'onInput'> {
  as?: 'div' | 'pre' | 'span' | 'figcaption';
  html: string;
  /** `first` is false when this same visit to the field was already saved, so undoing goes back to before it. */
  onSave: (element: HTMLElement, first: boolean) => void;
}

/** Text written in place. It is saved on leaving it, after a short pause and when the app is closed or hidden, without moving the cursor. */
export function Editable({ as = 'div', html, onSave, ...rest }: EditableProps) {
  const Tag = as as 'div';
  const [initial] = useState(html);
  const [left, setLeft] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const save = useRef(onSave);
  const timer = useRef(0), dirtySince = useRef(0), saved = useRef(false), saving = useRef(false);
  useLayoutEffect(() => { save.current = onSave; });
  // What was just typed is already on screen: writing it again would lose the cursor.
  useLayoutEffect(() => { if (!saving.current && ref.current!.innerHTML !== html) ref.current!.innerHTML = html; }, [html, left]);

  function saveNow() {
    window.clearTimeout(timer.current);
    if (!dirtySince.current || !ref.current) return;
    dirtySince.current = 0;
    saving.current = true;
    try { flushSync(() => save.current(ref.current!, !saved.current)); } finally { saving.current = false; }
    saved.current = true;
  }
  const leave = useRef(saveNow);
  useLayoutEffect(() => { leave.current = saveNow; });
  useEffect(() => {
    const hide = (event: Event) => { if ((event.type === 'pagehide' || document.hidden) && dirtySince.current) { leave.current(); flushSave(); } };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', hide);
    return () => { window.clearTimeout(timer.current); document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', hide); };
  }, []);

  return <Tag {...rest} ref={ref} contentEditable suppressContentEditableWarning dangerouslySetInnerHTML={{ __html: initial }}
    onInput={() => {
      dirtySince.current ||= Date.now();
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => leave.current(), Math.max(0, Math.min(PAUSE, dirtySince.current + LONGEST - Date.now())));
    }}
    onBlur={(event: FocusEvent<HTMLElement>) => {
      window.clearTimeout(timer.current);
      if (dirtySince.current || !saved.current) save.current(event.currentTarget, !saved.current);
      dirtySince.current = 0; saved.current = false;
      setLeft((count) => count + 1);
    }} />;
}
