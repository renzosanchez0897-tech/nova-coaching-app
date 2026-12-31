// Reads one import CSV: UTF-8, comma-separated, a header row, double quotes for cells with commas or quotes.
// A missing required column refuses the whole file. An unknown column is ignored, with a warning kept by the caller.

export type CsvRecord = { row: number; values: Record<string, string> };

export type CsvTable = {
  headers: string[];
  records: CsvRecord[];
  unknownColumns: string[];
  // Rows whose cell count does not match the header. Their row numbers, so the report can name them.
  badWidthRows: number[];
};

export type CsvReadResult = { ok: true; table: CsvTable } | { ok: false; code: string; message: string };

// Decodes strictly: bytes that are not UTF-8 are refused. A leading byte-order mark (Excel adds one) is removed.
export function decodeUtf8(bytes: Uint8Array): string | null {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return text.startsWith('﻿') ? text.slice(1) : text;
  } catch {
    return null;
  }
}

// A quote-aware reader: returns rows of cells. Handles "" inside quotes, CRLF and LF, and a missing final newline.
export function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export type CsvSpec = { required: readonly string[]; known: readonly string[] };

// required: the columns that must be in the header. known: every column the format documents for this file.
export function readCsv(bytes: Uint8Array, fileName: string, spec: CsvSpec): CsvReadResult {
  const requiredColumns = spec.required;
  const text = decodeUtf8(bytes);
  if (text === null) {
    return { ok: false, code: 'not_utf8', message: `${fileName} is not UTF-8. Save it as CSV UTF-8.` };
  }
  const [headerCells = [], ...dataRows] = parseCsvText(text);
  const headers = headerCells.map((cell) => cell.trim());
  const missing = requiredColumns.filter((column) => !headers.includes(column));
  if (missing.length > 0) {
    return { ok: false, code: 'missing_column', message: `${fileName} has no "${missing[0]}" column.` };
  }
  const unknownColumns = headers.filter((column) => column !== '' && !spec.known.includes(column));
  const records: CsvRecord[] = [];
  const badWidthRows: number[] = [];
  dataRows.forEach((cells, index) => {
    const row = index + 2; // the header is row 1 in a spreadsheet
    if (cells.length === 1 && cells[0].trim() === '') return; // a blank line
    if (cells.length !== headers.length) {
      badWidthRows.push(row);
      return;
    }
    const values: Record<string, string> = {};
    headers.forEach((header, column) => {
      if (header !== '') values[header] = cells[column];
    });
    records.push({ row, values });
  });
  return { ok: true, table: { headers, records, unknownColumns, badWidthRows } };
}
