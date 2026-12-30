import type { CanvasBlock } from '../types';

export interface BlockRow { id: string; columns: { id: string; blocks: CanvasBlock[] }[] }

// Resolve legacy implicit IDs before changing membership or array order.
export function blockRows(blocks: CanvasBlock[]): BlockRow[] {
  const rows: BlockRow[] = [];
  for (const block of blocks) {
    const groupId = block.layoutGroupId ?? block.id;
    const columnId = block.layoutColumnId ?? block.id;
    let row = rows.find((item) => item.id === groupId);
    if (!row) { row = { id: groupId, columns: [] }; rows.push(row); }
    let column = row.columns.find((item) => item.id === columnId);
    if (!column) { column = { id: columnId, blocks: [] }; row.columns.push(column); }
    column.blocks.push(block);
  }
  return rows;
}

function flatten(rows: BlockRow[]): CanvasBlock[] {
  return rows.flatMap((row) => row.columns.flatMap((column) => column.blocks.map((block) => ({ ...block, layoutGroupId: row.id, layoutColumnId: column.id }))));
}

export function insertInLayout(blocks: CanvasBlock[], block: CanvasBlock, afterBlockId?: string | null): CanvasBlock[] {
  const rows = blockRows(blocks);
  const rowIndex = rows.findIndex((row) => row.columns.some((column) => column.blocks.some((item) => item.id === afterBlockId)));
  const target = rows[rowIndex];
  // Blocks stacked in a row with a single column look like separate rows, so a
  // new block goes right after the chosen one instead of after all of them.
  const stacked = target?.columns.length === 1 && target.columns[0].blocks.at(-1)!.id !== afterBlockId && !block.layoutGroupId;
  if (target && (stacked || block.layoutGroupId === target.id)) {
    const column = stacked ? target.columns[0] : target.columns.find((item) => item.id === (block.layoutColumnId ?? block.id));
    if (column) {
      const index = column.blocks.findIndex((item) => item.id === afterBlockId);
      column.blocks.splice(index < 0 ? column.blocks.length : index + 1, 0, block);
      return flatten(rows);
    }
  }
  // A new standalone block follows the entire row, never splits its columns.
  const groupId = block.layoutGroupId ?? block.id;
  const columnId = block.layoutColumnId ?? block.id;
  const existing = rows.find((row) => row.id === groupId);
  if (existing) {
    const column = existing.columns.find((item) => item.id === columnId);
    if (column) column.blocks.push(block);
    else existing.columns.push({ id: columnId, blocks: [block] });
  } else rows.splice(rowIndex < 0 ? rows.length : rowIndex + 1, 0, { id: groupId, columns: [{ id: columnId, blocks: [block] }] });
  return flatten(rows);
}

// stack: above or below the target, in its column.
// row: across the whole width, before or after the target's row.
// side: a new column beside the target. It runs along `band`, the blocks of the
// row level with it; blocks above and below the band become rows of their own.
export interface BlockDrop { kind: 'stack' | 'row' | 'side'; targetId: string; before: boolean; band?: string[] }

export function moveBlocks(blocks: CanvasBlock[], ids: string[], drop: BlockDrop): CanvasBlock[] {
  const moving = new Set(blocks.filter((block) => ids.includes(block.id) && !block.isTitle).map((block) => block.id));
  const target = blocks.find((block) => block.id === drop.targetId);
  if (!moving.size || !target || moving.has(target.id) || (target.isTitle && drop.kind === 'side')) return blocks;
  const current = blockRows(blocks);
  const pick = (keep: (block: CanvasBlock) => boolean): BlockRow[] => current
    .map((row) => ({ id: row.id, columns: row.columns.map((column) => ({ id: column.id, blocks: column.blocks.filter(keep) })).filter((column) => column.blocks.length) }))
    .filter((row) => row.columns.length);
  const moved = pick((block) => moving.has(block.id));
  const movedBlocks = moved.flatMap((row) => row.columns.flatMap((column) => column.blocks));
  const rows = pick((block) => !moving.has(block.id));
  // Row IDs name the group each block belongs to, so two rows must never share one.
  const used = new Set(current.map((row) => row.id));
  const newRow = (columns: BlockRow['columns']): BlockRow => {
    const base = `${columns[0].blocks[0].id}:row`;
    let id = base;
    for (let suffix = 1; used.has(id); suffix++) id = `${base}:${suffix}`;
    used.add(id);
    return { id, columns };
  };
  const rowIndex = rows.findIndex((row) => row.columns.some((column) => column.blocks.some((block) => block.id === target.id)));
  const row = rows[rowIndex];
  const columnIndex = row.columns.findIndex((column) => column.blocks.some((block) => block.id === target.id));
  const single = row.columns.length === 1;
  const before = drop.before && !target.isTitle;

  if (drop.kind === 'side') {
    // With a single column every block spans the row, so only the target shares its height.
    const band = new Set(single ? [target.id] : drop.band?.includes(target.id) ? drop.band : row.columns.flatMap((column) => column.blocks.map((block) => block.id)));
    const above: BlockRow['columns'] = [], level: BlockRow['columns'] = [], below: BlockRow['columns'] = [];
    row.columns.forEach((column, index) => {
      const first = column.blocks.findIndex((block) => band.has(block.id));
      const start = first < 0 ? column.blocks.length : first;
      const end = first < 0 ? start : column.blocks.length - [...column.blocks].reverse().findIndex((block) => band.has(block.id));
      for (const [part, from, to] of [[above, 0, start], [level, start, end], [below, end, column.blocks.length]] as const) if (to > from) part.push({ id: column.id, blocks: column.blocks.slice(from, to) });
      if (index !== columnIndex) return;
      const base = `${movedBlocks[0].id}:${target.id}:${before ? 'left' : 'right'}`;
      let id = base;
      for (let suffix = 1; row.columns.some((item) => item.id === id); suffix++) id = `${base}:${suffix}`;
      level.splice(level.length - (before ? 1 : 0), 0, { id, blocks: movedBlocks });
    });
    rows.splice(rowIndex, 1, ...(above.length ? [newRow(above)] : []), { id: row.id, columns: level }, ...(below.length ? [newRow(below)] : []));
    return flatten(rows);
  }

  const column = row.columns[columnIndex];
  const index = column.blocks.findIndex((block) => block.id === target.id) + (before ? 0 : 1);
  if (drop.kind === 'stack' && (!single || movedBlocks.length === 1)) {
    column.blocks.splice(index, 0, ...movedBlocks);
    return flatten(rows);
  }
  // Blocks that were side by side stay side by side in their new place.
  const added = moved.flatMap((item) => item.columns.length > 1 ? [newRow(item.columns)] : item.columns[0].blocks.map((block) => newRow([{ id: block.id, blocks: [block] }])));
  if (!single) {
    if (before && row.columns.some((item) => item.blocks.some((block) => block.isTitle))) return blocks;
    rows.splice(rowIndex + (before ? 0 : 1), 0, ...added);
    return flatten(rows);
  }
  const rest = column.blocks.splice(index);
  rows.splice(rowIndex, 1, ...(column.blocks.length ? [row] : []), ...added, ...(rest.length ? [column.blocks.length ? newRow([{ id: column.id, blocks: rest }]) : { id: row.id, columns: [{ id: column.id, blocks: rest }] }] : []));
  return flatten(rows);
}

export function moveInLayout(blocks: CanvasBlock[], blockId: string, targetId: string, before: boolean, side: boolean, row = false): CanvasBlock[] {
  return moveBlocks(blocks, [blockId], { kind: row ? 'row' : side ? 'side' : 'stack', targetId, before });
}

// Whether two arrangements look the same on the page. Blocks stacked in a row
// with a single column look exactly like one row per block.
export function sameArrangement(first: CanvasBlock[], second: CanvasBlock[]): boolean {
  const shape = (blocks: CanvasBlock[]) => JSON.stringify(blockRows(blocks).flatMap((row) => {
    const columns = row.columns.map((column) => column.blocks.map((block) => block.id));
    return columns.length === 1 ? columns[0].map((id) => [[id]]) : [columns];
  }));
  return first === second || shape(first) === shape(second);
}

export interface BlockPlacement { id: string; row: string; column: string }

export function layoutOf(blocks: CanvasBlock[]): BlockPlacement[] {
  return blocks.map((block) => ({ id: block.id, row: block.layoutGroupId ?? block.id, column: block.layoutColumnId ?? block.id }));
}

// Puts the blocks exactly where another device has them. Blocks this device
// has but the other did not know about keep their place after the block that
// precedes them here; placements for blocks deleted here are ignored.
export function applyLayout(blocks: CanvasBlock[], placements: BlockPlacement[]): CanvasBlock[] {
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const placed = new Set<string>();
  const result: CanvasBlock[] = [];
  for (const placement of placements) {
    const block = byId.get(placement.id);
    if (!block || placed.has(block.id)) continue;
    placed.add(block.id);
    result.push({ ...block, layoutGroupId: placement.row, layoutColumnId: placement.column });
  }
  blocks.forEach((block, index) => {
    if (placed.has(block.id)) return;
    const previous = blocks.slice(0, index).reverse().find((item) => result.some((placedBlock) => placedBlock.id === item.id));
    result.splice(previous ? result.findIndex((item) => item.id === previous.id) + 1 : 0, 0, block);
    placed.add(block.id);
  });
  const title = result.findIndex((block) => block.isTitle);
  if (title > 0) result.unshift(...result.splice(title, 1));
  return result;
}

export interface DropRect { left: number; right: number; top: number; bottom: number }
export interface DropBlock extends DropRect { id: string; title?: boolean }
export interface DropColumn { left: number; right: number; blocks: DropBlock[] }
export type DropRow = DropColumn[];
// mark: where the block will land. A slot is free space it will fill; otherwise
// the mark has no width or no height and is drawn as a line.
export interface DropTarget extends BlockDrop { mark: DropRect; slot: boolean }

const ROW_GAP = 14;
// How far, in screen pixels, the strip that opens a new column reaches into the
// columns on either side. It stays clear of the move handle in the corner of a
// block, so dragging straight up or down never opens a column.
const COLUMN_EDGE = 8;

// Decides where a dragged block lands from the point under the pointer. The
// block goes to the place being pointed at: the free corner under a short
// column, above or below the nearest block, or beside it. In a row that already
// has columns, another one opens only at the edge between or outside them.
// All positions are screen coordinates; scale is the zoom of the document.
export function findBlockDrop(rows: DropRow[], movingIds: string[], x: number, y: number, scale = 1): DropTarget | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const gap = (point: number, min: number, max: number) => Math.max(min - point, 0, point - max);
  const nearest = <T,>(items: T[], distance: (item: T) => number) => items.reduce((best, next) => distance(next) < distance(best) ? next : best);
  const moving = new Set(movingIds);
  const all = rows.filter((row) => row.some((column) => column.blocks.length)).map((row) => {
    const blocks = row.flatMap((column) => column.blocks);
    return {
      all: row, columns: row.map((column) => ({ ...column, blocks: column.blocks.filter((block) => !moving.has(block.id)) })).filter((column) => column.blocks.length),
      top: Math.min(...blocks.map((block) => block.top)), bottom: Math.max(...blocks.map((block) => block.bottom)),
      left: Math.min(...row.map((column) => column.left)), right: Math.max(...row.map((column) => column.right)),
    };
  });
  // Over the dragged block itself nothing changes.
  if (all.some((row) => row.all.some((column) => column.blocks.some((block) => moving.has(block.id) && x >= block.left && x <= block.right && y >= block.top && y <= block.bottom)))) return null;
  const candidates = all.filter((row) => row.columns.length);
  if (!candidates.length) return null;
  const row = nearest(candidates, (item) => gap(y, item.top, item.bottom));
  const rowIndex = all.indexOf(row), columns = row.columns, single = columns.length === 1;
  const half = ROW_GAP / 2 * scale;
  const between = (above: number | undefined, below: number | undefined) => above === undefined ? below! - half : below === undefined ? above + half : (above + below) / 2;

  const stack = (column: DropColumn, target: DropBlock, wantBefore: boolean): DropTarget => {
    const before = wantBefore && !target.title;
    const full = row.all.find((item) => item.left === column.left)!.blocks;
    const index = full.findIndex((block) => block.id === target.id);
    const previous = full[index - 1]?.bottom ?? (single ? all[rowIndex - 1]?.bottom : undefined);
    const next = full[index + 1]?.top ?? (single ? all[rowIndex + 1]?.top : undefined);
    const line = before ? between(previous, target.top) : between(target.bottom, next);
    return { kind: 'stack', targetId: target.id, before, slot: false, mark: { left: column.left, right: column.right, top: line, bottom: line } };
  };
  const free = (column: DropColumn) => y > column.blocks.at(-1)!.bottom;
  const fill = (column: DropColumn): DropTarget => {
    const last = column.blocks.at(-1)!, top = last.bottom + 2 * half;
    if (row.bottom - top < 2 * ROW_GAP * scale) return stack(column, last, false);
    return { kind: 'stack', targetId: last.id, before: false, slot: true, mark: { left: column.left, right: column.right, top, bottom: row.bottom } };
  };
  const beside = (column: DropColumn, target: DropBlock, before: boolean): DropTarget => {
    // Judge the heights as they will be once the dragged blocks have left.
    const settled = row.all.map((item) => {
      let shift = 0;
      return { ...item, blocks: item.blocks.flatMap((block, position) => {
        if (moving.has(block.id)) { shift += (item.blocks[position + 1]?.top ?? block.bottom) - block.top; return []; }
        return [{ ...block, top: block.top - shift, bottom: block.bottom - shift }];
      }) };
    }).filter((item) => item.blocks.length);
    const band = levelBand(settled, target.id, scale);
    const index = columns.indexOf(column), other = columns[index + (before ? -1 : 1)];
    const edge = before ? column.left : column.right;
    const line = other ? (edge + (before ? other.right : other.left)) / 2 : edge + (before ? -half : half);
    // The line is as tall as the new column's surroundings: the whole row, or
    // only the part of it that becomes a row of its own.
    const level = column.blocks.filter((block) => band.includes(block.id));
    const whole = !single && band.length === columns.reduce((sum, item) => sum + item.blocks.length, 0);
    return { kind: 'side', targetId: target.id, before, band, slot: false, mark: { left: line, right: line, top: whole ? row.top : level[0].top, bottom: whole ? row.bottom : level.at(-1)!.bottom } };
  };

  const column = nearest(columns, (item) => gap(x, item.left, item.right));
  if (y < row.top || y > row.bottom) {
    const before = y < row.top;
    if (single) return stack(column, before ? column.blocks[0] : column.blocks.at(-1)!, before);
    // Just under the last columns of the document the block continues that
    // column; further down it takes the whole width.
    if (!before && rowIndex === all.length - 1 && y - row.bottom <= 48 * scale) return stack(column, column.blocks.at(-1)!, false);
    const line = before ? between(all[rowIndex - 1]?.bottom, row.top) : between(row.bottom, all[rowIndex + 1]?.top);
    return { kind: 'row', targetId: column.blocks[0].id, before, slot: false, mark: { left: row.left, right: row.right, top: line, bottom: line } };
  }

  const target = nearest(column.blocks, (block) => gap(y, block.top, block.bottom));
  const upper = y < (target.top + target.bottom) / 2;
  // The column a dragged block leaves empty, unless others stay in it.
  const vacated = row.all.find((item) => x >= item.left && x <= item.right && item.blocks.every((block) => moving.has(block.id)));
  if (single) {
    const outside = x < target.left || x > target.right;
    // The block already sits beside this one.
    if (vacated && vacated.blocks.some((block) => block.top < target.bottom && block.bottom > target.top)) return null;
    // Near its top and bottom edges the block goes above or below; the sides
    // of its middle part put it beside.
    const margin = Math.min((target.bottom - target.top) / 4, 40 * scale);
    const zone = (target.right - target.left) * .3;
    const level = y >= target.top + margin && y <= target.bottom - margin;
    if (!target.title && (outside || (level && (x < target.left + zone || x > target.right - zone)))) return beside(column, target, x < (target.left + target.right) / 2);
    return stack(column, target, upper);
  }

  const index = columns.indexOf(column);
  const edge = x > column.right - COLUMN_EDGE ? 1 : x < column.left + COLUMN_EDGE ? -1 : 0;
  if (edge) {
    // Pointing at the edge of a free corner still means that corner.
    const open = vacated ? undefined : [column, columns[index + edge]].find((item) => item && free(item));
    if (open) return fill(open);
    if (!target.title) return beside(column, target, edge < 0);
  }
  return free(column) ? fill(column) : stack(column, target, upper);
}

// The blocks level with the target: the smallest stretch of the row that can
// become a row of its own without moving any other block. When the columns do
// not line up there, that is the whole row.
function levelBand(columns: DropColumn[], targetId: string, scale: number): string[] {
  const target = columns.flatMap((column) => column.blocks).find((block) => block.id === targetId)!;
  if (columns.length === 1) return [targetId];
  const slack = 24 * scale;
  const cut = (y: number) => {
    const counts = columns.map((column) => column.blocks.filter((block) => (block.top + block.bottom) / 2 < y).length);
    return columns.every((column, index) => column.blocks.every((block, position) => position < counts[index] ? block.bottom <= y + slack : block.top >= y - slack)) ? counts : null;
  };
  // Columns fill from the left, so one that ends early must not have a longer one after it.
  const keepsPlace = (lengths: number[]) => lengths.every((length, index) => !length || lengths.slice(0, index).every(Boolean));
  const totals = columns.map((column) => column.blocks.length);
  const below = cut(target.bottom);
  const remaining = below && totals.map((total, index) => total - below[index]);
  const end = below?.every(Boolean) && remaining && keepsPlace(remaining) && remaining.filter(Boolean).length !== 1 ? below : totals;
  const above = cut(target.top);
  const start = above?.every(Boolean) && keepsPlace(end.map((count, index) => count - above[index])) ? above : totals.map(() => 0);
  return columns.flatMap((column, index) => column.blocks.slice(start[index], end[index])).map((block) => block.id);
}
