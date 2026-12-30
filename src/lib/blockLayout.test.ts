import { describe, expect, it } from 'vitest';
import { applyLayout, blockRows, findBlockDrop, insertInLayout, layoutOf, moveBlocks, moveInLayout, sameArrangement, type DropRow } from './blockLayout';
import { makeBlock } from './blockFactory';
import type { CanvasBlock } from '../types';

const block = (id: string, group?: string, column?: string): CanvasBlock => ({ ...makeBlock(id === 'drawing' ? 'drawing' : 'text', 0, 0), id, layoutGroupId: group, layoutColumnId: column });
const layout = (blocks: CanvasBlock[]) => blockRows(blocks).map((row) => row.columns.map((column) => column.blocks.map((item) => item.id)));

describe('document block placement', () => {
  it('keeps a legacy row in place when its first column moves beside a drawing below it', () => {
    const blocks = [block('first'), block('neighbour', 'first'), block('drawing'), block('last')];
    expect(layout(moveInLayout(blocks, 'first', 'drawing', false, true))).toEqual([[['neighbour']], [['drawing'], ['first']], [['last']]]);
  });

  it('preserves visual order in old arrays with interleaved row members', () => {
    const blocks = [block('first'), block('drawing'), block('neighbour', 'first'), block('last')];
    expect(layout(moveInLayout(blocks, 'last', 'drawing', true, true))).toEqual([[['first'], ['neighbour']], [['last'], ['drawing']]]);
  });

  it('creates separate side columns even when a previous column ID survives on another block', () => {
    const blocks = [block('drawing'), block('other', 'drawing', 'source:drawing:right'), block('source')];
    expect(layout(moveInLayout(blocks, 'source', 'drawing', false, true))).toEqual([[['drawing'], ['source'], ['other']]]);
  });

  it('stacks above and below within the target column and preserves other columns', () => {
    const blocks = [block('drawing'), block('a', 'drawing', 'right'), block('b', 'drawing', 'right'), block('source')];
    expect(layout(moveInLayout(blocks, 'source', 'b', true, false))).toEqual([[['drawing'], ['a', 'source', 'b']]]);
    expect(layout(moveInLayout(blocks, 'source', 'a', false, false))).toEqual([[['drawing'], ['a', 'source', 'b']]]);
  });

  it('inserts new rows after all columns and duplicates inside their existing column', () => {
    const blocks = [block('drawing'), block('a', 'drawing', 'right')];
    expect(layout(insertInLayout(blocks, block('new'), 'drawing'))).toEqual([[['drawing'], ['a']], [['new']]]);
    expect(layout(insertInLayout(blocks, block('copy', 'drawing', 'right'), 'a'))).toEqual([[['drawing'], ['a', 'copy']]]);
  });

  it('adds a new block right after the chosen one when blocks are stacked in a single column', () => {
    const blocks = [block('a'), block('b', 'a', 'a'), block('next')];
    expect(layout(insertInLayout(blocks, block('new'), 'a'))).toEqual([[['a', 'new', 'b']], [['next']]]);
    expect(layout(insertInLayout(blocks, block('new'), 'b'))).toEqual([[['a', 'b']], [['new']], [['next']]]);
  });

  it('puts a block beside one of several stacked blocks, not beside the whole stack', () => {
    const blocks = [block('a'), block('b', 'a', 'a'), block('c', 'a', 'a'), block('source')];
    const moved = moveInLayout(blocks, 'source', 'b', false, true);
    expect(layout(moved)).toEqual([[['a']], [['b'], ['source']], [['c']]]);
    expect(layout(moveInLayout(moved, 'c', 'a', true, true))).toEqual([[['c'], ['a']], [['b'], ['source']]]);
  });

  it('opens a column along the level blocks only, leaving the rest of the row as it was', () => {
    const blocks = [block('a', 'r', '1'), block('b', 'r', '1'), block('c', 'r', '2'), block('d', 'r', '2'), block('source')];
    expect(layout(moveBlocks(blocks, ['source'], { kind: 'side', targetId: 'b', before: true, band: ['b', 'd'] }))).toEqual([[['a'], ['c']], [['source'], ['b'], ['d']]]);
    expect(layout(moveBlocks(blocks, ['source'], { kind: 'side', targetId: 'b', before: true }))).toEqual([[['source'], ['a', 'b'], ['c', 'd']]]);
  });

  it('moves several blocks together, keeping side by side what was side by side', () => {
    const blocks = [block('a'), block('b'), block('c', 'r', '1'), block('d', 'r', '2')];
    expect(layout(moveBlocks(blocks, ['d', 'c'], { kind: 'stack', targetId: 'b', before: true }))).toEqual([[['a']], [['c'], ['d']], [['b']]]);
    expect(layout(moveBlocks(blocks, ['a', 'b'], { kind: 'stack', targetId: 'c', before: false }))).toEqual([[['c', 'a', 'b'], ['d']]]);
    expect(moveBlocks(blocks, ['a', 'b'], { kind: 'stack', targetId: 'b', before: false })).toBe(blocks);
  });

  it('recognises arrangements that look the same', () => {
    const blocks = [block('a'), block('b')];
    expect(sameArrangement(blocks, [block('a'), block('b', 'a', 'a')])).toBe(true);
    expect(sameArrangement(blocks, [block('a'), block('b', 'a', 'b')])).toBe(false);
    expect(sameArrangement(blocks, [block('b'), block('a')])).toBe(false);
  });

  it('moves a column out into a row of its own before or after its row', () => {
    const blocks = [block('a'), block('b', 'a', 'b'), block('c', 'a', 'c'), block('next')];
    expect(layout(moveInLayout(blocks, 'c', 'a', false, false, true))).toEqual([[['a'], ['b']], [['c']], [['next']]]);
    expect(layout(moveInLayout(blocks, 'c', 'b', true, false, true))).toEqual([[['c']], [['a'], ['b']], [['next']]]);
    const twice = moveInLayout(moveInLayout(blocks, 'c', 'a', false, false, true), 'b', 'next', false, false, true);
    expect(layout(twice)).toEqual([[['a']], [['c']], [['next']], [['b']]]);
  });

  it('copies another device\'s rows and columns exactly, keeping blocks it did not know', () => {
    const remote = moveInLayout([block('a'), block('b'), block('c')], 'c', 'a', false, true);
    const local = [block('a'), block('b', 'a', 'stale'), block('local'), block('c', 'x', 'y')];
    expect(layout(applyLayout(local, layoutOf(remote)))).toEqual([[['a'], ['c']], [['b']], [['local']]]);
    expect(layout(applyLayout([block('a'), block('c')], layoutOf(remote)))).toEqual([[['a'], ['c']]]);
  });

  it('protects the title and safely ignores missing or identical targets', () => {
    const blocks = [{ ...block('title'), isTitle: true }, block('drawing')];
    expect(moveInLayout(blocks, 'title', 'drawing', false, true)).toBe(blocks);
    expect(moveInLayout(blocks, 'drawing', 'title', false, true)).toBe(blocks);
    expect(moveInLayout(blocks, 'drawing', 'missing', false, false)).toBe(blocks);
    expect(moveInLayout(blocks, 'drawing', 'drawing', false, true)).toBe(blocks);
    expect(layout(moveInLayout(blocks, 'drawing', 'title', true, false))).toEqual([[['title', 'drawing']]]);
  });
});

// A document drawn as rows of columns: each column is [left, right, ...blocks], each block [id, top, bottom].
type Column = [number, number, ...[string, number, number][]];
const page = (...rows: Column[][]): DropRow[] => rows.map((row) => row.map(([left, right, ...blocks]) => ({ left, right, blocks: blocks.map(([id, top, bottom]) => ({ id, left, right, top, bottom, title: id === 'title' })) })));
const drop = (rows: DropRow[], x: number, y: number, moving = ['moving']) => {
  const target = findBlockDrop(rows, moving, x, y);
  return target && [target.slot ? 'slot' : target.kind, target.targetId, target.before ? 'before' : 'after'];
};

describe('drop target geometry', () => {
  const corner = page([[0, 500, ['table', 0, 260], ['drawing', 274, 700]], [514, 1000, ['text', 0, 120], ['code', 134, 400]]], [[0, 1000, ['moving', 714, 800]]]);

  it('fills the free corner under a short column wherever it is pointed at', () => {
    for (const x of [501, 530, 750, 995, 1040]) expect(drop(corner, x, 600)).toEqual(['slot', 'code', 'after']);
    expect(findBlockDrop(corner, ['moving'], 750, 600)?.mark).toEqual({ left: 514, right: 1000, top: 414, bottom: 700 });
  });

  it('stacks above or below in a row with columns, and opens a column only at its edges', () => {
    for (const x of [530, 750, 985]) {
      expect(drop(corner, x, 200)).toEqual(['stack', 'code', 'before']);
      expect(drop(corner, x, 350)).toEqual(['stack', 'code', 'after']);
    }
    expect(drop(corner, 507, 200)).toEqual(['side', 'table', 'after']);
    expect(drop(corner, 1020, 200)).toEqual(['side', 'code', 'after']);
    expect(drop(corner, -20, 500)).toEqual(['side', 'drawing', 'before']);
  });

  it('puts a block beside one that spans the page, and above or below near its edges', () => {
    const rows = page([[0, 700, ['above', 0, 100], ['target', 114, 314]]], [[0, 700, ['moving', 328, 400]]]);
    expect(findBlockDrop(rows, ['moving'], 600, 214)).toEqual({ kind: 'side', targetId: 'target', before: false, band: ['target'], slot: false, mark: { left: 707, right: 707, top: 114, bottom: 314 } });
    expect(drop(rows, 100, 214)).toEqual(['side', 'target', 'before']);
    expect(drop(rows, 350, 180)).toEqual(['stack', 'target', 'before']);
    expect(drop(rows, 690, 120)).toEqual(['stack', 'target', 'before']);
    expect(drop(rows, 690, 308)).toEqual(['stack', 'target', 'after']);
  });

  it('limits a new column to the blocks that line up', () => {
    const even = page([[0, 300, ['a', 0, 100], ['b', 114, 214]], [314, 600, ['c', 0, 100], ['d', 114, 214]]], [[0, 600, ['moving', 228, 300]]]);
    expect(findBlockDrop(even, ['moving'], 307, 160)).toMatchObject({ kind: 'side', band: ['b', 'd'], mark: { left: 307, top: 114, bottom: 214 } });
    const uneven = page([[0, 300, ['a', 0, 60], ['b', 74, 214]], [314, 600, ['c', 0, 150], ['d', 164, 214]]], [[0, 600, ['moving', 228, 300]]]);
    expect(findBlockDrop(uneven, ['moving'], 307, 120)).toMatchObject({ kind: 'side', band: ['a', 'b', 'c', 'd'], mark: { left: 307, top: 0, bottom: 214 } });
    // Heights count as they will be once the dragged block has left its column.
    const leaving = page([[0, 300, ['a', 0, 100], ['b', 114, 214]], [314, 600, ['moving', 0, 100], ['d', 114, 214]]]);
    expect(findBlockDrop(leaving, ['moving'], -20, 50)).toMatchObject({ kind: 'side', targetId: 'a', band: ['a', 'b', 'd'] });
  });

  it('gives the block a row of its own between rows with columns and at the end of the document', () => {
    const rows = page([[0, 300, ['a', 0, 200]], [314, 600, ['b', 0, 120]]], [[0, 300, ['c', 214, 300]], [314, 600, ['d', 214, 400]]]);
    expect(drop(rows, 400, 206)).toEqual(['row', 'b', 'after']);
    expect(drop(rows, 400, 208)).toEqual(['row', 'd', 'before']);
    expect(drop(rows, 100, 420)).toEqual(['stack', 'c', 'after']);
    expect(drop(rows, 100, 480)).toEqual(['row', 'c', 'after']);
  });

  it('changes nothing over the dragged blocks and never goes above the title', () => {
    const rows = page([[0, 600, ['title', 0, 50]]], [[0, 300, ['a', 64, 264]], [314, 600, ['moving', 64, 164]]]);
    expect(drop(rows, 400, 100)).toBeNull();
    // Still level with the block it already sits beside.
    expect(drop(rows, 400, 200)).toBeNull();
    expect(drop(rows, 400, -20)).toEqual(['stack', 'title', 'after']);
    expect(drop(rows, 580, 25)).toEqual(['stack', 'title', 'after']);
    expect(drop(rows, NaN, 0)).toBeNull();
    expect(drop([], 0, 0)).toBeNull();
    expect(drop(rows, 100, 100, ['title', 'a', 'moving'])).toBeNull();
  });
});
