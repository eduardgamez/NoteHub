import { useEffect, useRef } from 'react';
import { keepAboveKeyboard } from '../native/keyboard';

/** Keeps a sheet and its fields above the on-screen keyboard. */
export function useSheetKeyboard() {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => keepAboveKeyboard(body.current!, body.current!.closest<HTMLElement>('.modal-backdrop')!), []);
  return body;
}
