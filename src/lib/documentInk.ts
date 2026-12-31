import type { CanvasBlock, InkStroke, Point } from '../types';

export interface DocumentRect { x: number; y: number; width: number; height: number }
export type DocumentLayout = Record<string, DocumentRect>;

export function strokeIntersectsRect(stroke: InkStroke, rect: DocumentRect): boolean {
  const left = rect.x - stroke.width / 2;
  const top = rect.y - stroke.width / 2;
  const right = rect.x + rect.width + stroke.width / 2;
  const bottom = rect.y + rect.height + stroke.width / 2;
  const inside = (point: Point) => point.x >= left && point.x <= right && point.y >= top && point.y <= bottom;
  if (stroke.points.some(inside)) return true;
  for (let index = 1; index < stroke.points.length; index++) {
    const first = stroke.points[index - 1];
    const second = stroke.points[index];
    let start = 0;
    let end = 1;
    const dx = second.x - first.x;
    const dy = second.y - first.y;
    for (const [p, q] of [[-dx, first.x - left], [dx, right - first.x], [-dy, first.y - top], [dy, bottom - first.y]]) {
      if (p === 0) { if (q < 0) { start = 1; end = 0; break; } }
      else if (p < 0) start = Math.max(start, q / p);
      else end = Math.min(end, q / p);
    }
    if (start <= end) return true;
  }
  return false;
}

export const DOCUMENT_WIDTH = 850;

const DOCUMENT_PADDING = 58;
const COLUMN_GAP = 14;
export const DOCUMENT_CONTENT_WIDTH = DOCUMENT_WIDTH - 2 * DOCUMENT_PADDING;
const STANDARD_COLUMN = (DOCUMENT_CONTENT_WIDTH - COLUMN_GAP) / 2;

// Rows with up to two columns use the standard content width. Rows with three
// or more keep the two-column width per column, so text and blocks keep the
// same proportions and the extra columns extend the page sideways. A row is
// never wrapped onto several lines: what is one row in the document is one row
// on every screen, and the width depends only on the document, so ink sits on
// the same content everywhere.
export function documentRowWidth(columns: number, minimumWidths: number[] = []): number {
  const standard = columns < 3 ? DOCUMENT_CONTENT_WIDTH : columns * STANDARD_COLUMN + (columns - 1) * COLUMN_GAP;
  return Math.max(standard, minimumWidths.reduce((sum, width) => sum + width, (minimumWidths.length - 1) * COLUMN_GAP));
}

export function documentPageWidth(rowWidths: number[]): number {
  return Math.max(DOCUMENT_CONTENT_WIDTH, ...rowWidths) + 2 * DOCUMENT_PADDING;
}

// On a phone the page's side margins are trimmed off screen so the blocks
// reach almost to the window edge. Only the view is cropped: the page keeps its
// width, so text wraps and ink sits exactly as on every other screen.
export const PHONE_DOCUMENT_WIDTH = 600;
const PHONE_EDGE = 2;

export function documentSideCrop(availableWidth: number, scale: number): number {
  return availableWidth > 0 && availableWidth < PHONE_DOCUMENT_WIDTH ? Math.max(0, DOCUMENT_PADDING * scale - PHONE_EDGE) : 0;
}

/** The scale at which a page of `pageWidth` fits. Pages with three or more columns use the standard width and scroll sideways. */
export function fitDocumentScale(availableWidth: number, pageWidth = DOCUMENT_WIDTH): number {
  if (availableWidth <= 0) return 1;
  if (availableWidth < PHONE_DOCUMENT_WIDTH) return Math.min(1, (availableWidth - 2 * PHONE_EDGE) / (pageWidth - 2 * DOCUMENT_PADDING));
  return Math.min(1, availableWidth / pageWidth);
}

export function readDocumentScale(page: HTMLElement): number {
  return page.offsetWidth > 0 ? page.getBoundingClientRect().width / page.offsetWidth || 1 : 1;
}

export function documentPoint(page: HTMLElement, clientX: number, clientY: number): Point {
  const rect = page.getBoundingClientRect();
  const scale = readDocumentScale(page);
  return { x: (clientX - rect.left) / scale, y: (clientY - rect.top) / scale };
}

export function readDocumentLayout(page: HTMLElement): DocumentLayout {
  const pageRect = page.getBoundingClientRect();
  const scale = readDocumentScale(page);
  const layout: DocumentLayout = {};
  page.querySelectorAll<HTMLElement>('[data-block-id]').forEach((element) => {
    const rect = element.getBoundingClientRect();
    layout[element.dataset.blockId!] = { x: (rect.left - pageRect.left) / scale, y: (rect.top - pageRect.top) / scale, width: rect.width / scale, height: rect.height / scale };
  });
  return layout;
}

export function nearestBlock(point: Point, blocks: CanvasBlock[], layout: DocumentLayout): CanvasBlock | undefined {
  return blocks.filter((block) => layout[block.id]).reduce<CanvasBlock | undefined>((nearest, block) => {
    const distance = (candidate: CanvasBlock) => {
      const rect = layout[candidate.id];
      const dx = Math.max(rect.x - point.x, 0, point.x - rect.x - rect.width);
      const dy = Math.max(rect.y - point.y, 0, point.y - rect.y - rect.height);
      return dx * dx + dy * dy;
    };
    return !nearest || distance(block) < distance(nearest) ? block : nearest;
  }, undefined);
}

export function projectStroke(stroke: InkStroke, blocks: CanvasBlock[], layout: DocumentLayout): InkStroke | null {
  if (stroke.space === 'document') return stroke;
  const anchor = stroke.space === 'block'
    ? blocks.find((block) => block.id === stroke.anchorBlockId)
    : blocks.reduce<CanvasBlock | undefined>((nearest, block) => {
        const distance = (candidate: CanvasBlock) => {
          const x = Math.max(candidate.x - stroke.bounds.x, 0, stroke.bounds.x - candidate.x - candidate.width);
          const y = Math.max(candidate.y - stroke.bounds.y, 0, stroke.bounds.y - candidate.y - candidate.height);
          return x * x + y * y;
        };
        return !nearest || distance(block) < distance(nearest) ? block : nearest;
      }, undefined);
  if ((!anchor || !layout[anchor.id]) && stroke.space === 'block' && stroke.anchorOrigin) {
    return { ...stroke, points: stroke.points.map((point) => ({ ...point, x: point.x + stroke.anchorOrigin!.x, y: point.y + stroke.anchorOrigin!.y })), bounds: { ...stroke.bounds, x: stroke.bounds.x + stroke.anchorOrigin.x, y: stroke.bounds.y + stroke.anchorOrigin.y } };
  }
  if (!anchor || !layout[anchor.id]) return stroke.space === 'block' ? null : stroke;
  const rect = layout[anchor.id];
  const dx = stroke.space === 'block' ? rect.x : rect.x - anchor.x;
  const dy = stroke.space === 'block' ? rect.y : rect.y - anchor.y;
  return {
    ...stroke,
    anchorBlockId: anchor.id,
    points: stroke.points.map((point) => ({ ...point, x: point.x + dx, y: point.y + dy })),
    bounds: { ...stroke.bounds, x: stroke.bounds.x + dx, y: stroke.bounds.y + dy },
  };
}

const BOUNDS_PADDING = 8;

export function strokeBounds(points: Point[]): DocumentRect {
  const xs = points.map((point) => point.x), ys = points.map((point) => point.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x: x - BOUNDS_PADDING, y: y - BOUNDS_PADDING, width: Math.max(...xs) - x + 2 * BOUNDS_PADDING, height: Math.max(...ys) - y + 2 * BOUNDS_PADDING };
}

export function strokesBox(strokes: InkStroke[]): DocumentRect | null {
  if (!strokes.length) return null;
  const x = Math.min(...strokes.map(({ bounds }) => bounds.x)), y = Math.min(...strokes.map(({ bounds }) => bounds.y));
  return { x, y, width: Math.max(...strokes.map(({ bounds }) => bounds.x + bounds.width)) - x, height: Math.max(...strokes.map(({ bounds }) => bounds.y + bounds.height)) - y };
}

/** Drawings are a layer of their own: they keep their place on the page whatever happens to the blocks. The nearest block is only noted for the AI. */
export function pageStroke(stroke: Pick<InkStroke, 'id' | 'color' | 'width' | 'points'>, blocks: CanvasBlock[], layout: DocumentLayout): InkStroke {
  const { id, color, width, points } = stroke;
  const bounds = strokeBounds(points);
  const anchor = nearestBlock({ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }, blocks, layout);
  return { id, color, width, points, bounds, space: 'document', ...(anchor ? { anchorBlockId: anchor.id, anchorOrigin: { x: layout[anchor.id].x, y: layout[anchor.id].y } } : {}) };
}

/** The strokes that still hang from a block, or whose noted block is gone, moved or no longer the nearest, brought up to date. */
export function strokesToPin(strokes: InkStroke[], blocks: CanvasBlock[], layout: DocumentLayout): InkStroke[] {
  return strokes.flatMap((stroke) => {
    const placed = projectStroke(stroke, blocks, layout);
    if (!placed) return [];
    const pinned = pageStroke(placed, blocks, layout);
    const moved = (axis: 'x' | 'y') => Math.abs((pinned.anchorOrigin?.[axis] ?? 0) - (stroke.anchorOrigin?.[axis] ?? 0)) > 1;
    return stroke.space !== 'document' || pinned.anchorBlockId !== stroke.anchorBlockId || moved('x') || moved('y') ? [pinned] : [];
  });
}

export function scalePoints(points: Point[], origin: Point, scale: number): Point[] {
  return points.map((point) => ({ ...point, x: origin.x + (point.x - origin.x) * scale, y: origin.y + (point.y - origin.y) * scale }));
}

function insidePolygon(point: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** The strokes with at least half of their points inside the loop, or the one under a simple tap. */
export function lassoStrokes(strokes: InkStroke[], loop: Point[]): string[] {
  if (!loop.length) return [];
  const { width, height } = strokeBounds(loop);
  if (Math.max(width, height) - 2 * BOUNDS_PADDING < 12) {
    const hit = [...strokes].reverse().find((stroke) => strokeIntersectsRect(stroke, { x: loop[0].x - 12, y: loop[0].y - 12, width: 24, height: 24 }));
    return hit ? [hit.id] : [];
  }
  return strokes.filter((stroke) => stroke.points.filter((point) => insidePolygon(point, loop)).length * 2 >= stroke.points.length).map((stroke) => stroke.id);
}
