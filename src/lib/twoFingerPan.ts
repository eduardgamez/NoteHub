interface PanOptions {
  /** Asked when the second finger lands; false leaves it out of the gesture. */
  canStart: () => boolean;
  onStart: () => void;
  onEnd: () => void;
}

/**
 * Two fingers scroll `viewport` in any direction while one finger is busy drawing on `surface`.
 * The browser decides who owns a touch when the first finger lands, so it cannot do this scroll itself.
 */
export function watchTwoFingerPan(viewport: HTMLElement, surface: Element, { canStart, onStart, onEnd }: PanOptions) {
  let pan: { x: number; y: number; time: number; vx: number; vy: number } | null = null;
  let glide = 0;

  const center = (touches: TouchList) => {
    const list = Array.from(touches);
    return { x: list.reduce((sum, touch) => sum + touch.clientX, 0) / list.length, y: list.reduce((sum, touch) => sum + touch.clientY, 0) / list.length };
  };
  const stopGlide = () => { cancelAnimationFrame(glide); glide = 0; };
  const startGlide = (vx: number, vy: number) => {
    let left = viewport.scrollLeft, top = viewport.scrollTop, last = performance.now();
    const step = (now: number) => {
      const elapsed = Math.min(40, Math.max(0, now - last));
      last = now;
      left += vx * elapsed; top += vy * elapsed;
      viewport.scrollTo(left, top);
      const slower = Math.exp(-elapsed / 325);
      vx *= slower; vy *= slower;
      glide = Math.hypot(vx, vy) > .03 ? requestAnimationFrame(step) : 0;
    };
    glide = requestAnimationFrame(step);
  };

  const touchStart = (event: TouchEvent) => {
    stopGlide();
    if (pan) { event.preventDefault(); pan = { ...pan, ...center(event.touches) }; return; }
    if (event.touches.length < 2 || !event.cancelable) return;
    if (!Array.from(event.touches).some((touch) => touch.target instanceof Node && surface.contains(touch.target))) return;
    if (!canStart()) return;
    event.preventDefault();
    pan = { ...center(event.touches), time: event.timeStamp, vx: 0, vy: 0 };
    onStart();
  };
  const touchMove = (event: TouchEvent) => {
    if (!pan) return;
    if (event.cancelable) event.preventDefault();
    const { x, y } = center(event.touches);
    const dx = pan.x - x, dy = pan.y - y, elapsed = Math.max(1, event.timeStamp - pan.time);
    viewport.scrollBy(dx, dy);
    pan = { ...pan, x, y, time: event.timeStamp, vx: pan.vx * .4 + dx / elapsed * .6, vy: pan.vy * .4 + dy / elapsed * .6 };
  };
  const touchEnd = (event: TouchEvent) => {
    if (!pan) return;
    // The page keeps following the finger that is left, without jumping to it.
    if (event.touches.length) { pan = { ...pan, ...center(event.touches) }; return; }
    const { vx, vy, time } = pan;
    pan = null;
    onEnd();
    if (event.type === 'touchend' && event.timeStamp - time < 80 && Math.hypot(vx, vy) > .1) startGlide(vx, vy);
  };

  viewport.addEventListener('touchstart', touchStart, { passive: false });
  viewport.addEventListener('touchmove', touchMove, { passive: false });
  viewport.addEventListener('touchend', touchEnd);
  viewport.addEventListener('touchcancel', touchEnd);
  return {
    stopGlide,
    stop: () => {
      stopGlide();
      viewport.removeEventListener('touchstart', touchStart);
      viewport.removeEventListener('touchmove', touchMove);
      viewport.removeEventListener('touchend', touchEnd);
      viewport.removeEventListener('touchcancel', touchEnd);
    },
  };
}
