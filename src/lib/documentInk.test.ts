import { describe, expect, it } from 'vitest';
import { documentPageWidth, documentPoint, documentRowWidth, documentSideCrop, fitDocumentScale, lassoStrokes, pageStroke, projectStroke, readDocumentLayout, strokesToPin } from './documentInk';
import { isInkNear } from '../ai/retrieval';

describe('uniform document scaling', () => {
  it('fits the same canonical page for every column layout', () => {
    expect(fitDocumentScale(340)).toBeCloseTo(336 / 734);
    expect(fitDocumentScale(700)).toBe(700 / 850);
    expect(fitDocumentScale(1200)).toBe(1);
    expect(fitDocumentScale(0)).toBe(1);
    expect(fitDocumentScale(340, 1000)).toBeCloseTo(336 / 884);
    expect(fitDocumentScale(700, 1000)).toBe(.7);
  });

  it('trims the page margins off screen on a phone', () => {
    const scale = fitDocumentScale(340);
    expect(documentSideCrop(340, scale)).toBeCloseTo(58 * scale - 2);
    expect(850 * scale - 2 * documentSideCrop(340, scale)).toBeCloseTo(340);
    expect(documentSideCrop(700, fitDocumentScale(700))).toBe(0);
  });

  it('widens rows with three or more columns instead of zooming text', () => {
    expect(documentRowWidth(1)).toBe(734);
    expect(documentRowWidth(2)).toBe(734);
    expect(documentRowWidth(3)).toBe(3 * 360 + 28);
    expect(documentPageWidth([734, 734])).toBe(850);
    expect(documentPageWidth([734, documentRowWidth(4)])).toBe(4 * 360 + 42 + 116);
  });

  it('widens a row for wide tables instead of wrapping its columns', () => {
    expect(documentRowWidth(2, [600, 160])).toBe(774);
    expect(documentRowWidth(2, [300, 160])).toBe(734);
  });

  it('measures blocks and maps pointer input in canonical coordinates', () => {
    const page = document.createElement('article');
    const block = document.createElement('div'); block.dataset.blockId = 'drawing'; page.append(block);
    Object.defineProperty(page, 'offsetWidth', { value: 850 });
    page.getBoundingClientRect = () => ({ left: 10, top: 100, width: 425 } as DOMRect);
    block.getBoundingClientRect = () => ({ left: 39, top: 150, width: 200, height: 150 } as DOMRect);
    expect(readDocumentLayout(page)).toEqual({ drawing: { x: 58, y: 100, width: 400, height: 300 } });
    expect(documentPoint(page, 39, 150)).toEqual({ x: 58, y: 100 });
  });
});

describe('drawings as their own layer', () => {
  const block = { id: 'a', type: 'text' as const, x: 0, y: 0, width: 1, height: 1, content: '' };
  const layout = { a: { x: 58, y: 100, width: 400, height: 80 } };
  const stroke = pageStroke({ id: 's', color: '#000', width: 2, points: [{ x: 60, y: 200 }, { x: 100, y: 220 }] }, [block], layout);

  it('stays in place when its block moves or goes away', () => {
    expect(stroke.anchorBlockId).toBe('a');
    expect(projectStroke(stroke, [block], { a: { ...layout.a, y: 700 } })).toBe(stroke);
    expect(projectStroke(stroke, [], {})).toBe(stroke);
  });

  it('is noted next to another block when its own is deleted', () => {
    const other = { ...block, id: 'b' }, now = { b: { x: 58, y: 400, width: 400, height: 80 } };
    expect(strokesToPin([stroke], [block], layout)).toEqual([]);
    const [pinned] = strokesToPin([stroke], [other], now);
    expect(pinned).toMatchObject({ id: 's', anchorBlockId: 'b', points: stroke.points });
    expect(strokesToPin([pinned], [other], now)).toEqual([]);
  });

  it('is selected by a loop around it or a tap on it', () => {
    const loop = (x: number) => [{ x, y: 190 }, { x: x + 60, y: 190 }, { x: x + 60, y: 230 }, { x, y: 230 }];
    expect(lassoStrokes([stroke], loop(50))).toEqual(['s']);
    expect(lassoStrokes([stroke], loop(300))).toEqual([]);
    expect(lassoStrokes([stroke], [{ x: 80, y: 212 }])).toEqual(['s']);
  });

  it('reaches the AI with the blocks around it', () => {
    const far = { ...block, id: 'b' };
    const both = { ...layout, b: { x: 58, y: 900, width: 400, height: 80 } };
    expect(isInkNear(stroke, block, [block, far], both)).toBe(true);
    expect(isInkNear(stroke, far, [block, far], both)).toBe(false);
  });
});
