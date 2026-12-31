export interface DiffPart { text: string; changed: boolean }

/** Unchanged words left around each change, so it can be placed. */
const CONTEXT_WORDS = 5;
const MAX_CELLS = 2_000_000;

interface Run { same: boolean; before: string; after: string }

function runs(before: string, after: string): Run[] {
  const a = before.match(/\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? [], b = after.match(/\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? [];
  let start = 0, end = 0;
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++;
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const x = a.slice(start, a.length - end), y = b.slice(start, b.length - end), result: Run[] = [];
  const add = (same: boolean, left: string, right: string) => {
    const last = result.at(-1);
    if (last?.same === same) { last.before += left; last.after += right; } else if (left || right) result.push({ same, before: left, after: right });
  };
  const head = a.slice(0, start).join(''), tail = a.slice(a.length - end).join('');
  add(true, head, head);
  if (x.length * y.length > MAX_CELLS) add(false, x.join(''), y.join(''));
  else {
    // Longest common subsequence of words.
    const width = y.length + 1, table = new Uint32Array((x.length + 1) * width);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) table[i * width + j] = x[i] === y[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    let i = 0, j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { add(true, x[i], y[j]); i++; j++; }
      else if (j >= y.length || (i < x.length && table[(i + 1) * width + j] >= table[i * width + j + 1])) add(false, x[i++], '');
      else add(false, '', y[j++]);
    }
  }
  add(true, tail, tail);
  // A space or a short word shared by chance between two changes would only break them up.
  const merged: Run[] = [];
  result.forEach((run, index) => {
    const glue = run.same && index > 0 && index < result.length - 1 && /^[^\p{L}\p{N}\n]*([\p{L}\p{N}]{1,3}[^\p{L}\p{N}\n]*)?$/u.test(run.before);
    const last = merged.at(-1);
    if (last && !last.same && (glue || !run.same)) { last.before += run.before; last.after += run.after; } else merged.push({ ...run });
  });
  return merged;
}

function shorten(text: string, first: boolean, last: boolean): string {
  const words = text.match(/\s*\S+/g) ?? [];
  const kept = (first ? 0 : CONTEXT_WORDS) + (last ? 0 : CONTEXT_WORDS);
  // Leaving out two or three words would not make it shorter.
  if (words.length <= kept + 3) return text;
  const opening = first ? '' : words.slice(0, CONTEXT_WORDS).join(''), closing = last ? '' : words.slice(-CONTEXT_WORDS).join('').trimStart() + (/\s+$/.exec(text)?.[0] ?? '');
  return `${opening}${opening ? ' ' : ''}…${closing ? ' ' : ''}${closing}`;
}

/** Both versions of a text, cut down to what changes and a few words around it. */
export function textDiff(before: string, after: string): { before: DiffPart[]; after: DiffPart[] } {
  const all = runs(before, after);
  const side = (key: 'before' | 'after') => all.map((run, index) => ({ text: run.same && all.length > 1 ? shorten(run[key], index === 0, index === all.length - 1) : run[key], changed: !run.same })).filter((part) => part.text);
  return { before: side('before'), after: side('after') };
}
