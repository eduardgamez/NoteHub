import { useCallback, useEffect, useLayoutEffect, useRef, type HTMLAttributes, type PointerEvent as ReactPointerEvent } from 'react';

interface Props extends HTMLAttributes<HTMLElement> {
  as?: 'div' | 'nav';
  /** Part of each button that the highlight covers, when it is not the whole button. */
  mark?: string;
}

const DRAG_START = 6;
/** A little longer than the transition in app.css. */
const GLIDE = 400;
const buttonsIn = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>('button')];
const light = (root: HTMLElement, on: HTMLButtonElement | undefined) => buttonsIn(root).forEach((button) => button.toggleAttribute('data-on', button === on));

/**
 * A row of buttons with one highlight that glides to the chosen one and can be dragged with the finger.
 * The chosen button carries the class `active`; the highlighted one, also halfway through a drag, `data-on`.
 */
export function SlidingSet({ as: Tag = 'div', mark, className = '', children, ...rest }: Props) {
  const root = useRef<HTMLElement | null>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);
  const press = useRef<{ id: number; x: number; y: number; dragging: boolean } | null>(null);
  const swallowClick = useRef(false);
  const settling = useRef(0);
  const frame = useRef(0);
  const glidingUntil = useRef(0);

  const area = useCallback((button: HTMLButtonElement) => {
    const part = mark ? button.querySelector<HTMLElement>(mark) : null;
    return { left: button.offsetLeft + (part?.offsetLeft ?? 0), top: button.offsetTop + (part?.offsetTop ?? 0), width: (part ?? button).offsetWidth, height: (part ?? button).offsetHeight };
  }, [mark]);
  const place = useCallback((button: HTMLButtonElement | undefined, glide: boolean) => {
    const node = thumb.current;
    if (!node || !root.current) return;
    light(root.current, button);
    node.style.opacity = button ? '1' : '0';
    if (!button) { placed.current = false; return; }
    const { left, top, width, height } = area(button);
    const jump = !glide || !placed.current;
    node.style.transition = jump ? 'none' : '';
    Object.assign(node.style, { width: `${width}px`, height: `${height}px`, transform: `translate(${left}px, ${top}px)` });
    if (jump) { void node.offsetWidth; node.style.transition = ''; }
    placed.current = width > 0;
  }, [area]);
  const settle = useCallback((glide: boolean) => { if (!press.current?.dragging && root.current) place(buttonsIn(root.current).find((button) => button.classList.contains('active')), glide); }, [place]);
  /** Glides once the page has painted. Opening a heavy view would otherwise use up the time of the movement, and the highlight would seem to jump. */
  const glideAfterPaint = useCallback((target?: HTMLButtonElement) => {
    window.cancelAnimationFrame(frame.current);
    glidingUntil.current = performance.now() + GLIDE;
    frame.current = window.requestAnimationFrame(() => { frame.current = window.requestAnimationFrame(() => {
      glidingUntil.current = performance.now() + GLIDE;
      if (target?.isConnected && !press.current?.dragging) place(target, true); else settle(true);
    }); });
  }, [place, settle]);

  useLayoutEffect(() => {
    if (!placed.current) settle(false);
    else if (!root.current!.querySelector('.active[data-on]') && !press.current?.dragging) glideAfterPaint();
  });
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    let width = root.current!.offsetWidth;
    const observer = new ResizeObserver(() => { const next = root.current?.offsetWidth ?? 0; if (next !== width) { width = next; if (performance.now() < glidingUntil.current) glideAfterPaint(); else settle(false); } });
    observer.observe(root.current!);
    return () => { observer.disconnect(); window.clearTimeout(settling.current); window.cancelAnimationFrame(frame.current); };
  }, [settle, glideAfterPaint]);

  /** Shows the choice at once. If nothing comes of it, the highlight goes back. */
  const glideTo = (button: HTMLButtonElement) => {
    glideAfterPaint(button);
    window.clearTimeout(settling.current);
    settling.current = window.setTimeout(() => settle(true), 700);
  };
  const nearest = (clientX: number) => {
    const x = clientX - root.current!.getBoundingClientRect().left;
    const distance = (button: HTMLButtonElement) => Math.abs(button.offsetLeft + button.offsetWidth / 2 - x);
    return { x, button: buttonsIn(root.current!).reduce((best, button) => distance(button) < distance(best) ? button : best) };
  };

  function move(event: ReactPointerEvent) {
    const start = press.current;
    if (!start || start.id !== event.pointerId) return;
    if (!start.dragging) {
      const dx = Math.abs(event.clientX - start.x), dy = Math.abs(event.clientY - start.y);
      if (dy > DRAG_START && dy > dx) { press.current = null; return; }
      if (dx < DRAG_START) return;
      start.dragging = true;
      window.cancelAnimationFrame(frame.current);
      window.clearTimeout(settling.current);
      root.current!.setPointerCapture?.(event.pointerId);
      root.current!.toggleAttribute('data-dragging', true);
    }
    const { x, button } = nearest(event.clientX);
    const all = buttonsIn(root.current!), first = area(all[0]), last = area(all[all.length - 1]), { width, height, top } = area(button);
    const left = Math.min(Math.max(x - width / 2, first.left), last.left + last.width - width);
    light(root.current!, button);
    Object.assign(thumb.current!.style, { opacity: '1', width: `${width}px`, height: `${height}px`, transform: `translate(${left}px, ${top}px)` });
    placed.current = true;
  }
  function end(event: ReactPointerEvent, choose: boolean) {
    const start = press.current;
    if (!start || start.id !== event.pointerId) return;
    press.current = null;
    if (!start.dragging) return;
    root.current!.toggleAttribute('data-dragging', false);
    const { button } = nearest(event.clientX);
    if (choose && !button.classList.contains('active')) button.click();
    else settle(true);
    // The browser may still send the click of this same press.
    swallowClick.current = true;
    window.setTimeout(() => { swallowClick.current = false; }, 0);
  }

  return <Tag {...rest} ref={(node: HTMLElement | null) => { root.current = node; }} className={`sliding-set ${className}`}
    onPointerDown={(event) => { if (event.isPrimary && event.button === 0) press.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false }; }}
    onPointerMove={move} onPointerUp={(event) => end(event, true)} onPointerCancel={(event) => end(event, false)}
    onClickCapture={(event) => { if (swallowClick.current) { event.preventDefault(); event.stopPropagation(); } }}
    onClick={(event) => { const button = (event.target as HTMLElement).closest('button'); if (button) glideTo(button); }}>
    <span ref={thumb} className="sliding-thumb" aria-hidden="true" />
    {children}
  </Tag>;
}
