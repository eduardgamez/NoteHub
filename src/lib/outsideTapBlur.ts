const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const KEEPS_FOCUS = `${EDITABLE}, button, a[href], label, [role="button"], [role="menu"], [role="menuitem"], [role="option"], [role="slider"], .text-selection-tools`;

function focusedEditable() {
  const focused = document.activeElement;
  return focused instanceof HTMLElement && focused.matches(EDITABLE) ? focused : null;
}

function isOutside(editable: HTMLElement, target: EventTarget | null) {
  if (target instanceof Node && editable.contains(target)) return false;
  return !(target instanceof Element && target.closest(KEEPS_FOCUS));
}

function dismiss(editable: HTMLElement) {
  const selection = window.getSelection();
  if (selection?.anchorNode && editable.contains(selection.anchorNode)) selection.removeAllRanges();
  editable.blur();
}

// Tapping or clicking outside a text box removes its caret. iOS WebKit keeps focus on taps over
// non-focusable areas, and Blink/WebKit snap the caret back into the nearest editable text when
// the click lands on empty page space, so the browser's default mousedown action is cancelled too.
// The same happens with nothing focused yet: on the empty parts of a document the browser would start
// writing in the closest block. With a mouse the press is left alone, as it may start selecting text.
export function watchOutsideTapBlur() {
  let dismissing = false, onEmptyPage = false, touch = false;
  const onPointerDown = (event: PointerEvent) => {
    const editable = focusedEditable();
    dismissing = Boolean(editable && isOutside(editable, event.target));
    if (editable && dismissing) dismiss(editable);
    onEmptyPage = event.target instanceof Element && Boolean(event.target.closest('.document-viewport')) && !event.target.closest(KEEPS_FOCUS);
    touch = event.pointerType === 'touch';
  };
  const onMouseDown = (event: MouseEvent) => {
    if ((dismissing || (onEmptyPage && touch)) && !(event.target instanceof Element && event.target.closest(KEEPS_FOCUS))) event.preventDefault();
  };
  const onClick = (event: MouseEvent) => {
    if (!dismissing && !(onEmptyPage && (touch || window.getSelection()?.isCollapsed !== false))) return;
    dismissing = onEmptyPage = false;
    const editable = focusedEditable();
    if (editable && isOutside(editable, event.target)) dismiss(editable);
  };
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('mousedown', onMouseDown, true);
  document.addEventListener('click', onClick, true);
  return () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('mousedown', onMouseDown, true);
    document.removeEventListener('click', onClick, true);
  };
}
