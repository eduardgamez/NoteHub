import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Copy, Pencil, TextSelect, Trash2 } from 'lucide-react';
import { t } from '../i18n';
import type { ChatMessageRecord } from '../types';

const HOLD_MS = 420, WIDTH = 220, ROW = 42;

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const field = document.createElement('textarea');
    field.value = text; field.style.position = 'fixed'; field.style.opacity = '0';
    document.body.append(field); field.select(); document.execCommand('copy'); field.remove();
  }
}

interface Options { messages: ChatMessageRecord[]; busy: boolean; onEdit: (message: ChatMessageRecord) => void; onRemove: (message: ChatMessageRecord) => void }

/** Holding a chat message with the finger, or the right mouse button, opens its menu. The messages carry data-message. */
export function useChatMessageMenu({ messages, busy, onEdit, onRemove }: Options) {
  const [menu, setMenu] = useState<{ id: string; element: HTMLElement; touch: boolean; x: number; y: number } | null>(null);
  // By finger the text can only be selected after asking for it: otherwise iOS would select it instead of opening the menu.
  const [selecting, setSelecting] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null), swallowClick = useRef(false), armed = useRef(false);
  useEffect(() => () => stop.current?.(), []);
  useEffect(() => {
    if (!menu) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenu(null); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [menu]);
  useEffect(() => {
    if (!selecting) return;
    const body = document.querySelector(`[data-message="${CSS.escape(selecting)}"] .message-body`);
    if (body) window.getSelection()?.selectAllChildren(body);
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !body?.contains(event.target)) { window.getSelection()?.removeAllRanges(); setSelecting(null); } };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [selecting]);

  const find = (target: EventTarget) => {
    const element = (target as Element).closest('.message-body')?.closest<HTMLElement>('[data-message]');
    const message = messages.find((item) => item.id === element?.dataset.message);
    return element && message && message.id !== selecting ? { element, message } : null;
  };
  const show = (found: NonNullable<ReturnType<typeof find>>, x: number, y: number, touch: boolean) => {
    const height = 12 + ROW * (2 + Number(touch) + Number(found.message.role === 'user'));
    armed.current = false;
    setMenu({ id: found.message.id, element: found.element, touch, x: Math.max(12, Math.min(x, window.innerWidth - WIDTH - 12)), y: Math.max(12, y + height + 12 > window.innerHeight ? y - height - 40 : y) });
  };

  const onPointerDown = (down: ReactPointerEvent<HTMLElement>) => {
    swallowClick.current = false;
    stop.current?.();
    const found = down.pointerType === 'mouse' || down.isPrimary === false ? null : find(down.target);
    if (!found) return;
    const timer = window.setTimeout(() => { swallowClick.current = true; show(found, down.clientX - 20, down.clientY + 20, true); }, HOLD_MS);
    const moved = (event: PointerEvent) => { if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > 8) end(); };
    const end = () => {
      window.clearTimeout(timer); stop.current = null;
      window.removeEventListener('pointermove', moved); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
    };
    window.addEventListener('pointermove', moved); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
    stop.current = end;
  };
  const onContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    const found = find(event.target);
    if (!found) return;
    const touch = (event.nativeEvent as globalThis.PointerEvent).pointerType === 'touch';
    // The browser's own menu is the useful one for links and selected text.
    if (!touch && ((event.target as Element).closest('a') || window.getSelection()?.isCollapsed === false)) return;
    event.preventDefault();
    if (!touch) show(found, event.clientX, event.clientY, false);
  };
  // Lifting the finger that opened the menu does not press the link under it.
  const onClickCapture = (event: ReactMouseEvent<HTMLElement>) => {
    if (swallowClick.current) { swallowClick.current = false; event.stopPropagation(); event.preventDefault(); }
  };

  const message = messages.find((item) => item.id === menu?.id);
  const choose = (action: () => void) => () => { setMenu(null); action(); };
  const layer = menu && message && createPortal(<>
    <div className="calendar-menu-backdrop" onPointerDown={() => { armed.current = true; }} onClick={() => { if (armed.current) setMenu(null); }} onContextMenu={(event) => event.preventDefault()} />
    <div className="project-context-menu chat-message-menu" role="menu" aria-label={t('Opciones del mensaje')} style={{ left: menu.x, top: menu.y, width: WIDTH }}>
      <button type="button" role="menuitem" onClick={choose(() => void copyText(message.role === 'user' ? message.content : menu.element.querySelector<HTMLElement>('.message-markdown')?.innerText ?? message.content))}><Copy size={16} />{t('Copiar')}</button>
      {menu.touch && <button type="button" role="menuitem" onClick={choose(() => setSelecting(message.id))}><TextSelect size={16} />{t('Seleccionar texto')}</button>}
      {message.role === 'user' && <button type="button" role="menuitem" disabled={busy} onClick={choose(() => onEdit(message))}><Pencil size={16} />{t('Editar mensaje')}</button>}
      <button type="button" role="menuitem" className="danger" disabled={busy} onClick={choose(() => onRemove(message))}><Trash2 size={16} />{t('Borrar mensaje')}</button>
    </div>
  </>, document.body);
  return { handlers: { onPointerDown, onContextMenu, onClickCapture }, layer, selecting };
}
