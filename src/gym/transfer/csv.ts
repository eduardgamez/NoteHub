/** Rows of a CSV text. Quoted fields may hold separators, quotes and line breaks. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '');
  const header = source.split(/\r?\n|\r/, 1)[0];
  // A spreadsheet in Spanish saves with semicolons.
  const separator = [',', ';', '\t'].reduce((best, item) => header.split(item).length > header.split(best).length ? item : best);
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  const endRow = () => { row.push(field); field = ''; if (row.some((value) => value.trim())) rows.push(row); row = []; };
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char !== '"') field += char;
      else if (source[index + 1] === '"') { field += '"'; index++; }
      else quoted = false;
    } else if (char === '"' && !field) quoted = true;
    else if (char === separator) { row.push(field); field = ''; }
    else if (char === '\n' || char === '\r') { if (char === '\r' && source[index + 1] === '\n') index++; endRow(); }
    else field += char;
  }
  endRow();
  return rows;
}

/** Texts go in quotes and numbers do not; a missing value stays empty. */
export const csvRow = (values: Array<string | number | undefined>) => values.map((value) => typeof value === 'string' ? `"${value.replace(/"/g, '""')}"` : value ?? '').join(',');
