/** Things that coincide share the width: which column each one takes, and out of how many. Expects them by start. */
export function sideBySide(spans: Array<{ from: number; until: number }>) {
  const result: Array<{ lane: number; of: number }> = [];
  let ends: number[] = [], first = 0;
  spans.forEach(({ from, until }, index) => {
    if (ends.length && ends.every((end) => end <= from)) { ends = []; first = index; }
    const free = ends.findIndex((end) => end <= from), lane = free < 0 ? ends.length : free;
    ends[lane] = until;
    result.push({ lane, of: 0 });
    for (let each = first; each <= index; each++) result[each].of = ends.length;
  });
  return result;
}

/** Left edge and width, in percent. Two halves can be read in a narrow day; from three on they overlap in steps, so the start of each one stays in sight. */
export function stepped({ lane, of }: { lane: number; of: number }) {
  if (of < 3) return { left: lane / of * 100, width: 100 / of };
  const step = Math.min(24, 60 / (of - 1));
  return { left: lane * step, width: 100 - step * (of - 1) };
}
