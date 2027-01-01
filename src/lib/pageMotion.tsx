import { useEffect, useLayoutEffect, useRef } from 'react';
import { watchSheetDrag } from './sheetDrag';
import { flushSync } from 'react-dom';
import { NARROW } from './responsive';

/** Sideways, into something and back out of it. */
export type PageMove = 'push' | 'pop';
/** What moves: the whole page, or only what is inside the panel of a workout or a routine. */
export type Stage = '.project-workspace' | '.workout-body' | '.routine-body';
const MOVES: Record<PageMove, { away: string; duration: number; easing: string }> = {
  push: { away: 'translateX(100%)', duration: 240, easing: 'cubic-bezier(.2, .8, .2, 1)' },
  pop: { away: 'translateX(104%)', duration: 200, easing: 'ease-out' },
};
const SHADOW = '0 0 24px rgb(0 0 0 / .14)';

const matches = (query: string) => typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
const animates = (element: Element | null): element is HTMLElement => Boolean(element && typeof element.animate === 'function' && !matches('(prefers-reduced-motion: reduce)'));

/** A still picture of something about to go, made of its own elements. It cannot be touched, focused or read aloud. */
function pictureOf(element: HTMLElement) {
  const picture = element.cloneNode(true) as HTMLElement;
  const originals = [element, ...element.querySelectorAll('*')], copies = [picture, ...picture.querySelectorAll('*')];
  const scrolls: Array<[Element, number, number]> = [];
  originals.forEach((original, index) => {
    const copy = copies[index];
    if (original.scrollTop || original.scrollLeft) scrolls.push([copy, original.scrollTop, original.scrollLeft]);
    // Names would take the choice away from the real radio buttons, and ids and dates would be found in place of the real ones.
    for (const name of ['id', 'name', 'aria-label', 'data-day', 'data-cal', 'data-block-id']) copy.removeAttribute(name);
    if (original instanceof HTMLImageElement && original.complete) { (copy as HTMLImageElement).loading = 'eager'; (copy as HTMLImageElement).decoding = 'sync'; }
  });
  picture.inert = true;
  picture.setAttribute('aria-hidden', 'true');
  picture.dataset.picture = '';
  // Only what is on the page can be scrolled.
  return { picture, place: () => scrolls.forEach(([copy, top, left]) => copy.scrollTo({ top, left, behavior: 'instant' })) };
}

let finish: (() => void) | null = null;

/**
 * Makes a change of page on a phone with movement. The page being left stays as a picture, under the new one or moving away over it.
 * Wider screens, where the page is one column among others, change without it.
 */
export function movePage(move: PageMove, update: () => void, stage: Stage = '.project-workspace') {
  finish?.();
  const before = document.querySelector<HTMLElement>(stage);
  if (!matches(NARROW) || !animates(before)) { update(); return; }
  const { picture, place } = pictureOf(before);
  flushSync(update);
  const after = document.querySelector<HTMLElement>(stage);
  if (!after) return;
  const { away, duration, easing } = MOVES[move], entering = move === 'push';
  // It moves as a whole, so it must not fade in as well.
  after.style.animation = 'none';
  if (entering) after.before(picture); else { picture.style.zIndex = '30'; after.after(picture); }
  place();
  const hidden = { transform: away, boxShadow: SHADOW }, shown = { transform: 'none', boxShadow: SHADOW };
  const animation = entering ? after.animate([hidden, shown], { duration, easing }) : picture.animate([shown, hidden], { duration, easing, fill: 'forwards' });
  const end = () => { if (finish === end) finish = null; animation.cancel(); picture.remove(); };
  finish = end;
  animation.onfinish = end;
}

/**
 * Goes back with the finger: the page left is a picture that follows it over the previous one, already in place.
 * Where pages change without movement, going back waits until the finger lets go.
 */
export function dragPage(back: () => void, reopen: () => void, stage: Stage = '.project-workspace') {
  finish?.();
  const before = document.querySelector<HTMLElement>(stage);
  if (!matches(NARROW) || !animates(before)) return { move() {}, end(leave: boolean) { if (leave) back(); } };
  const { picture, place } = pictureOf(before);
  flushSync(back);
  Object.assign(picture.style, { zIndex: '30', boxShadow: SHADOW });
  before.after(picture);
  place();
  const clear = () => { if (finish === clear) finish = null; picture.remove(); };
  finish = clear;
  return {
    move(x: number) { picture.style.transform = `translateX(${x}px)`; },
    end(leave: boolean) {
      if (finish !== clear) return;
      const { away, duration, easing } = MOVES.pop;
      picture.animate({ transform: leave ? away : 'none' }, { duration, easing, fill: 'forwards' }).onfinish = () => {
        if (finish !== clear) return;
        if (!leave) flushSync(reopen);
        clear();
      };
    },
  };
}

/** A short step to one side, for what changes within a page: another day, month or section. */
export function stepAside(element: Element | null, direction: number) {
  if (!direction || !animates(element)) return;
  element.animate([{ transform: `translateX(${direction > 0 ? 36 : -36}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 200, easing: 'cubic-bezier(.2, .8, .2, 1)' });
}

function leaveSheet(sheet: HTMLElement) {
  const host = sheet.parentElement;
  if (!host || !animates(sheet)) return;
  const { picture, place } = pictureOf(sheet);
  queueMicrotask(() => {
    if (sheet.isConnected || !host.isConnected) return;
    host.append(picture);
    place();
    const options = { duration: 200, easing: 'ease-in', fill: 'forwards' } as const;
    const panel = picture.matches('.modal-backdrop, .workout-layer') ? picture.querySelector<HTMLElement>('.workout-sheet, .gym-sheet, .reminder-popover') : null;
    if (!matches(NARROW)) picture.animate({ opacity: 0 }, options).onfinish = () => picture.remove();
    else if (panel) {
      panel.animate({ transform: 'translateY(104%)' }, options);
      picture.animate({ backgroundColor: 'transparent' }, options).onfinish = () => picture.remove();
    } else picture.animate({ transform: 'translateY(104%)', boxShadow: '0 0 0 100vmax transparent' }, options).onfinish = () => picture.remove();
  });
}

/**
 * Placed directly inside a window that comes up from the bottom, makes it go back down when it closes, however it is closed.
 * With `leave`, the window is also dragged down to close it; `leave` may ask first and not close it.
 */
export function SheetExit({ leave }: { leave?: () => void }) {
  const mark = useRef<HTMLElement>(null), leaving = useRef(leave);
  useEffect(() => { leaving.current = leave; });
  const drags = Boolean(leave);
  useEffect(() => {
    const sheet = mark.current!.closest<HTMLElement>('.modal-backdrop, .reminder-popover');
    const panel = sheet?.matches('.reminder-popover') ? sheet : sheet?.querySelector<HTMLElement>('.gym-sheet, .reminder-popover');
    if (drags && panel && matches(NARROW)) return watchSheetDrag(panel, null, () => leaving.current?.());
  }, [drags]);
  useLayoutEffect(() => {
    const sheet = mark.current!.closest<HTMLElement>('.modal-backdrop, .reminder-popover, .workout-layer');
    return () => { if (sheet) leaveSheet(sheet); };
  }, []);
  return <i ref={mark} hidden />;
}
