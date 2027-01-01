import { nearKeyboard } from './keyboardDrag';

export type SidePanel = 'sidebar' | 'ai';

const PANELS: Record<SidePanel, string> = { sidebar: '.project-sidebar:not([data-closing])', ai: '.ai-panel:not([data-closing])' };
// Taps here belong to the panels (their toggles, menus and popovers), so they never close them.
const KEEPS_OPEN = '.project-sidebar, .ai-panel, .project-sidebar-toggle, .ai-panel-opener, .project-context-menu, .text-selection-tools, [role="menu"], [role="dialog"]';
const OVERLAY = '(max-width: 820px)';
const SWIPE_DISTANCE = 60;

function openPanels() {
  return (Object.keys(PANELS) as SidePanel[]).filter((panel) => document.querySelector(PANELS[panel]));
}

function scrollsSideways(target: EventTarget | null, panel: Element) {
  for (let element = target instanceof Element ? target : null; element && element !== panel; element = element.parentElement) {
    const overflow = getComputedStyle(element).overflowX;
    if ((overflow === 'auto' || overflow === 'scroll') && element.scrollWidth > element.clientWidth + 1) return true;
  }
  return false;
}

// On narrow screens the explorer floats over the document: tapping outside it closes it, swallowing that
// tap so it doesn't also act on what's underneath. The AI sheet only closes with its button or by dragging it
// down: the strip above it is where the status bar and its own buttons are, and a stray touch there closed it. Panels follow the finger back
// toward their edge (left for the explorer, right for the AI column, down for the AI sheet on phones).
export function watchPanelDismiss(close: (panel: SidePanel) => void) {
  let swallowClick = false;
  let swipe: { panel: SidePanel; element: HTMLElement; axis: 'x' | 'y'; direction: 1 | -1; x: number; y: number; time: number; dragging: boolean; moved: number; flick: boolean } | null = null;

  const onPointerDown = (event: PointerEvent) => {
    swallowClick = false;
    if (!window.matchMedia(OVERLAY).matches) return;
    if (event.target instanceof Element && event.target.closest(KEEPS_OPEN)) return;
    const open = openPanels().filter((panel) => panel !== 'ai');
    if (!open.length) return;
    open.forEach(close);
    swallowClick = true;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused.closest(KEEPS_OPEN)) focused.blur();
  };
  const onMouseDown = (event: MouseEvent) => { if (swallowClick) event.preventDefault(); };
  const onClick = (event: MouseEvent) => {
    if (!swallowClick) return;
    swallowClick = false;
    event.preventDefault();
    event.stopPropagation();
  };

  const settle = (element: HTMLElement) => { element.style.transition = ''; element.style.transform = ''; element.classList.remove('dragging'); };
  const onTouchStart = (event: TouchEvent) => {
    if (swipe) settle(swipe.element);
    swipe = null;
    if (event.touches.length !== 1 || !(event.target instanceof Element)) return;
    const target = event.target;
    const panel = (Object.keys(PANELS) as SidePanel[]).find((name) => target.closest(PANELS[name]));
    if (!panel) return;
    const element = target.closest<HTMLElement>(PANELS[panel])!;
    const sheet = panel === 'ai' && window.matchMedia(OVERLAY).matches;
    if (sheet && nearKeyboard(element, event.touches[0].clientY)) return;
    // The sheet goes down from its header, or from the conversation once it is scrolled to the top.
    // Going down from the text field, or from the conversation while writing, is how people put the keyboard away.
    const thread = target.closest('.ai-thread');
    const writing = document.activeElement instanceof HTMLTextAreaElement && element.contains(document.activeElement);
    if (sheet ? Boolean(target.closest('.ai-composer-wrap, .ai-model-menu, .ai-chat-history, .chat-thought')) || Boolean(thread && (thread.scrollTop > 0 || writing)) : scrollsSideways(target, element)) return;
    swipe = { panel, element, axis: sheet ? 'y' : 'x', direction: panel === 'sidebar' ? -1 : 1, x: event.touches[0].clientX, y: event.touches[0].clientY, time: event.timeStamp, dragging: false, moved: 0, flick: !(sheet && thread) };
  };
  const progress = (touch: Touch) => {
    const dx = touch.clientX - swipe!.x, dy = touch.clientY - swipe!.y;
    return { along: (swipe!.axis === 'x' ? dx : dy) * swipe!.direction, across: Math.abs(swipe!.axis === 'x' ? dy : dx) };
  };
  const onTouchMove = (event: TouchEvent) => {
    if (!swipe || event.touches.length !== 1) return;
    const { along, across } = progress(event.touches[0]);
    if (!swipe.dragging) {
      const selection = window.getSelection();
      if (across > 12 && across > along || along < -12 || selection && !selection.isCollapsed) { swipe = null; return; }
      if (along < 10 || along < across * 1.5) return;
      swipe.dragging = true;
      swipe.element.classList.add('dragging');
    }
    if (event.cancelable) event.preventDefault();
    swipe.moved = Math.max(0, along);
    swipe.element.style.transform = `translate${swipe.axis.toUpperCase()}(${swipe.moved * swipe.direction}px)`;
  };
  const onTouchEnd = (event: TouchEvent) => {
    if (!swipe || event.touches.length) return;
    const { panel, element, axis, time, flick } = swipe;
    const { along, across } = progress(event.changedTouches[0]);
    const selection = window.getSelection();
    // In the conversation a flick is someone reading back, so there it takes a real drag.
    const quick = flick && along / Math.max(1, event.timeStamp - time) > .5;
    const box = element.getBoundingClientRect(), far = flick || axis === 'x' ? box.width * .25 : box.height * .25;
    const closes = along >= SWIPE_DISTANCE && along > across * 1.5 && (quick || along > far) && (!selection || selection.isCollapsed);
    swipe = null;
    element.classList.remove('dragging');
    // Closing starts from where the finger left the panel; otherwise it eases back into place.
    if (closes) { close(panel); return; }
    element.style.transition = 'transform .2s cubic-bezier(.2, .8, .2, 1)';
    element.style.transform = '';
    window.setTimeout(() => { element.style.transition = ''; }, 220);
  };
  const onTouchCancel = () => { if (swipe) settle(swipe.element); swipe = null; };

  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('mousedown', onMouseDown, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
  document.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
  document.addEventListener('touchend', onTouchEnd, { capture: true, passive: true });
  document.addEventListener('touchcancel', onTouchCancel, { capture: true, passive: true });
  return () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('mousedown', onMouseDown, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('touchstart', onTouchStart, true);
    document.removeEventListener('touchmove', onTouchMove, true);
    document.removeEventListener('touchend', onTouchEnd, true);
    document.removeEventListener('touchcancel', onTouchCancel, true);
  };
}
