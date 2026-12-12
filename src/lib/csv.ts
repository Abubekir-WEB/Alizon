// A small CSV reader and writer for the product import and export (RFC 4180:
// quoted fields, doubled quotes, line breaks inside quotes). Reads Excel's
// "CSV UTF-8" files (byte order mark) and files that use ";" between fields,
// as Excel does in some countries. No dependency.

export type CsvParseResult = { ok: true; rows: string[][] } | { ok: false; problem: 'unclosed_quote' | 'too_many_rows' };

/** Characters that make a spreadsheet read a cell as a formula. */
const FORMULA_START = /^[=+@\t\r]/;

/**
 * Splits CSV text into rows of fields. Empty lines are skipped. The separator
 * is "," unless the first line has ";" and no ",". A field that the export
 * protected with a leading apostrophe ("'=x") gets its text back ("=x").
 */
export function parseCsv(input: string, maxRows = 2000): CsvParseResult {
  const text = input.replace(/^\uFEFF/, '');
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const separator = firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  const endField = () => {
    row.push(unprotect(field));
    field = '';
  };
  const endRow = () => {
    endField();
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"' && field === '') quoted = true;
    else if (char === separator) endField();
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      endRow();
      if (rows.length > maxRows) return { ok: false, problem: 'too_many_rows' };
    } else field += char;
  }
  if (quoted) return { ok: false, problem: 'unclosed_quote' };
  if (field !== '' || row.length > 0) endRow();
  if (rows.length > maxRows) return { ok: false, problem: 'too_many_rows' };
  return { ok: true, rows };
}

function unprotect(field: string): string {
  return field.startsWith("'") && FORMULA_START.test(field.slice(1)) ? field.slice(1) : field;
}

/** One CSV field: quoted when needed; text a spreadsheet would run as a formula gets a leading apostrophe. */
function csvField(value: string): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n;]/.test(safe) || safe !== safe.trim() ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** CSV text with a byte order mark and Windows line ends, so Excel opens Amharic text correctly. */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return `\uFEFF${rows.map((row) => row.map(csvField).join(',')).join('\r\n')}\r\n`;
}
