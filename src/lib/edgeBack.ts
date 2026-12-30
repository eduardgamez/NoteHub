const EDGE = 24;
const LAYER = '.narrow .project-layer:not([data-closing])';
// The toolbar and the handles have drags of their own.
const OWN_DRAG = 'button, input, select, .canvas-toolbar, .resize-handle, [role="separator"], .panel-shade';

/** The iPhone gesture to go back: from the left edge, the open document follows the finger to the right. */
export function watchEdgeBack(allowed: () => boolean, back: () => void) {
  let swipe: { layer: HTMLElement; x: number; y: number; time: number; dragging: boolean } | null = null;

  const settle = (layer: HTMLElement) => {
    layer.style.transition = 'transform .2s cubic-bezier(.2, .8, .2, 1)';
    layer.style.transform = '';
    window.setTimeout(() => { layer.style.transition = ''; delete layer.dataset.dragging; }, 220);
  };
  const cancel = () => { if (swipe?.dragging) settle(swipe.layer); swipe = null; };
  const onTouchStart = (event: TouchEvent) => {
    cancel();
    const touch = event.touches[0];
    if (event.touches.length !== 1 || touch.clientX > EDGE || !(event.target instanceof Element) || event.target.closest(OWN_DRAG) || !allowed()) return;
    const layer = event.target.closest<HTMLElement>(LAYER);
    if (layer) swipe = { layer, x: touch.clientX, y: touch.clientY, time: event.timeStamp, dragging: false };
  };
  const onTouchMove = (event: TouchEvent) => {
    if (!swipe) return;
    if (event.touches.length !== 1) { cancel(); return; }
    const along = event.touches[0].clientX - swipe.x, across = Math.abs(event.touches[0].clientY - swipe.y);
    if (!swipe.dragging) {
      const selection = window.getSelection();
      if (!event.cancelable || across > 8 && across > along || along < -8 || selection && !selection.isCollapsed) { swipe = null; return; }
      if (along < 8 || along < across * 1.5) return;
      swipe.dragging = true;
      swipe.layer.dataset.dragging = '';
    }
    if (event.cancelable) event.preventDefault();
    swipe.layer.style.transform = `translateX(${Math.max(0, along)}px)`;
  };
  const onTouchEnd = (event: TouchEvent) => {
    if (!swipe?.dragging) { swipe = null; return; }
    const { layer, x, time } = swipe;
    const along = event.changedTouches[0].clientX - x;
    const quick = along / Math.max(1, event.timeStamp - time) > .5;
    if (along < 60 || !quick && along < layer.clientWidth * .35) { cancel(); return; }
    swipe = null;
    // Leaving goes on from where the finger left the document.
    back();
    window.setTimeout(() => { layer.style.transform = ''; delete layer.dataset.dragging; }, 220);
  };

  document.addEventListener('touchstart', onTouchStart, { passive: true });
  document.addEventListener('touchmove', onTouchMove, { passive: false });
  document.addEventListener('touchend', onTouchEnd);
  document.addEventListener('touchcancel', cancel);
  return () => {
    document.removeEventListener('touchstart', onTouchStart);
    document.removeEventListener('touchmove', onTouchMove);
    document.removeEventListener('touchend', onTouchEnd);
    document.removeEventListener('touchcancel', cancel);
  };
}
